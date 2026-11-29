const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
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
const uploadFromPath = async (filePath, { userId, originalName, mimeType, folder = 'uploads', isPrint = false } = {}) => {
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
  const targetFolder = isPrint ? 'cld-print-queue' : folder;
  const publicId = isPrint ? uuidv4() : `${userId}/${uuidv4()}`;
  const resourceType = cloudinaryConfig.mimeToResourceType(mimeType);
  const result = await cloudinaryConfig.uploadFilePath(filePath, {
    folder: targetFolder,
    publicId,
    resourceType,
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
const getDownloadUrlForFile = async (file, expiresInSeconds = 3600) => {
  if (isCloudinaryRecord(file)) {
    return cloudinaryConfig.getFileUrl(file.s3Key, {
      resourceType: cloudinaryConfig.mimeToResourceType(file.mimeType),
    });
  }
  const { getSignedFileUrl } = getS3();
  return getSignedFileUrl(file.s3Key, expiresInSeconds, {
    responseContentType: file.mimeType || undefined,
    responseContentDisposition: `attachment; ${encodeFilename(file.name)}`,
  });
};

/**
 * Serve a file download (redirect for Cloudinary, stream for S3).
 */
const serveDownload = async (res, file, downloadName) => {
  const name = downloadName || file.name || file.fileName || 'download';
  if (isCloudinaryRecord(file)) {
    const url = cloudinaryConfig.getAttachmentUrl(
      file.s3Key,
      name,
      cloudinaryConfig.mimeToResourceType(file.mimeType)
    );
    return res.redirect(url);
  }

  const { getObjectStream } = getS3();
  const s3Object = await getObjectStream(file.s3Key);
  const contentType = file.mimeType || s3Object.ContentType || 'application/octet-stream';
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; ${encodeFilename(name)}`);
  if (s3Object.ContentLength != null) {
    res.setHeader('Content-Length', String(s3Object.ContentLength));
  }
  res.setHeader('Cache-Control', 'private, max-age=3600');
  return s3Object.Body.pipe(res);
};

/**
 * Serve an inline preview (redirect for Cloudinary, stream for S3).
 */
const servePreview = async (res, file) => {
  const name = file.name || file.fileName || 'file';
  if (isCloudinaryRecord(file)) {
    const url = cloudinaryConfig.getFileUrl(file.s3Key, {
      resourceType: cloudinaryConfig.mimeToResourceType(file.mimeType),
    });
    return res.redirect(url);
  }

  const { getObjectStream } = getS3();
  const s3Object = await getObjectStream(file.s3Key);
  const contentType = file.mimeType || s3Object.ContentType || 'application/octet-stream';
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `inline; ${encodeFilename(name)}`);
  if (s3Object.ContentLength != null) {
    res.setHeader('Content-Length', String(s3Object.ContentLength));
  }
  res.setHeader('Cache-Control', 'private, max-age=1800');
  return s3Object.Body.pipe(res);
};

/**
 * Serve a print job file (download or preview) from either Cloudinary or S3.
 */
const servePrintFile = async (res, printFile, preview = false) => {
  const isCldPrint = printFile.s3Key.startsWith('cld-print-queue/');
  const isS3Print = printFile.s3Key.startsWith('print-queue/');

  let useCloudinary = isCldPrint;
  if (!isCldPrint && !isS3Print) {
    // Drive reference: check the referenced File record's provider
    const prisma = require('./database');
    const driveFile = await prisma.file.findUnique({
      where: { s3Key: printFile.s3Key },
      select: { s3Bucket: true },
    });
    useCloudinary = isCloudinaryRecord(driveFile);
  }

  if (useCloudinary) {
    return preview
      ? servePreview(res, { ...printFile, s3Bucket: 'cloudinary' })
      : serveDownload(res, { ...printFile, s3Bucket: 'cloudinary' }, printFile.fileName);
  }

  // S3 print files or S3 Drive references
  const { s3, printS3, BUCKET, PRINT_BUCKET } = getS3();
  const { GetObjectCommand } = require('@aws-sdk/client-s3');
  const bucket = printFile.isDriveRef ? BUCKET : PRINT_BUCKET;
  const client = printFile.isDriveRef ? s3 : printS3;
  const s3Item = await client.send(new GetObjectCommand({ Bucket: bucket, Key: printFile.s3Key }));

  res.setHeader(
    'Content-Disposition',
    `${preview ? 'inline' : 'attachment'}; filename="${encodeURIComponent(printFile.fileName)}"`
  );
  if (printFile.mimeType) res.setHeader('Content-Type', printFile.mimeType);
  res.setHeader('Content-Length', printFile.fileSize.toString());
  return s3Item.Body.pipe(res);
};

/**
 * Delete a stored file from whichever provider holds it.
 */
const deleteStoredFile = async (file) => {
  if (isCloudinaryRecord(file)) {
    return cloudinaryConfig.deleteFile(
      file.s3Key,
      cloudinaryConfig.mimeToResourceType(file.mimeType)
    );
  }
  const { deleteFile: deleteS3File } = getS3();
  return deleteS3File(file.s3Key);
};

/**
 * Delete a print-queue file from whichever provider holds it.
 */
const deletePrintStoredFile = async (printFile) => {
  if (printFile.s3Key.startsWith('cld-print-queue/')) {
    return cloudinaryConfig.deleteFile(
      printFile.s3Key,
      cloudinaryConfig.mimeToResourceType(printFile.mimeType)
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
  serveDownload,
  servePreview,
  servePrintFile,
  deleteStoredFile,
  deletePrintStoredFile,
};
