const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { NodeHttpHandler } = require('@smithy/node-http-handler');
const http = require('http');
const https = require('https');

const AWS_REGION = process.env.AWS_REGION || 'ap-south-1';

// S3 Client with connection pooling
const s3 = new S3Client({
  region: AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
  requestHandler: new NodeHttpHandler({
    connectionTimeout: 3000,
    socketTimeout: 300000,
    httpAgent: new http.Agent({
      keepAlive: true,
      maxSockets: 50,
      maxFreeSockets: 10,
    }),
    httpsAgent: new https.Agent({
      keepAlive: true,
      maxSockets: 50,
      maxFreeSockets: 10,
    }),
  }),
});

const BUCKET = process.env.AWS_S3_BUCKET_NAME;
const PRINT_BUCKET = process.env.AWS_S3_PRINT_BUCKET_NAME || BUCKET;

const printS3 = new S3Client({
  region: AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_PRINT_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_PRINT_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || '',
  },
  requestHandler: new NodeHttpHandler({
    connectionTimeout: 3000,
    socketTimeout: 300000,
    httpAgent: new http.Agent({
      keepAlive: true,
      maxSockets: 50,
      maxFreeSockets: 10,
    }),
    httpsAgent: new https.Agent({
      keepAlive: true,
      maxSockets: 50,
      maxFreeSockets: 10,
    }),
  }),
});

/**
 * Generate a pre-signed URL for S3 object
 */
const getSignedFileUrl = async (key, expiresInSeconds = 3600, options = {}) => {
  const command = new GetObjectCommand({
    Bucket: options.bucket || BUCKET,
    Key: key,
    ...(options.responseContentType && { ResponseContentType: options.responseContentType }),
    ...(options.responseContentDisposition && {
      ResponseContentDisposition: options.responseContentDisposition,
    }),
  });
  return getSignedUrl(s3, command, { expiresIn: expiresInSeconds });
};

/**
 * Fetch S3 object for streaming to client
 */
const getObjectStream = async (key, bucket = BUCKET) => {
  const command = new GetObjectCommand({ Bucket: bucket || BUCKET, Key: key });
  return s3.send(command);
};

/**
 * Delete a file from S3
 */
const deleteFile = async (key, bucket = BUCKET) => {
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: bucket || BUCKET, Key: key }));
    return { success: true };
  } catch (err) {
    if (err.name === 'NoSuchKey') {
      throw new Error('File not found');
    }
    throw err;
  }
};

/**
 * List files in a folder/prefix
 */
const listFiles = async (prefix = 'uploads/', maxKeys = 1000, continuationToken = null) => {
  const command = new ListObjectsV2Command({
    Bucket: BUCKET,
    Prefix: prefix,
    MaxKeys: maxKeys,
    ContinuationToken: continuationToken,
  });
  const response = await s3.send(command);
  return {
    files: (response.Contents || []).map((obj) => ({
      key: obj.Key,
      size: obj.Size,
      lastModified: obj.LastModified,
    })),
    isTruncated: response.IsTruncated,
    nextContinuationToken: response.NextContinuationToken,
  };
};

module.exports = {
  s3,
  printS3,
  BUCKET,
  PRINT_BUCKET,
  getSignedFileUrl,
  getObjectStream,
  deleteFile,
  listFiles,
};
