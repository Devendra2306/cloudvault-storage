const multer = require('multer');
const { randomUUID: uuidv4 } = require('node:crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const sanitize = require('sanitize-filename');
const { uploadFromPath, deleteStoredFile } = require('../config/storage');
const { resolveMimeType } = require('../utils/mime');
const { QuotaExceededError, ValidationError } = require('./errorHandler');

// Lower max upload size to 500MB to prevent server OOM/Disk exhaustion
const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE) || 500 * 1024 * 1024;

// Pre-check quota using Content-Length
const preCheckQuota = async (req, res, next) => {
  try {
    const contentLength = parseInt(req.headers['content-length'] || '0', 10);
    if (!contentLength) return next();

    const { getStorageQuotaBytes, syncExpiredTrial } = require('../services/userAccount');

    const user = await syncExpiredTrial(req.user.id);
    if (!user) throw new ValidationError('User not found');

    // Cache on req so checkQuota + controller don't re-fetch
    req._quotaUser = user;

    const quota = getStorageQuotaBytes(user);
    if (user.storageUsed + BigInt(contentLength) > quota) {
      console.error('ERROR: Storage quota exceeded (pre-check)');
      throw new QuotaExceededError('Storage quota exceeded');
    }

    next();
  } catch (err) {
    next(err);
  }
};

// Store files temporarily on disk, then upload to active storage provider (Cloudinary or S3)
const _multerDisk = multer({
  storage: multer.diskStorage({
    destination: os.tmpdir(),
    filename: (req, file, cb) => {
      const sanitizedName = sanitize(file?.originalname || 'file') || 'file';
      const ext = path.extname(sanitizedName);
      cb(null, `cv_${uuidv4()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_FILE_SIZE },
});

// Upload to active storage provider + quota check (verifies actual file size)
const checkQuota = async (req, res, next) => {
  try {
    const { getStorageQuotaBytes, syncExpiredTrial } = require('../services/userAccount');

    // Reuse cached user from preCheckQuota if available
    const user = req._quotaUser || await syncExpiredTrial(req.user.id);
    if (!user) throw new ValidationError('User not found');
    req._quotaUser = user;

    const files = req.file ? [req.file] : (req.files || []);
    const totalSize = files.reduce((sum, f) => sum + f.size, 0);

    const quota = getStorageQuotaBytes(user);
    if (user.storageUsed + BigInt(totalSize) > quota) {
      throw new QuotaExceededError('Storage quota exceeded');
    }

    // Upload each file to active provider (Cloudinary when STORAGE_PROVIDER=cloudinary, S3 when STORAGE_PROVIDER=s3)
    for (const file of files) {
      file.storageMime = resolveMimeType(file.mimetype, file.originalname);
      const uploaded = await uploadFromPath(file.path, {
        userId: req.user.id,
        originalName: file.originalname,
        mimeType: file.storageMime,
      });

      file.key = uploaded.key;
      file.bucket = uploaded.bucket;
      file.location = uploaded.location;
      file.resourceType = uploaded.resourceType;
    }

    next();
  } catch (error) {
    const files = req.file ? [req.file] : (req.files || []);
    for (const f of files) {
      if (f.key) {
        deleteStoredFile({ s3Key: f.key, s3Bucket: f.bucket, mimeType: f.storageMime }).catch(console.error);
      }
    }
    next(error);
  } finally {
    // Always cleanup temporary disk files
    const files = req.file ? [req.file] : (req.files || []);
    for (const file of files) {
      if (file.path) {
        fs.unlink(file.path, (err) => {
          if (err && err.code !== 'ENOENT') console.error('Failed to cleanup temp file:', err);
        });
      }
    }
  }
};

// Combined upload middlewares
const upload = {
  single: (fieldName) => [preCheckQuota, _multerDisk.single(fieldName), checkQuota],
  array: (fieldName, max) => [preCheckQuota, _multerDisk.array(fieldName, max), checkQuota],
  fields: (fields) => [preCheckQuota, _multerDisk.fields(fields), checkQuota],
};

module.exports = {
  upload,
  checkQuota,
  preCheckQuota,
  MAX_FILE_SIZE,
};
