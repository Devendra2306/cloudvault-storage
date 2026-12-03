const { getStorageQuotaBytes } = require('../services/userAccount');
const prisma = require('../config/database');
const { getCache, setCache } = require('../config/redis');

/**
 * Get user dashboard data
 */
const getDashboard = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const cacheKey = `dashboard_${userId}`;
    const cachedData = await getCache(cacheKey);
    if (cachedData) {
      const { sharedWithMe, ...data } = cachedData;
      return res.json({ success: true, data });
    }

    // Execute all queries in parallel
    const [
      user,
      recentFiles,
      starredFiles,
      sharedByMe,
      totalFiles,
      totalFolders,
      sharedItems,
      trashedItems
    ] = await Promise.all([
      // Get storage info
      prisma.user.findUnique({
        where: { id: userId },
        select: { storageUsed: true, plan: true, trialEndsAt: true, extraStorageBytes: true },
      }),
      // Get recent files
      prisma.file.findMany({
        where: { userId, deletedAt: null, trashedAt: null },
        orderBy: { lastAccessedAt: 'desc' },
        take: 10,
        include: { folder: { select: { id: true, name: true } } },
      }),
      // Get starred files
      prisma.file.findMany({
        where: { userId, isStarred: true, deletedAt: null, trashedAt: null },
        orderBy: { updatedAt: 'desc' },
        take: 10,
        include: { folder: { select: { id: true, name: true } } },
      }),
      // Get files shared by user
      prisma.fileShare.findMany({
        where: { sharedBy: userId, isActive: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { file: true },
      }),
      // Get quick stats
      prisma.file.count({ where: { userId, deletedAt: null, trashedAt: null } }),
      prisma.folder.count({ where: { userId, deletedAt: null } }),
      prisma.fileShare.count({ where: { sharedBy: userId, isActive: true } }),
      prisma.file.count({ where: { userId, trashedAt: { not: null } } })
    ]);

    const storageUsed = Number(user?.storageUsed || 0);
    const storageQuota = Number(getStorageQuotaBytes(user));
    const storagePercentage = storageQuota > 0 ? (storageUsed / storageQuota) * 100 : 0;

    const dataPayload = {
      storage: {
        used: storageUsed,
        quota: storageQuota,
        percentage: Math.round(storagePercentage * 100) / 100,
      },
      recentFiles: recentFiles.map((file) => ({
        ...file,
        size: Number(file.size),
        folderName: file.folder?.name || null,
        folder: undefined,
      })),
      starredFiles: starredFiles.map((file) => ({
        ...file,
        size: Number(file.size),
        folderName: file.folder?.name || null,
        folder: undefined,
      })),
      sharedByMe: sharedByMe.map((share) => ({
        file: {
          ...share.file,
          size: Number(share.file.size),
        },
        permission: share.permission,
        createdAt: share.createdAt,
      })),
      quickStats: {
        totalFiles,
        totalFolders,
        sharedItems,
        trashedItems,
      },
    };

    await setCache(cacheKey, dataPayload, 120);

    res.json({
      success: true,
      data: dataPayload,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getDashboard,
};
