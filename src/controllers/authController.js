const { randomInt, randomUUID: uuidv4 } = require('node:crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../config/database');
const {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} = require('../config/jwt');
const { sendVerificationEmail, sendWelcomeEmail, sendOtpEmail, sendPasswordChangedEmail } = require('../config/email');
const { verifyFirebaseIdToken } = require('../config/firebase');
const { isEmailVerificationEnforced } = require('../config/emailPolicy');
const {
  formatAccountUser,
  newUserTrialData,
  logActivity,
} = require('../services/userAccount');
const {
  AuthenticationError,
  ValidationError,
  NotFoundError,
} = require('../middleware/errorHandler');
const { verifyTurnstileToken } = require('../services/turnstileService');

const formatAuthUser = (user) => formatAccountUser(user);
const isTurnstileRequired = () => {
  if (!process.env.TURNSTILE_SECRET_KEY) return false;
  if (process.env.TURNSTILE_REQUIRED !== undefined) {
    return process.env.TURNSTILE_REQUIRED === 'true';
  }
  return process.env.NODE_ENV === 'production';
};

const logEmailResult = (label, result) => {
  if (result?.success === false) {
    console.error(`${label} failed:`, result?.error || result?.message || 'Unknown error');
  }
};

const createAuthPayload = async (user, req, rememberMe = true) => {
  const accessToken = generateAccessToken({ userId: user.id });
  const ttlDays = rememberMe ? 30 : 1;
  const configuredToken = generateRefreshToken({ userId: user.id });
  const configuredExpiry = verifyRefreshToken(configuredToken).exp * 1000;
  const requestedExpiry = Date.now() + ttlDays * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(Math.floor(Math.min(configuredExpiry, requestedExpiry) / 1000) * 1000);
  const refreshToken = generateRefreshToken({ userId: user.id }, expiresAt);

  await prisma.session.create({
    data: {
      userId: user.id,
      refreshToken,
      expiresAt,
      ipAddress: req.ip,
      deviceInfo: req.headers['user-agent'],
    },
  });

  return {
    accessToken,
    refreshToken,
    user: formatAuthUser(user),
  };
};

/**
 * Register a new user
 */
const register = async (req, res, next) => {
  try {
    const { email, password, fullName, turnstileToken } = req.body;

    // Verify Turnstile token if provided
    if (turnstileToken) {
      const turnstileResult = await verifyTurnstileToken(turnstileToken, req.ip);
      if (!turnstileResult.success) {
        throw new ValidationError(turnstileResult.error || 'Security verification failed');
      }
    } else if (isTurnstileRequired()) {
      // Turnstile is configured but no token provided
      throw new ValidationError('Security verification is required');
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new ValidationError('User with this email already exists');
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 12);

    // Create user
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName,
        authProvider: 'email',
        isVerified: !isEmailVerificationEnforced(),
        ...newUserTrialData(),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        storageUsed: true,
        storageQuota: true,
        role: true,
        isVerified: true,
        createdAt: true,
      },
    });

    if (isEmailVerificationEnforced()) {
      // Create verification link token
      const verificationToken = uuidv4();

      await prisma.verificationToken.create({
        data: {
          userId: user.id,
          token: verificationToken,
          tokenType: 'email_verification',
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });

      // Send verification email with one-time link
      try {
        const emailResult = await sendVerificationEmail(email, verificationToken);
        logEmailResult('Verification email', emailResult);
      } catch (emailError) {
        console.error('Verification email send failure:', emailError.message);
      }

      res.status(201).json({
        success: true,
        message: 'Registration successful. Please check your email to verify your account.',
        data: { email, fullName },
      });
    } else {
      // Send welcome email immediately since verification is bypassed
      try {
        const emailResult = await sendWelcomeEmail(email, fullName);
        logEmailResult('Welcome email', emailResult);
      } catch (emailError) {
        console.error('Welcome email send failure:', emailError.message);
      }

      res.status(201).json({
        success: true,
        message: 'Registration successful. You can now log in.',
        data: { email, fullName },
      });
    }
  } catch (error) {
    next(error);
  }
};

/**
 * Resend email verification link
 */
const resendVerification = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) {
      throw new ValidationError('Email is required');
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        fullName: true,
        isVerified: true,
      },
    });

    if (!user) {
      return res.json({
        success: true,
        message: 'If an account exists and needs verification, a new verification email has been sent',
      });
    }

    if (user.isVerified) {
      return res.json({
        success: true,
        message: 'Email is already verified. Please log in.',
      });
    }

    const verificationToken = uuidv4();

    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        token: verificationToken,
        tokenType: 'email_verification',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    try {
      const emailResult = await sendVerificationEmail(email, verificationToken);
      logEmailResult('Verification email resend', emailResult);
    } catch (emailError) {
      console.error('Verification email resend failure:', emailError.message);
    }

    res.json({
      success: true,
      message: 'If an account exists and needs verification, a new verification email has been sent',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Login user
 */
const login = async (req, res, next) => {
  try {
    const { email, password, turnstileToken, rememberMe = true } = req.body;

    // Verify Turnstile token if provided
    if (turnstileToken) {
      const turnstileResult = await verifyTurnstileToken(turnstileToken, req.ip);
      if (!turnstileResult.success) {
        throw new ValidationError(turnstileResult.error || 'Security verification failed');
      }
    } else if (isTurnstileRequired()) {
      // Turnstile is configured but no token provided
      throw new ValidationError('Security verification is required');
    }

    // Find user
    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new AuthenticationError('Invalid email or password');
    }

    if (!user.isActive) {
      throw new AuthenticationError('Account is deactivated');
    }

    // Check email verification
    if (isEmailVerificationEnforced() && !user.isVerified) {
      throw new AuthenticationError('Please verify your email before logging in');
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new AuthenticationError('Invalid email or password');
    }

    // Update last login
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await logActivity(user.id, 'login', 'auth', user.id, user.email, req);
    const authPayload = await createAuthPayload(user, req, rememberMe);

    res.json({
      success: true,
      data: authPayload,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Logout user
 */
const logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    if (refreshToken) {
      // Revoke refresh token
      await prisma.session.updateMany({
        where: { refreshToken },
        data: { revokedAt: new Date() },
      });
    }

    res.json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Refresh access token
 */
const refreshToken = async (req, res, next) => {
  try {
    const { refreshToken: token } = req.body;

    if (!token) {
      throw new AuthenticationError('Refresh token is required');
    }

    // Verify refresh token
    const decoded = verifyRefreshToken(token);

    // Check if token exists in database and is not revoked
    const session = await prisma.session.findUnique({
      where: { refreshToken: token },
    });

    const now = new Date();
    if (!session || session.userId !== decoded.userId || session.revokedAt || session.expiresAt <= now) {
      throw new AuthenticationError('Invalid or expired refresh token');
    }

    const expiresAt = new Date(Math.min(session.expiresAt.getTime(), decoded.exp * 1000));
    const nextRefreshToken = generateRefreshToken({ userId: session.userId }, expiresAt);
    const rotated = await prisma.session.updateMany({
      where: { id: session.id, refreshToken: token, revokedAt: null, expiresAt: { gt: now } },
      data: { refreshToken: nextRefreshToken, expiresAt },
    });
    if (!rotated.count) throw new AuthenticationError('Invalid or expired refresh token');

    const accessToken = generateAccessToken({ userId: session.userId });
    res.json({
      success: true,
      data: { accessToken, refreshToken: nextRefreshToken },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Verify email with one-time link token
 */
const verifyEmail = async (req, res, next) => {
  try {
    const { token } = req.body;
    if (!token) throw new ValidationError('Verification link is required');

    const verificationToken = await prisma.verificationToken.findFirst({
      where: {
        token,
        tokenType: 'email_verification',
      },
      include: { user: true },
      orderBy: { createdAt: 'desc' },
    });

    if (!verificationToken) {
      throw new ValidationError('Verification link is invalid or expired');
    }

    if (verificationToken.usedAt) {
      throw new ValidationError('Email already verified');
    }

    if (verificationToken.expiresAt < new Date()) {
      throw new ValidationError('Verification link has expired');
    }

    // Mark token as used
    await prisma.verificationToken.update({
      where: { id: verificationToken.id },
      data: { usedAt: new Date() },
    });

    await prisma.user.update({
      where: { id: verificationToken.userId },
      data: { isVerified: true },
    });

    // Send welcome email
    try {
      const welcomeResult = await sendWelcomeEmail(verificationToken.user.email, verificationToken.user.fullName);
      logEmailResult('Welcome email', welcomeResult);
    } catch (emailError) {
      console.error('Welcome email send failure:', emailError.message);
    }

    res.json({
      success: true,
      message: 'Email verified successfully',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Generate a 6-digit OTP
 */
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const generateOtp = () => String(randomInt(100000, 1000000));

/**
 * Request password reset — sends 6-digit OTP to email
 */
const forgotPassword = async (req, res, next) => {
  try {
    const { email, turnstileToken } = req.body;

    // Verify Turnstile token if provided
    if (turnstileToken) {
      const turnstileResult = await verifyTurnstileToken(turnstileToken, req.ip);
      if (!turnstileResult.success) {
        throw new ValidationError(turnstileResult.error || 'Security verification failed');
      }
    } else if (isTurnstileRequired()) {
      throw new ValidationError('Security verification is required');
    }

    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return res.json({
        success: true,
        message: 'If an account exists with this email, an OTP has been sent',
      });
    }

    const otp = generateOtp();
    const hashedOtp = await bcrypt.hash(otp, 10);
    const issued = await prisma.$transaction(async (tx) => {
      // Lock the account so concurrent requests cannot issue overlapping challenges.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
      const now = new Date();
      const recent = await tx.verificationToken.findFirst({
        where: {
          userId: user.id,
          tokenType: 'password_reset_otp',
          createdAt: { gt: new Date(now.getTime() - OTP_COOLDOWN_MS) },
        },
      });
      if (recent) return false;

      await tx.verificationToken.updateMany({
        where: { userId: user.id, tokenType: 'password_reset_otp', usedAt: null },
        data: { usedAt: now },
      });
      await tx.verificationToken.create({
        data: {
          userId: user.id,
          token: hashedOtp,
          tokenType: 'password_reset_otp',
          expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        },
      });
      return true;
    });

    if (issued) {
      try {
        await sendOtpEmail(email, user.fullName || email.split('@')[0], otp);
      } catch (emailError) {
        console.error('OTP email send failure:', emailError.message);
      }
    }

    res.json({
      success: true,
      message: 'If an account exists with this email, an OTP has been sent',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Verify OTP — returns a reset session token
 */
const verifyOtp = async (req, res, next) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) throw new ValidationError('Email and OTP are required');

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new ValidationError('Invalid OTP or email');

    const now = new Date();
    const challenge = await prisma.verificationToken.findFirst({
      where: {
        userId: user.id,
        tokenType: 'password_reset_otp',
        token: { startsWith: '$2' },
        usedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!challenge) throw new ValidationError('Invalid or expired OTP');

    const filter = { id: challenge.id, usedAt: null, expiresAt: { gt: now } };
    const attempt = await prisma.verificationToken.updateMany({
      where: { ...filter, attempts: { lt: MAX_OTP_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (!attempt.count || !(await bcrypt.compare(String(otp).trim(), challenge.token))) {
      throw new ValidationError('Invalid or expired OTP');
    }

    const resetToken = uuidv4();
    await prisma.$transaction(async (tx) => {
      const consumed = await tx.verificationToken.updateMany({
        where: { ...filter, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (!consumed.count) throw new ValidationError('Invalid or expired OTP');
      await tx.verificationToken.create({
        data: {
          userId: user.id,
          token: resetToken,
          tokenType: 'password_reset',
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });
    });

    res.json({
      success: true,
      data: { resetToken },
      message: 'OTP verified. You can now reset your password.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Reset password
 */
const resetPassword = async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;

    const verificationToken = await prisma.verificationToken.findFirst({
      where: {
        token,
        tokenType: 'password_reset',
        usedAt: null,
      },
    });

    if (!verificationToken) throw new ValidationError('Invalid or expired reset token');
    if (verificationToken.expiresAt < new Date()) throw new ValidationError('Reset token has expired. Please start over.');

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await prisma.$transaction(async (tx) => {
      const now = new Date();
      const consumed = await tx.verificationToken.updateMany({
        where: { id: verificationToken.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (!consumed.count) throw new ValidationError('Invalid or expired reset token');

      await tx.user.update({
        where: { id: verificationToken.userId },
        data: { passwordHash },
      });
      await tx.session.updateMany({
        where: { userId: verificationToken.userId },
        data: { revokedAt: now },
      });
    });

    // Send confirmation email
    try {
      const user = await prisma.user.findUnique({ where: { id: verificationToken.userId }, select: { email: true, fullName: true } });
      if (user) await sendPasswordChangedEmail(user.email, user.fullName || user.email.split('@')[0]);
    } catch {}

    res.json({
      success: true,
      message: 'Password reset successfully. Please login with your new password.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Login or register via Firebase ID token (Google, GitHub, Microsoft)
 */
const firebaseAuth = async (req, res, next) => {
  try {
    const { idToken } = req.body;
    if (!idToken) throw new ValidationError('Firebase ID token is required');

    const decoded = await verifyFirebaseIdToken(idToken);
    if (decoded.email_verified !== true || typeof decoded.email !== 'string' || !decoded.email.trim()) {
      throw new AuthenticationError('A verified Firebase email is required');
    }
    const email = decoded.email.trim().toLowerCase();

    const displayName = decoded.name || email.split('@')[0];
    const photo = decoded.picture || null;
    const authProvider = decoded.firebase?.sign_in_provider?.replace('.com', '') || 'firebase';

    let user = await prisma.user.findUnique({ where: { email } });
    let isNew = false;

    if (!user) {
      isNew = true;
      const passwordHash = await bcrypt.hash(uuidv4(), 12);
      user = await prisma.user.create({
        data: {
          email,
          passwordHash,
          fullName: displayName,
          avatarUrl: photo,
          authProvider,
          isVerified: true,
          ...newUserTrialData(),
        },
      });
    } else if (!user.isActive) {
      throw new AuthenticationError('Account is deactivated');
    }

    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        authProvider,
        ...(photo ? { avatarUrl: photo } : {}),
        ...(displayName ? { fullName: displayName } : {}),
        isVerified: true,
      },
    });

    await logActivity(user.id, isNew ? 'signup_oauth' : 'oauth_login', 'auth', user.id, authProvider, req);
    const authPayload = await createAuthPayload(user, req, true);
    res.json({ success: true, data: authPayload });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  resendVerification,
  login,
  logout,
  refreshToken,
  verifyEmail,
  forgotPassword,
  verifyOtp,
  resetPassword,
  firebaseAuth,
};
