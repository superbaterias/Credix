ALTER TABLE "PaymentRequest"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE VARCHAR(16) USING "status"::text,
  ALTER COLUMN "status" SET DEFAULT 'PENDING';

ALTER TABLE "PaymentAttempt"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE VARCHAR(16) USING "status"::text,
  ALTER COLUMN "status" SET DEFAULT 'PROCESSING';

DROP TYPE "PaymentRequestStatus";
DROP TYPE "PaymentAttemptStatus";
