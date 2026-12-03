ALTER TABLE "User" ALTER COLUMN "storageQuota" SET DEFAULT 5368709120;
ALTER TABLE "VerificationToken" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PrintJob" ADD COLUMN "deleteTokenHash" TEXT;
ALTER TABLE "PrintFile" ADD COLUMN "s3Location" TEXT;
DROP INDEX "PrintFile_s3Key_key";

UPDATE "File" SET "isPublic" = false WHERE "isPublic" = true;
UPDATE "User" SET "twoFactorEnabled" = false WHERE "twoFactorEnabled" = true;
UPDATE "VerificationToken"
SET "usedAt" = CURRENT_TIMESTAMP
WHERE "tokenType" = 'password_reset_otp' AND "usedAt" IS NULL;
