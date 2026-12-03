const assert = require('node:assert/strict');
const { test } = require('node:test');
const { CopyObjectCommand } = require('@aws-sdk/client-s3');

test('S3 copies have their own object and survive deletion of the source', async (t) => {
  const objects = new Map([['uploads/owner/brief #2.txt', Buffer.from('sample')]]);
  const id = require.resolve('../src/config/s3');
  require.cache[id] = {
    id, filename: id, loaded: true,
    exports: {
      BUCKET: 'test-drive',
      s3: {
        send: async (command) => {
          assert.ok(command instanceof CopyObjectCommand);
          const { Bucket, Key, CopySource } = command.input;
          assert.equal(Bucket, 'test-drive');
          const source = decodeURIComponent(CopySource.split('/').slice(1).join('/'));
          assert.ok(objects.has(source));
          objects.set(Key, Buffer.from(objects.get(source)));
        },
      },
      deleteFile: async (key) => objects.delete(key),
    },
  };
  t.after(() => { delete require.cache[id]; });

  const { copyStoredFile, deleteStoredFile } = require('../src/config/storage');
  const file = {
    userId: 'owner', s3Bucket: 'test-drive', s3Key: 'uploads/owner/brief #2.txt', mimeType: 'text/plain',
  };
  const copy = await copyStoredFile(file);
  assert.notEqual(copy.s3Key, file.s3Key);
  await deleteStoredFile(file);
  assert.equal(objects.get(copy.s3Key).toString(), 'sample');
});

test('a Cloudinary copy uses authenticated delivery and own bytes', async (t) => {
  const cloudinary = require('../src/config/cloudinary');
  const { copyStoredFile, getDownloadUrlForFile } = require('../src/config/storage');
  t.mock.method(cloudinary, 'getFileUrl', () => 'https://files.example.test/source.txt');
  t.mock.method(globalThis, 'fetch', async () => new Response('sample'));
  t.mock.method(cloudinary, 'uploadFile', async (stream, options) => {
    assert.equal(options.extra.type, 'authenticated');
    assert.match(options.publicId, /^owner\/.+\.txt$/);
    let body = '';
    for await (const chunk of stream) body += chunk.toString();
    assert.equal(body, 'sample');
    return {
      publicId: `${options.folder}/${options.publicId}`,
      url: 'https://files.example.test/authenticated/copy.txt',
    };
  });
  t.mock.method(cloudinary.cloudinary.utils, 'private_download_url', (id, _format, options) => {
    assert.match(id, /^cv-private-uploads\/owner\//);
    assert.equal(options.type, 'authenticated');
    return 'https://files.example.test/authenticated/download';
  });

  const source = {
    userId: 'owner', s3Bucket: 'cloudinary', s3Key: 'uploads/owner/source.txt', mimeType: 'text/plain',
  };
  const copy = await copyStoredFile(source);
  assert.notEqual(copy.s3Key, source.s3Key);
  assert.equal(await getDownloadUrlForFile({ ...source, ...copy }), 'https://files.example.test/authenticated/download');
});
