const assert = require('node:assert/strict');
const { once } = require('node:events');
const { before, after, test } = require('node:test');
const express = require('express');
const bcrypt = require('bcryptjs');

const stub = (name, exports) => {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

const file = {
  id: 'file', userId: 'owner', name: 'sample.txt', mimeType: 'text/plain', size: 6n,
  isPublic: true, deletedAt: null, user: { fullName: 'Owner' },
};
const share = {
  id: 'share', file, fileId: file.id, sharedBy: file.userId, shareType: 'link',
  isActive: true, permission: 'view', expiresAt: null, password: null, maxViews: null, viewCount: 0,
};
const user = { id: 'reader', email: 'reader@example.com', isActive: true, storageUsed: 0n };
let identity;
let otp;
let verificationToken;
let sessionsCreated = 0;
let session;
let printJob;

const db = {
  file: {
    findUnique: async () => file,
    findFirst: async ({ where }) => where.userId === file.userId ? file : null,
    update: async () => file,
  },
  fileShare: {
    findUnique: async () => share,
    findFirst: async ({ where }) => {
      assert.equal(where.shareType, 'user');
      assert.equal(where.isActive, true);
      assert.equal(where.password, null);
      assert.equal(where.maxViews, null);
      assert.ok(where.OR[1].expiresAt.gt instanceof Date);
      return null;
    },
    updateMany: async ({ where }) => {
      if (!share.isActive || (where.viewCount && share.viewCount >= where.viewCount.lt)) return { count: 0 };
      share.viewCount++;
      return { count: 1 };
    },
  },
  user: {
    findUnique: async ({ where }) => where.email === user.email ? user : null,
    update: async () => user,
  },
  verificationToken: {
    findFirst: async ({ where }) => where.createdAt ? null : verificationToken,
    create: async ({ data }) => {
      if (data.tokenType === 'password_reset_otp') verificationToken = { id: 'challenge', attempts: 0, ...data };
    },
    updateMany: async ({ where, data }) => {
      if (!where.id) return { count: 0 };
      if (verificationToken.usedAt || (where.attempts && verificationToken.attempts >= where.attempts.lt)) {
        return { count: 0 };
      }
      if (data.attempts) verificationToken.attempts++;
      if (data.usedAt) verificationToken.usedAt = data.usedAt;
      return { count: 1 };
    },
  },
  session: {
    create: async ({ data }) => {
      sessionsCreated++;
      session = { id: 'session', ...data };
    },
    findUnique: async ({ where }) => where.refreshToken === session?.refreshToken ? session : null,
    updateMany: async ({ where, data }) => {
      if (session.refreshToken !== where.refreshToken) return { count: 0 };
      session = { ...session, ...data };
      return { count: 1 };
    },
  },
  printJob: {
    count: async () => 0,
    create: async ({ data }) => {
      printJob = { ...data, id: 'job', files: [{ id: 'printed-file', ...data.files.create }] };
      return printJob;
    },
    findUnique: async ({ where }) => where.code === printJob?.code ? printJob : null,
    delete: async () => { printJob = null; },
  },
  $transaction: async (callback) => callback(db),
  $queryRaw: async () => [],
};

stub('../src/config/database', db);
stub('../src/middleware/auth', {
  authenticate: (req, res, next) => {
    req.user = req.headers['x-test-owner'] ? { id: 'owner' } : user;
    next();
  },
  optionalAuthenticate: (req, _res, next) => next(),
});
stub('../src/config/firebase', { verifyFirebaseIdToken: async () => identity });
stub('../src/config/email', { sendOtpEmail: async (_email, _name, code) => { otp = code; } });
stub('../src/config/storage', {
  serveDownload: async (res) => res.send('sample'),
  servePreview: async (res) => res.send('sample'),
});
stub('../src/services/userAccount', {
  logActivity: async () => {},
  formatAccountUser: (account) => ({ id: account.id, email: account.email }),
});
stub('../src/config/redis', {});

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use(require('../src/routes/shareRoutes'));
app.use('/auth', require('../src/routes/authRoutes'));
app.use('/files', require('../src/routes/fileRoutes'));
app.use('/print', require('../src/routes/printRoutes'));
app.use(require('../src/middleware/errorHandler').errorHandler);
let server;
let base;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

const post = (path, body, headers = {}) => fetch(base + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

test('share metadata exposes file details and view-only content stays on the preview route', async () => {
  const metadata = await fetch(base + '/share/token');
  assert.equal(metadata.status, 200);
  assert.deepEqual((await metadata.json()).data.file, { name: 'sample.txt', mimeType: 'text/plain', size: 6 });
  assert.equal((await fetch(base + '/share/token/preview')).status, 200);
  assert.equal((await fetch(base + '/share/token/download')).status, 403);
});

test('revoked and expired shares deny access, including with a legacy public flag', async () => {
  share.isActive = false;
  assert.equal((await fetch(base + '/share/token/preview')).status, 403);
  assert.equal((await fetch(base + '/files/file/download')).status, 403);
  share.isActive = true;
  share.expiresAt = new Date(0);
  assert.equal((await fetch(base + '/share/token/download')).status, 403);
  share.expiresAt = null;
});

test('protected previews require the share password and respect the view limit', async () => {
  share.password = await bcrypt.hash('test-password', 4);
  share.maxViews = 1;
  share.viewCount = 0;
  assert.equal((await fetch(base + '/share/token/preview')).status, 401);
  assert.equal((await post('/share/token/preview', { password: 'incorrect' })).status, 403);
  const previews = await Promise.all([
    post('/share/token/preview', { password: 'test-password' }),
    post('/share/token/preview', { password: 'test-password' }),
  ]);
  assert.deepEqual(previews.map((result) => result.status).sort(), [200, 403]);
  share.password = null;
  share.maxViews = null;
});

test('Firebase email must come from verified token claims', async () => {
  identity = { email_verified: true };
  assert.equal((await post('/auth/firebase', { idToken: 'fixture', email: user.email })).status, 401);
  identity = { email: user.email, email_verified: false };
  assert.equal((await post('/auth/firebase', { idToken: 'fixture' })).status, 401);
  assert.equal(sessionsCreated, 0);
  identity = { email: user.email, email_verified: true };
  assert.equal((await post('/auth/firebase', { idToken: 'fixture' })).status, 200);
  assert.equal(sessionsCreated, 1);
});

test('password reset uses a hashed code and caps attempts for the account', async () => {
  assert.equal((await post('/auth/forgot-password', { email: user.email })).status, 200);
  assert.match(otp, /^\d{6}$/);
  assert.equal(verificationToken.token.includes(otp), false);
  assert.equal(await bcrypt.compare(otp, verificationToken.token), true);
  const wrong = otp === '123456' ? '654321' : '123456';
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await post('/auth/verify-otp', { email: user.email, otp: wrong })).status, 400);
  }
  assert.equal((await post('/auth/verify-otp', { email: user.email, otp }, {
    'X-Forwarded-For': '192.0.2.20',
  })).status, 400);
  assert.equal(verificationToken.attempts, 5);
});

test('refresh replaces the old token without extending the session', async () => {
  const originalToken = session.refreshToken;
  const expiresAt = session.expiresAt.getTime();
  const response = await post('/auth/refresh', { refreshToken: originalToken });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.notEqual(data.refreshToken, originalToken);
  assert.equal(data.refreshToken, session.refreshToken);
  assert.equal(session.expiresAt.getTime(), expiresAt);
  assert.equal((await post('/auth/refresh', { refreshToken: originalToken })).status, 401);
});

test('print retrieval and print deletion use separate credentials', async () => {
  const created = await post('/print/from-drive', { fileId: file.id }, { 'X-Test-Owner': 'true' });
  assert.equal(created.status, 201);
  const { data } = await created.json();
  assert.match(data.code, /^[A-F0-9]{8}$/);
  assert.match(data.deleteToken, /^[a-f0-9]{64}$/);
  assert.notEqual(printJob.deleteTokenHash, data.deleteToken);

  const endpoint = base + '/print/' + data.code.toLowerCase();
  const retrieved = await fetch(endpoint);
  assert.equal(retrieved.status, 200);
  assert.equal((await retrieved.json()).data.deleteToken, undefined);
  assert.equal((await fetch(endpoint, { method: 'DELETE' })).status, 403);

  const deleted = await fetch(endpoint, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deleteToken: data.deleteToken }),
  });
  assert.equal(deleted.status, 200);
  assert.equal((await fetch(endpoint)).status, 404);
});
