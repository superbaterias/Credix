CREATE TYPE "PaymentRequestStatus" AS ENUM ('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED', 'REVIEW', 'REVERSED');
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('PROCESSING', 'APPROVED', 'DECLINED', 'UNKNOWN', 'REVERSED');

CREATE TABLE "PaymentRequest" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "externalReference" VARCHAR(25) NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "customerEmail" VARCHAR(254) NOT NULL,
    "cashUser" VARCHAR(64) NOT NULL DEFAULT 'POS',
    "status" "PaymentRequestStatus" NOT NULL DEFAULT 'PENDING',
    "emailDeliveryStatus" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "emailLastError" VARCHAR(64),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "PaymentRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentAttempt" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "paymentRequestId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'PROCESSING',
    "authorizationNumber" VARCHAR(64),
    "responseCode" VARCHAR(8),
    "providerMessage" VARCHAR(500),
    "lastFour" VARCHAR(4),
    "quota" INTEGER NOT NULL,
    "reversalStatus" VARCHAR(32),
    "reversalStartedAt" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),
    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentAudit" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "paymentRequestId" UUID NOT NULL,
    "attemptId" UUID,
    "event" VARCHAR(64) NOT NULL,
    "actor" VARCHAR(64) NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentAudit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RateLimitBucket" (
    "key" VARCHAR(64) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

CREATE UNIQUE INDEX "PaymentRequest_externalReference_key" ON "PaymentRequest"("externalReference");
CREATE UNIQUE INDEX "PaymentRequest_idempotencyKey_key" ON "PaymentRequest"("idempotencyKey");
CREATE UNIQUE INDEX "PaymentRequest_tokenHash_key" ON "PaymentRequest"("tokenHash");
CREATE INDEX "PaymentRequest_status_expiresAt_idx" ON "PaymentRequest"("status", "expiresAt");
CREATE INDEX "PaymentRequest_createdAt_idx" ON "PaymentRequest"("createdAt");
CREATE UNIQUE INDEX "PaymentAttempt_paymentRequestId_number_key" ON "PaymentAttempt"("paymentRequestId", "number");
CREATE INDEX "PaymentAttempt_status_startedAt_idx" ON "PaymentAttempt"("status", "startedAt");
CREATE INDEX "PaymentAudit_paymentRequestId_createdAt_idx" ON "PaymentAudit"("paymentRequestId", "createdAt");
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");

ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_paymentRequestId_fkey"
  FOREIGN KEY ("paymentRequestId") REFERENCES "PaymentRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentAudit" ADD CONSTRAINT "PaymentAudit_paymentRequestId_fkey"
  FOREIGN KEY ("paymentRequestId") REFERENCES "PaymentRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentAudit" ADD CONSTRAINT "PaymentAudit_attemptId_fkey"
  FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;
