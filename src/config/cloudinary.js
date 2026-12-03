const cloudinary = require('cloudinary').v2;
const { Readable } = require('stream');

// ── Configure Cloudinary ──
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

/**
 * Upload a file buffer/stream to Cloudinary.
 * Returns { publicId, url, bytes, format, resourceType }.
 */
const uploadFile = (fileBuffer, options = {}) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        resource_type: options.resourceType || 'auto',
        folder: options.folder || 'uploads',
        public_id: options.publicId || undefined,
        overwrite: false,
        ...options.extra,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({
          publicId: result.public_id,
          url: result.secure_url,
          bytes: result.bytes,
          format: result.format,
          resourceType: result.resource_type,
          width: result.width || null,
          height: result.height || null,
        });
      }
    );

    // Handle both Buffer and Readable streams
    if (Buffer.isBuffer(fileBuffer)) {
      const readable = new Readable();
      readable.push(fileBuffer);
      readable.push(null);
      readable.pipe(uploadStream);
    } else if (fileBuffer && typeof fileBuffer.pipe === 'function') {
      fileBuffer.once('error', (error) => {
        uploadStream.destroy();
        reject(error);
      });
      fileBuffer.pipe(uploadStream);
    } else {
      reject(new Error('uploadFile requires a Buffer or Readable stream'));
    }
  });
};

/**
 * Upload a file from a local disk path to Cloudinary.
 * Returns { publicId, url, bytes, format, resourceType }.
 */
const uploadFilePath = async (filePath, options = {}) => {
  const result = await cloudinary.uploader.upload(filePath, {
    resource_type: options.resourceType || 'auto',
    folder: options.folder || 'uploads',
    public_id: options.publicId || undefined,
    overwrite: false,
    ...options.extra,
  });
  return {
    publicId: result.public_id,
    url: result.secure_url,
    bytes: result.bytes,
    format: result.format,
    resourceType: result.resource_type,
    width: result.width || null,
    height: result.height || null,
  };
};

/**
 * Generate a Cloudinary URL for a file (with optional transformations).
 * @param {string} publicId - The file's public_id
 * @param {object} options - Cloudinary URL options (transformations, etc.)
 */
const getFileUrl = (publicId, options = {}) => {
  return cloudinary.url(publicId, {
    secure: true,
    resource_type: options.resourceType || 'auto',
    sign_url: options.signed || false,
    expires_at: options.expiresAt || undefined,
    ...(options.flags && { flags: options.flags }),
    ...options.transform,
  });
};

/**
 * Generate a Cloudinary attachment download URL with Content-Disposition: attachment.
 */
const getAttachmentUrl = (publicId, filename, resourceType = 'auto') => {
  const baseName = (filename || 'download').replace(/\.[^/.]+$/, '').replace(/[^\w\-]/g, '_').slice(0, 64) || 'download';
  return getFileUrl(publicId, {
    resourceType,
    flags: `attachment:${baseName}`,
  });
};

/**
 * Generate a signed/expiring URL for private/authenticated delivery.
 */
const getSignedFileUrl = (publicId, expiresInSeconds = 3600, options = {}) => {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return cloudinary.url(publicId, {
    secure: true,
    resource_type: options.resourceType || 'auto',
    sign_url: true,
    type: 'authenticated',
    expires_at: expiresAt,
  });
};

/**
 * Generate a thumbnail URL for an image/video/PDF.
 */
const getThumbnailUrl = (publicId, options = {}) => {
  const width = options.width || 200;
  const height = options.height || 200;
  return cloudinary.url(publicId, {
    secure: true,
    resource_type: options.resourceType || 'image',
    transformation: [
      { width, height, crop: 'fill', gravity: 'auto', quality: 'auto', fetch_format: 'auto' },
    ],
  });
};

/**
 * Delete a file from Cloudinary.
 * @param {string} publicId - The file's public_id
 * @param {string} resourceType - 'image', 'video', or 'raw' (default: 'auto')
 */
const deleteFile = async (publicId, resourceType = 'image', type = 'upload') => {
  try {
    // Try the specified resource type first
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      type,
      invalidate: true,
    });
    if (result.result === 'ok' || result.result === 'not found') {
      return { success: true };
    }
    // If the resource type didn't match, try others
    const types = ['image', 'video', 'raw'].filter((t) => t !== resourceType);
    for (const otherResourceType of types) {
      const retry = await cloudinary.uploader.destroy(publicId, {
        resource_type: otherResourceType,
        type,
        invalidate: true,
      });
      if (retry.result === 'ok') return { success: true };
    }
    return { success: true }; // Treat "not found" as success (idempotent)
  } catch (err) {
    if (err.http_code === 404) return { success: true };
    throw err;
  }
};

/**
 * Delete multiple files from Cloudinary (batch).
 * @param {string[]} publicIds - Array of public_ids
 * @param {string} resourceType - 'image', 'video', or 'raw'
 */
const deleteFiles = async (publicIds, resourceType = 'image') => {
  if (!publicIds.length) return { success: true };
  try {
    await cloudinary.api.delete_resources(publicIds, {
      resource_type: resourceType,
      invalidate: true,
    });
    return { success: true };
  } catch (err) {
    console.error('Batch delete error:', err);
    throw err;
  }
};

/**
 * Map a MIME type to a Cloudinary resource_type.
 */
const mimeToResourceType = (mimeType) => {
  if (!mimeType) return 'raw';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/') || mimeType.startsWith('audio/')) return 'video';
  return 'raw';
};

module.exports = {
  cloudinary,
  uploadFile,
  uploadFilePath,
  getFileUrl,
  getAttachmentUrl,
  getSignedFileUrl,
  getThumbnailUrl,
  deleteFile,
  deleteFiles,
  mimeToResourceType,
};
