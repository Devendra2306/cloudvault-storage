const { randomUUID: uuidv4 } = require('node:crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../config/database');
const { NotFoundError, ForbiddenError, ValidationError } = require('../middleware/errorHandler');
const { sendShareInvitationEmail } = require('../config/email');
const { createNotification, logActivity } = require('../services/userAccount');
const { serveDownload, servePreview } = require('../config/storage');

const { authorizeShareLink, activeShare } = require('../services/fileAccess');

const frontendUrl = () => process.env.APP_URL || 'https://www.cloudvault.co.in';
const shareUrlFor = (token) => `${frontendUrl()}/share/${token}`;
const sanitizeShare = (share) => ({ ...share, password: share.password ? undefined : null });

/**
 * Create a share link for a file
 */
const createFileShare = async (req, res, next) => {
  try {

    const { id } = req.params;
    const { shareType, permission, password, expiresAt, maxViews, sharedWithEmail, email } = req.body;
    const userId = req.user.id;

    const file = await prisma.file.findUnique({
      where: { id },
    });

    if (!file || file.deletedAt || file.trashedAt) {
      throw new NotFoundError('File not found');
    }

    if (file.userId !== userId) {
      throw new ForbiddenError('You do not have permission to share this file');
    }

    const recipientEmail = shareType === 'link' ? null : (sharedWithEmail || email)?.trim().toLowerCase();
    if (shareType !== 'link' && !recipientEmail) {
      throw new ValidationError('Enter a recipient email address');
    }
    const sharedWithUser = recipientEmail
      ? await prisma.user.findUnique({ where: { email: recipientEmail } })
      : null;

    if (shareType === 'user' && !sharedWithUser) {
      throw new ValidationError('User with this email not found');
    }

    if (sharedWithUser?.id === userId) {
      throw new ValidationError('Cannot share file with yourself');
    }

    // Generate unique share token
    const token = uuidv4();

    // Create share
    const share = await prisma.fileShare.create({
      data: {
        fileId: id,
        sharedBy: userId,
        shareToken: token,
        shareType,
        permission,
        password: password ? await bcrypt.hash(password, 10) : null,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        maxViews: maxViews || null,
        ...(sharedWithUser && { sharedWith: sharedWithUser.id }),
        ...(recipientEmail && { sharedWithEmail: recipientEmail }),
      },
    });

    const shareUrl = shareUrlFor(token);
    await logActivity(userId, shareType === 'email' ? 'share_email_created' : 'share_link_created', 'file', id, file.name, req);
    await createNotification(userId, 'share_created', 'Share created', `"${file.name}" is ready to share.`, { fileId: id, shareId: share.id });

    let emailResult = null;
    let emailWarning = null;
    if (shareType === 'email' && recipientEmail) {
      emailResult = await sendShareInvitationEmail({
        to: recipientEmail,
        senderName: req.user.fullName || req.user.email,
        fileName: file.name,
        shareUrl,
        permission,
        expiresAt,
        passwordProtected: Boolean(password),
      });
      if (emailResult && !emailResult.success) {
        console.warn('EMAIL SEND FAILED:', emailResult.message || emailResult.error);
        emailWarning = emailResult.message || 'Email service failure';
      }
    }
    if (sharedWithUser) {
      await createNotification(sharedWithUser.id, 'share_received', 'New shared file', `${req.user.fullName || req.user.email} shared "${file.name}" with you.`, { fileId: id, shareId: share.id });
    }

    res.status(201).json({
      success: true,
      message: emailWarning ? `Share created, but email failed: ${emailWarning}` : 'File shared successfully',
      data: {
        ...sanitizeShare(share),
        shareUrl
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Share file with specific user
 */
const shareFileWithUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { sharedWithEmail, permission } = req.body;
    const userId = req.user.id;

    const file = await prisma.file.findUnique({
      where: { id },
    });

    if (!file || file.deletedAt || file.trashedAt) {
      throw new NotFoundError('File not found');
    }

    if (file.userId !== userId) {
      throw new ForbiddenError('You do not have permission to share this file');
    }

    // Find the user to share with
    const sharedWithUser = await prisma.user.findUnique({
      where: { email: sharedWithEmail },
    });

    if (!sharedWithUser) {
      throw new ValidationError('User with this email not found');
    }

    if (sharedWithUser.id === userId) {
      throw new ValidationError('Cannot share file with yourself');
    }

    // Check if already shared
    const existingShare = await prisma.fileShare.findFirst({
      where: {
        fileId: id,
        sharedWith: sharedWithUser.id,
        shareType: 'user',
        ...activeShare(new Date()),
      },
    });

    if (existingShare) {
      throw new ValidationError('File already shared with this user');
    }

    // Generate unique share token
    const shareToken = uuidv4();

    // Create share
    const share = await prisma.fileShare.create({
      data: {
        fileId: id,
        sharedBy: userId,
        sharedWith: sharedWithUser.id,
        shareToken,
        shareType: 'user',
        permission,
      },
    });

    await logActivity(userId, 'share_user_created', 'file', id, file.name, req);
    await createNotification(userId, 'share_created', 'File shared', `"${file.name}" was shared with ${sharedWithUser.email}.`, { fileId: id, shareId: share.id });
    await createNotification(sharedWithUser.id, 'share_received', 'New shared file', `${req.user.fullName || req.user.email} shared "${file.name}" with you.`, { fileId: id, shareId: share.id });

    res.status(201).json({
      success: true,
      data: {
        ...sanitizeShare(share),
        sharedWith: {
          id: sharedWithUser.id,
          email: sharedWithUser.email,
          fullName: sharedWithUser.fullName,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List all shares for a file
 */
const listFileShares = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const file = await prisma.file.findUnique({
      where: { id },
    });

    if (!file) {
      throw new NotFoundError('File not found');
    }

    if (file.userId !== userId) {
      throw new ForbiddenError('You do not have permission to view shares for this file');
    }

    const shares = await prisma.fileShare.findMany({
      where: { fileId: id },
      include: {
        sharedWithUser: {
          select: {
            id: true,
            email: true,
            fullName: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const sharesWithUrl = shares.map((share) => ({
      ...sanitizeShare(share),
      shareUrl: share.shareToken
        ? shareUrlFor(share.shareToken)
        : null,
    }));

    res.json({
      success: true,
      data: { shares: sharesWithUrl },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Revoke file share
 */
const revokeFileShare = async (req, res, next) => {
  try {
    const { id, shareId } = req.params;
    const userId = req.user.id;

    const file = await prisma.file.findUnique({
      where: { id },
    });

    if (!file) {
      throw new NotFoundError('File not found');
    }

    if (file.userId !== userId) {
      throw new ForbiddenError('You do not have permission to revoke shares for this file');
    }

    const share = await prisma.fileShare.findUnique({
      where: { id: shareId },
    });

    if (!share || share.fileId !== id) {
      throw new NotFoundError('Share not found');
    }

    if (share.sharedBy !== userId) {
      throw new ForbiddenError('You do not have permission to revoke this share');
    }

    await prisma.fileShare.update({
      where: { id: shareId },
      data: { isActive: false },
    });

    await logActivity(userId, 'share_revoked', 'file', id, file.name, req);
    await createNotification(userId, 'share_revoked', 'Share revoked', `Sharing for "${file.name}" was revoked.`, { fileId: id, shareId });

    res.json({
      success: true,
      message: 'Share revoked successfully',
    });
  } catch (error) {
    next(error);
  }
};

const accessSharedFile = async (req, res, next) => {
  try {
    const share = await authorizeShareLink(req, 'metadata');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      data: {
        file: {
          name: share.file.name,
          mimeType: share.file.mimeType,
          size: Number(share.file.size),
        },
        permission: share.permission,
        expiresAt: share.expiresAt,
        sharedBy: share.file.user,
      },
    });
  } catch (error) {
    next(error);
  }
};

const serveSharedFile = (action) => async (req, res, next) => {
  try {
    const share = await authorizeShareLink(req, action);
    const download = action === 'download';
    const counter = download ? 'downloadCount' : 'viewCount';
    Promise.all([
      prisma.file.update({
        where: { id: share.fileId },
        data: { [counter]: { increment: 1 }, lastAccessedAt: new Date() },
      }),
      logActivity(share.sharedBy, download ? 'shared_file_downloaded' : 'shared_file_viewed', 'file', share.fileId, share.file.name, req),
    ]).catch(() => {});
    const serve = download ? serveDownload : servePreview;
    return await serve(res, share.file);
  } catch (error) {
    next(error);
  }
};

const downloadSharedFile = serveSharedFile('download');
const previewSharedFile = serveSharedFile('preview');

const listReceivedShares = async (req, res, next) => {
  try {
    const shares = await prisma.fileShare.findMany({
      where: {
        ...activeShare(new Date()),
        sharedWith: req.user.id,
        shareType: { in: ['user', 'email'] },
        file: { deletedAt: null, trashedAt: null },
        AND: [{
          OR: [{ maxViews: null }, { maxViews: { gt: prisma.fileShare.fields.viewCount } }],
        }],
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        shareToken: true,
        file: { select: { name: true, mimeType: true, size: true } },
      },
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      data: shares.map(({ id, createdAt, shareToken, file }) => ({
        id, createdAt, shareToken, ...file, size: Number(file.size),
      })),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Share folder with user
 */
const shareFolder = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { sharedWithEmail, permission } = req.body;
    const userId = req.user.id;

    const folder = await prisma.folder.findUnique({
      where: { id },
    });

    if (!folder) {
      throw new NotFoundError('Folder not found');
    }

    if (folder.userId !== userId) {
      throw new ForbiddenError('You do not have permission to share this folder');
    }

    // Find the user to share with
    const sharedWithUser = await prisma.user.findUnique({
      where: { email: sharedWithEmail },
    });

    if (!sharedWithUser) {
      throw new ValidationError('User with this email not found');
    }

    if (sharedWithUser.id === userId) {
      throw new ValidationError('Cannot share folder with yourself');
    }

    // Check if already shared
    const existingShare = await prisma.folderShare.findFirst({
      where: {
        folderId: id,
        sharedWith: sharedWithUser.id,
      },
    });

    if (existingShare) {
      throw new ValidationError('Folder already shared with this user');
    }

    // Create share
    const share = await prisma.folderShare.create({
      data: {
        folderId: id,
        sharedBy: userId,
        sharedWith: sharedWithUser.id,
        permission,
      },
    });

    // Update folder share count
    await prisma.folder.update({
      where: { id },
      data: {
        isShared: true,
        shareCount: { increment: 1 },
      },
    });

    await logActivity(userId, 'folder_shared', 'folder', id, folder.name, req);
    await createNotification(userId, 'folder_shared', 'Folder shared', `"${folder.name}" was shared with ${sharedWithUser.email}.`, { folderId: id, shareId: share.id });
    await createNotification(sharedWithUser.id, 'folder_shared_with_you', 'New shared folder', `${req.user.fullName || req.user.email} shared "${folder.name}" with you.`, { folderId: id, shareId: share.id });

    res.status(201).json({
      success: true,
      data: {
        ...share,
        sharedWith: {
          id: sharedWithUser.id,
          email: sharedWithUser.email,
          fullName: sharedWithUser.fullName,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List folder shares
 */
const listFolderShares = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const folder = await prisma.folder.findUnique({
      where: { id },
    });

    if (!folder) {
      throw new NotFoundError('Folder not found');
    }

    if (folder.userId !== userId) {
      throw new ForbiddenError('You do not have permission to view shares for this folder');
    }

    const shares = await prisma.folderShare.findMany({
      where: { folderId: id },
      include: {
        sharedWithUser: {
          select: {
            id: true,
            email: true,
            fullName: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: { shares },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Revoke folder share
 */
const revokeFolderShare = async (req, res, next) => {
  try {
    const { id, shareId } = req.params;
    const userId = req.user.id;

    const folder = await prisma.folder.findUnique({
      where: { id },
    });

    if (!folder) {
      throw new NotFoundError('Folder not found');
    }

    if (folder.userId !== userId) {
      throw new ForbiddenError('You do not have permission to revoke shares for this folder');
    }

    const share = await prisma.folderShare.findUnique({
      where: { id: shareId },
    });

    if (!share) {
      throw new NotFoundError('Share not found');
    }

    if (share.sharedBy !== userId) {
      throw new ForbiddenError('You do not have permission to revoke this share');
    }

    await prisma.folderShare.update({
      where: { id: shareId },
      data: { isActive: false },
    });

    // Update folder share count
    await prisma.folder.update({
      where: { id },
      data: { shareCount: { decrement: 1 } },
    });

    await logActivity(userId, 'folder_share_revoked', 'folder', id, folder.name, req);
    await createNotification(userId, 'folder_share_revoked', 'Folder share revoked', `Sharing for "${folder.name}" was revoked.`, { folderId: id, shareId });

    res.json({
      success: true,
      message: 'Folder share revoked successfully',
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createFileShare,
  shareFileWithUser,
  listFileShares,
  revokeFileShare,
  accessSharedFile,
  downloadSharedFile,
  previewSharedFile,
  listReceivedShares,
  shareFolder,
  listFolderShares,
  revokeFolderShare,
};
