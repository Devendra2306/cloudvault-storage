const fs = require('fs');
const path = require('path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { randomUUID: uuidv4 } = require('node:crypto');
const sanitize = require('sanitize-filename');
const cloudinaryConfig = require('./cloudinary');

// Lazy-load S3 config only when needed so missing AWS creds never crash Cloudinary mode
let _s3Config = null;
const getS3 = () => {
  if (!_s3Config) {
    _s3Config = require('./s3');
  }
  return _s3Config;
};

/**
 * Active storage provider for NEW uploads: 'cloudinary' (default) or 's3'.
 * Switch by setting STORAGE_PROVIDER=s3 in .env when returning to AWS.
 */
const PRIVATE_UPLOADS = 'cv-private-uploads';
const PRIVATE_PRINT = 'cv-private-print';
const isPrivateCloudinaryKey = (key) =>
  key.startsWith(`${PRIVATE_UPLOADS}/`) || key.startsWith(`${PRIVATE_PRINT}/`);

const getActiveProvider = () => {
  const provider = (process.env.STORAGE_PROVIDER || 'cloudinary').toLowerCase().trim();
  return provider === 's3' ? 's3' : 'cloudinary';
};

/**
 * Determine whether an existing DB record lives in Cloudinary or S3.
 */
const isCloudinaryRecord = (record) => {
  if (!record) return getActiveProvider() === 'cloudinary';
  if (record.s3Bucket === 'cloudinary') return true;
  if (record.s3Bucket && record.s3Bucket !== 'cloudinary') return false;
  return getActiveProvider() === 'cloudinary';
};

const encodeFilename = (name) => {
  const safe = (name || 'download').replace(/[^\w.\- ()[\]]/g, '_');
  return `filename="${safe}"; filename*=UTF-8''${encodeURIComponent(name || 'download')}`;
};

/**
 * Upload a file from local disk path to the active storage provider.
 * Returns { key, bucket, location, resourceType }.
 */
const uploadFromPath = async (filePath, { userId, originalName, mimeType, isPrint = false } = {}) => {
  const provider = getActiveProvider();
  const sanitizedName = sanitize(originalName || 'file') || 'file';
  const ext = path.extname(sanitizedName);

  if (provider === 's3') {
    const { s3, printS3, BUCKET, PRINT_BUCKET } = getS3();
    const { Upload } = require('@aws-sdk/lib-storage');
    const targetClient = isPrint ? printS3 : s3;
    const targetBucket = isPrint ? PRINT_BUCKET : BUCKET;
    const prefix = isPrint ? 'print-queue' : `uploads/${userId}`;
    const key = `${prefix}/${uuidv4()}${ext}`;

    const uploader = new Upload({
      client: targetClient,
      params: {
        Bucket: targetBucket,
        Key: key,
        Body: fs.createReadStream(filePath),
        ContentType: mimeType || 'application/octet-stream',
        Metadata: {
          originalName: sanitizedName,
          ...(userId && { userId }),
          ...(isPrint && { type: 'print-job' }),
        },
      },
    });
    const res = await uploader.done();
    return {
      key,
      bucket: targetBucket,
      location: res.Location || null,
      resourceType: null,
    };
  }

  // Cloudinary (default)
  const targetFolder = isPrint ? PRIVATE_PRINT : PRIVATE_UPLOADS;
  const resourceType = cloudinaryConfig.mimeToResourceType(mimeType);
  const baseId = isPrint ? uuidv4() : `${userId}/${uuidv4()}`;
  const publicId = resourceType === 'raw' ? `${baseId}${ext}` : baseId;
  const result = await cloudinaryConfig.uploadFilePath(filePath, {
    folder: targetFolder,
    publicId,
    resourceType,
    extra: { type: 'authenticated' },
  });

  return {
    key: result.publicId,
    bucket: 'cloudinary',
    location: result.url,
    resourceType: result.resourceType,
  };
};

/**
 * Get a direct URL for a stored file (Cloudinary URL or S3 pre-signed URL).
 */
const cloudinaryFileUrl = (file, expiresInSeconds) => {
  const resourceType = cloudinaryConfig.mimeToResourceType(file.mimeType);
  const format = resourceType === 'raw' ? undefined : path.extname(file.s3Location || '').slice(1);
  if (!isPrivateCloudinaryKey(file.s3Key)) {
    return cloudinaryConfig.getFileUrl(file.s3Key, { resourceType, transform: { format } });
  }

  return cloudinaryConfig.cloudinary.utils.private_download_url(file.s3Key, format || undefined, {
    resource_type: resourceType,
    type: 'authenticated',
    expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
    attachment: false,
  });
};

const getDownloadUrlForFile = async (file, expiresInSeconds = 3600) => {
  if (isCloudinaryRecord(file)) {
    return cloudinaryFileUrl(file, expiresInSeconds);
  }
  const { getSignedFileUrl } = getS3();
  return getSignedFileUrl(file.s3Key, expiresInSeconds, {
    bucket: file.s3Bucket,
    responseContentType: file.mimeType || undefined,
    responseContentDisposition: `attachment; ${encodeFilename(file.name)}`,
  });
};

const openCloudinaryFile = async (file) => {
  const url = cloudinaryFileUrl(file, 60);
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error('Cloudinary file could not be read');
  return response;
};

const copyStoredFile = async (file) => {
  const extension = path.extname(file.s3Key || file.name);
  const key = `uploads/${file.userId}/${uuidv4()}${extension}`;
  if (isCloudinaryRecord(file)) {
    const response = await openCloudinaryFile(file);
    const body = Readable.fromWeb(response.body);
    try {
      const resourceType = cloudinaryConfig.mimeToResourceType(file.mimeType);
      const copy = await cloudinaryConfig.uploadFile(body, {
        folder: PRIVATE_UPLOADS,
        publicId: `${file.userId}/${uuidv4()}${resourceType === 'raw' ? extension : ''}`,
        resourceType,
        extra: { type: 'authenticated' },
      });
      return { s3Key: copy.publicId, s3Bucket: 'cloudinary', s3Location: copy.url };
    } finally {
      body.destroy();
    }
  }

  const { s3, BUCKET } = getS3();
  const { CopyObjectCommand } = require('@aws-sdk/client-s3');
  const bucket = file.s3Bucket || BUCKET;
  const source = [bucket, ...file.s3Key.split('/')].map(encodeURIComponent).join('/');
  await s3.send(new CopyObjectCommand({ Bucket: bucket, Key: key, CopySource: source }));
  return { s3Key: key, s3Bucket: bucket, s3Location: null };
};

const streamStoredFile = async (res, file, disposition, name) => {
  let body;
  let length;
  let contentType;
  if (isCloudinaryRecord(file)) {
    const response = await openCloudinaryFile(file);
    body = Readable.fromWeb(response.body);
    length = response.headers.get('content-encoding') ? null : response.headers.get('content-length');
    contentType = response.headers.get('content-type');
  } else {
    const { getObjectStream } = getS3();
    const object = await getObjectStream(file.s3Key, file.s3Bucket);
    body = object.Body;
    length = object.ContentLength;
    contentType = object.ContentType;
  }

  res.setHeader('Content-Type', file.mimeType || contentType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${disposition}; ${encodeFilename(name)}`);
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('Cache-Control', 'private, no-store');
  if (length != null) res.setHeader('Content-Length', String(length));
  return pipeline(body, res);
};

const serveDownload = (res, file, name = file.name || file.fileName || 'download') =>
  streamStoredFile(res, file, 'attachment', name);

const servePreview = (res, file) =>
  streamStoredFile(res, file, 'inline', file.name || file.fileName || 'file');

/**
 * Serve a print job file (download or preview) from either Cloudinary or S3.
 */
const servePrintFile = async (res, printFile, preview = false) => {
  const isCldPrint = printFile.s3Key.startsWith('cld-print-queue/') || printFile.s3Key.startsWith(`${PRIVATE_PRINT}/`);
  const isS3Print = printFile.s3Key.startsWith('print-queue/');

  let useCloudinary = isCldPrint;
  let source = printFile;
  if (!isCldPrint && !isS3Print) {
    // Drive reference: check the referenced File record's provider
    const prisma = require('./database');
    const driveFile = await prisma.file.findUnique({
      where: { s3Key: printFile.s3Key },
      select: { s3Bucket: true, s3Location: true, deletedAt: true },
    });
    if (!driveFile || driveFile.deletedAt) {
      const { NotFoundError } = require('../middleware/errorHandler');
      throw new NotFoundError('Drive file is no longer available');
    }
    source = { ...printFile, ...driveFile };
    useCloudinary = isCloudinaryRecord(driveFile);
  }

  if (useCloudinary) {
    return preview
      ? servePreview(res, { ...source, s3Bucket: 'cloudinary' })
      : serveDownload(res, { ...source, s3Bucket: 'cloudinary' }, printFile.fileName);
  }

  // S3 print files or S3 Drive references
  const { s3, printS3, BUCKET, PRINT_BUCKET } = getS3();
  const { GetObjectCommand } = require('@aws-sdk/client-s3');
  const bucket = printFile.isDriveRef ? (source.s3Bucket || BUCKET) : PRINT_BUCKET;
  const client = printFile.isDriveRef ? s3 : printS3;
  const s3Item = await client.send(new GetObjectCommand({ Bucket: bucket, Key: printFile.s3Key }));

  res.setHeader(
    'Content-Disposition',
    `${preview ? 'inline' : 'attachment'}; filename="${encodeURIComponent(printFile.fileName)}"`
  );
  if (printFile.mimeType) res.setHeader('Content-Type', printFile.mimeType);
  res.setHeader('Content-Length', printFile.fileSize.toString());
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('Cache-Control', 'private, no-store');
  return pipeline(s3Item.Body, res);
};

/**
 * Delete a stored file from whichever provider holds it.
 */
const deleteStoredFile = async (file) => {
  if (isCloudinaryRecord(file)) {
    return cloudinaryConfig.deleteFile(
      file.s3Key,
      cloudinaryConfig.mimeToResourceType(file.mimeType),
      isPrivateCloudinaryKey(file.s3Key) ? 'authenticated' : 'upload'
    );
  }
  const { deleteFile: deleteS3File } = getS3();
  return deleteS3File(file.s3Key, file.s3Bucket);
};

/**
 * Delete a print-queue file from whichever provider holds it.
 */
const deletePrintStoredFile = async (printFile) => {
  if (printFile.s3Key.startsWith('cld-print-queue/') || printFile.s3Key.startsWith(`${PRIVATE_PRINT}/`)) {
    return cloudinaryConfig.deleteFile(
      printFile.s3Key,
      cloudinaryConfig.mimeToResourceType(printFile.mimeType),
      isPrivateCloudinaryKey(printFile.s3Key) ? 'authenticated' : 'upload'
    );
  }
  if (printFile.s3Key.startsWith('print-queue/')) {
    const { printS3, PRINT_BUCKET } = getS3();
    const { DeleteObjectCommand } = require('@aws-sdk/client-s3');
    return printS3.send(new DeleteObjectCommand({ Bucket: PRINT_BUCKET, Key: printFile.s3Key }));
  }
  return cloudinaryConfig.deleteFile(
    printFile.s3Key,
    cloudinaryConfig.mimeToResourceType(printFile.mimeType)
  );
};

module.exports = {
  getActiveProvider,
  isCloudinaryRecord,
  uploadFromPath,
  getDownloadUrlForFile,
  copyStoredFile,
  serveDownload,
  servePreview,
  servePrintFile,
  deleteStoredFile,
  deletePrintStoredFile,
};
