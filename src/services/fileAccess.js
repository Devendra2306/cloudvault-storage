const bcrypt = require('bcryptjs');
const prisma = require('../config/database');
const { AuthenticationError, ForbiddenError, NotFoundError } = require('../middleware/errorHandler');

const activeShare = (now) => ({
  isActive: true,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

const downloadPermissions = ['download', 'edit'];

const canAccessFile = async (file, userId, action = 'view') => {
  if (file.userId === userId) return true;
  if (!userId || file.deletedAt || file.trashedAt) return false;

  // Grants with a password or view cap must go through the share link.
  const share = await prisma.fileShare.findFirst({
    where: {
      ...activeShare(new Date()),
      fileId: file.id,
      sharedBy: file.userId,
      sharedWith: userId,
      shareType: 'user',
      password: null,
      maxViews: null,
      ...(action === 'download' && { permission: { in: downloadPermissions } }),
    },
  });
  return Boolean(share);
};

const authorizeShareLink = async (req, action) => {
  const share = await prisma.fileShare.findUnique({
    where: { shareToken: req.params.token },
    include: { file: { include: { user: { select: { fullName: true, avatarUrl: true } } } } },
  });

  if (!share || share.file.deletedAt || share.file.trashedAt || share.sharedBy !== share.file.userId) {
    throw new NotFoundError('Share not found');
  }
  if (!share.isActive) throw new ForbiddenError('This share link has been revoked');
  if (share.expiresAt && share.expiresAt <= new Date()) throw new ForbiddenError('This share link has expired');
  if (share.shareType === 'user' && (!req.user || share.sharedWith !== req.user.id)) {
    throw new ForbiddenError('Sign in to the account this file was shared with');
  }
  if (share.maxViews !== null && share.viewCount >= share.maxViews) {
    throw new ForbiddenError('This share link has reached its maximum view limit');
  }
  if (action === 'download' && !downloadPermissions.includes(share.permission)) {
    throw new ForbiddenError('This share link only allows viewing');
  }

  if (share.password) {
    const password = req.body?.password ?? req.headers['x-share-password'];
    if (typeof password !== 'string' || !password) throw new AuthenticationError('Password required');
    if (!(await bcrypt.compare(password, share.password))) throw new ForbiddenError('Invalid password');
  }

  // Metadata only describes the file. A preview or download consumes a view.
  if (action !== 'metadata') {
    const result = await prisma.fileShare.updateMany({
      where: {
        ...activeShare(new Date()),
        id: share.id,
        file: { deletedAt: null, trashedAt: null },
        ...(share.maxViews !== null && { viewCount: { lt: share.maxViews } }),
      },
      data: {
        viewCount: { increment: 1 },
        ...(action === 'download' && { downloadCount: { increment: 1 } }),
      },
    });
    if (!result.count) throw new ForbiddenError('This share link is no longer available');
  }

  return share;
};

module.exports = { canAccessFile, authorizeShareLink, activeShare };
