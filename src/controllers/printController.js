const prisma = require('../config/database');
const { uploadFromPath, servePrintFile, deletePrintStoredFile } = require('../config/storage');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs');
const sanitize = require('sanitize-filename');
const crypto = require('crypto');

// Helper to generate an 8-character alphanumeric code
const generateCode = async () => {
  let code;
  let exists = true;
  while (exists) {
    code = crypto.randomBytes(4).toString('hex').toUpperCase(); // 8 chars (e.g. 1A2B3C4D)
    const count = await prisma.printJob.count({ where: { code } });
    if (count === 0) exists = false;
  }
  return code;
};

// Upload files to Cloudinary and create PrintJob + PrintFiles
const uploadPrintJob = async (req, res, next) => {
  const uploadedFiles = [];
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, error: 'No files uploaded' });
    }

    const code = await generateCode();
    
    // Expires in 24 hours
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24);

    const printJob = await prisma.printJob.create({
      data: {
        code,
        expiresAt,
      },
    });

    const filePromises = req.files.map(async (file) => {
      const sanitizedName = sanitize(file.originalname);

      const uploaded = await uploadFromPath(file.path, {
        originalName: sanitizedName,
        mimeType: file.mimetype,
        folder: 'print-queue',
        isPrint: true,
      });

      uploadedFiles.push({ s3Key: uploaded.key, mimeType: file.mimetype });

      return prisma.printFile.create({
        data: {
          jobId: printJob.id,
          fileName: sanitizedName,
          fileSize: file.size,
          mimeType: file.mimetype,
          s3Key: uploaded.key,
        },
      });
    });

    const savedFiles = await Promise.all(filePromises);

    res.status(201).json({
      success: true,
      data: {
        code: printJob.code,
        expiresAt: printJob.expiresAt,
        files: savedFiles.map(f => ({
          id: f.id,
          fileName: f.fileName,
          fileSize: f.fileSize.toString(),
          mimeType: f.mimeType
        }))
      }
    });
  } catch (error) {
    console.error('Print upload error:', error);
    // Cleanup orphaned print objects
    for (const item of uploadedFiles) {
      try {
        await deletePrintStoredFile(item);
      } catch (err) {
        console.error('Failed to cleanup orphaned print file:', item.s3Key, err);
      }
    }
    next(error);
  } finally {
    // Cleanup temporary multer files
    if (req.files) {
      for (const file of req.files) {
        if (file.path) {
          fs.unlink(file.path, (err) => {
            if (err && err.code !== 'ENOENT') console.error('Failed to cleanup temp print file:', err);
          });
        }
      }
    }
  }
};

// Create a print job from an existing Drive file (no re-upload needed)
const createPrintJobFromDrive = async (req, res, next) => {
  try {
    const { fileId } = req.body;
    if (!fileId) {
      return res.status(400).json({ success: false, error: 'fileId is required' });
    }

    // Verify the file belongs to the user
    const file = await prisma.file.findFirst({
      where: { id: fileId, userId: req.user.id, deletedAt: null },
    });

    if (!file) {
      return res.status(404).json({ success: false, error: 'File not found' });
    }

    const code = await generateCode();
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24);

    const printJob = await prisma.printJob.create({
      data: {
        code,
        expiresAt,
      },
    });

    const printFile = await prisma.printFile.create({
      data: {
        jobId: printJob.id,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.mimeType,
        s3Key: file.s3Key,
        isDriveRef: true, // Mark as Drive reference so we don't delete the original
      },
    });

    res.status(201).json({
      success: true,
      data: {
        code: printJob.code,
        expiresAt: printJob.expiresAt,
        files: [{
          id: printFile.id,
          fileName: printFile.fileName,
          fileSize: printFile.fileSize.toString(),
          mimeType: printFile.mimeType,
        }]
      }
    });
  } catch (error) {
    console.error('Print from drive error:', error);
    next(error);
  }
};

// Get job details by code
const getPrintJob = async (req, res, next) => {
  try {
    const { code } = req.params;
    const printJob = await prisma.printJob.findUnique({ 
      where: { code },
      include: { files: true }
    });

    if (!printJob || (printJob.expiresAt && printJob.expiresAt < new Date())) {
      return res.status(404).json({ success: false, error: 'Code not found or expired' });
    }

    res.json({
      success: true,
      data: {
        code: printJob.code,
        status: printJob.status,
        createdAt: printJob.createdAt,
        expiresAt: printJob.expiresAt,
        files: printJob.files.map(f => ({
          id: f.id,
          fileName: f.fileName,
          fileSize: f.fileSize.toString(),
          mimeType: f.mimeType,
          downloads: f.downloads
        }))
      }
    });
  } catch (error) {
    next(error);
  }
};

// Download/Stream file (requires fileId now since a job can have multiple files)
const downloadPrintJob = async (req, res, next) => {
  try {
    const { code } = req.params;
    const { fileId } = req.query; // Must pass ?fileId=...
    const { preview } = req.query; // ?preview=true to view inline

    if (!fileId) {
      return res.status(400).json({ success: false, error: 'fileId query parameter required' });
    }

    const printFile = await prisma.printFile.findUnique({
      where: { id: fileId },
      include: { job: true }
    });

    if (!printFile || printFile.job.code !== code || (printFile.job.expiresAt && printFile.job.expiresAt < new Date())) {
      return res.status(404).json({ success: false, error: 'File not found or expired' });
    }

    if (preview !== 'true') {
      // Update download count if not previewing
      await prisma.printFile.update({
        where: { id: printFile.id },
        data: { downloads: { increment: 1 } }
      });
    }

    return servePrintFile(res, printFile, preview === 'true');
  } catch (error) {
    next(error);
  }
};

// Delete a single file from a print job
const deletePrintJob = async (req, res, next) => {
  try {
    const { code } = req.params;
    const { fileId } = req.query;
    
    if (fileId) {
      const printFile = await prisma.printFile.findUnique({ where: { id: fileId }, include: { job: true } });
      if (!printFile || printFile.job.code !== code) {
        return res.status(404).json({ success: false, error: 'File not found' });
      }
      // Only delete from storage if it's NOT a Drive reference
      if (!printFile.isDriveRef) {
        await deletePrintStoredFile(printFile).catch(console.error);
      }
      await prisma.printFile.delete({ where: { id: fileId } });
      return res.json({ success: true, message: 'File deleted successfully' });
    }

    // If no fileId, delete the whole job
    const printJob = await prisma.printJob.findUnique({ where: { code }, include: { files: true } });
    if (!printJob) return res.status(404).json({ success: false, error: 'Code not found' });

    for (const f of printJob.files) {
      // Only delete from storage if it's NOT a Drive reference
      if (!f.isDriveRef) {
        await deletePrintStoredFile(f).catch(console.error);
      }
    }
    await prisma.printJob.delete({ where: { id: printJob.id } });

    res.json({ success: true, message: 'Print job deleted successfully' });
  } catch (error) {
    next(error);
  }
};

// Cleanup expired jobs
const cleanupExpiredJobs = async () => {
  try {
    const expiredJobs = await prisma.printJob.findMany({
      where: { expiresAt: { lt: new Date() } },
      include: { files: true }
    });

    for (const job of expiredJobs) {
      try {
        for (const f of job.files) {
          // Only delete from storage if it's NOT a Drive reference
          if (!f.isDriveRef) {
            await deletePrintStoredFile(f).catch(console.error);
          }
        }
        await prisma.printJob.delete({ where: { id: job.id } });
      } catch (err) {
        console.error(`Failed to cleanup expired job ${job.id}:`, err);
      }
    }
  } catch (error) {
    console.error('Error during cleanupExpiredJobs:', error);
  }
};

module.exports = {
  uploadPrintJob,
  createPrintJobFromDrive,
  getPrintJob,
  downloadPrintJob,
  deletePrintJob,
  cleanupExpiredJobs
};
