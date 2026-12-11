import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PAYMENT_REQUEST_STATUS } from '../payments/constants/payment-request-status.constant';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async expirePaymentRequests() {
    try {
      await this.prisma.paymentRequest.updateMany({
        where: {
          status: { in: [PAYMENT_REQUEST_STATUS.PENDING, PAYMENT_REQUEST_STATUS.FAILED] },
          expiresAt: { lte: new Date() },
        },
        data: { status: PAYMENT_REQUEST_STATUS.EXPIRED },
      });
      await this.prisma.rateLimitBucket.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    } catch {
      this.logger.error('Payment maintenance job failed');
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async flagStaleProcessing() {
    const configuredMinutes = Number(process.env.PAYMENT_STALE_ATTEMPT_MINUTES ?? 3);
    const minutes = Number.isFinite(configuredMinutes)
      ? Math.min(Math.max(configuredMinutes, 2), 30)
      : 3;
    const cutoff = new Date(Date.now() - minutes * 60_000);
    try {
      const staleCharges = await this.prisma.paymentAttempt.findMany({
        where: { status: 'PROCESSING', startedAt: { lt: cutoff } },
        select: { id: true, paymentRequestId: true },
        take: 100,
      });
      for (const attempt of staleCharges) {
        await this.prisma.$transaction(async (tx) => {
          const changed = await tx.paymentRequest.updateMany({
            where: { id: attempt.paymentRequestId, status: PAYMENT_REQUEST_STATUS.PROCESSING },
            data: { status: PAYMENT_REQUEST_STATUS.REVIEW },
          });
          if (changed.count !== 1) return;
          await tx.paymentAttempt.updateMany({
            where: { id: attempt.id, status: 'PROCESSING' },
            data: { status: 'UNKNOWN', completedAt: new Date() },
          });
          await tx.paymentAudit.create({
            data: {
              paymentRequestId: attempt.paymentRequestId,
              attemptId: attempt.id,
              event: 'STALE_PAYMENT_MARKED_FOR_REVIEW',
              actor: 'SYSTEM',
            },
          });
        });
      }

      const staleReversals = await this.prisma.paymentAttempt.findMany({
        where: { reversalStatus: 'PROCESSING', reversalStartedAt: { lt: cutoff } },
        select: { id: true, paymentRequestId: true },
        take: 100,
      });
      for (const attempt of staleReversals) {
        await this.prisma.$transaction(async (tx) => {
          const changed = await tx.paymentRequest.updateMany({
            where: { id: attempt.paymentRequestId, status: PAYMENT_REQUEST_STATUS.PROCESSING },
            data: { status: PAYMENT_REQUEST_STATUS.REVIEW },
          });
          if (changed.count !== 1) return;
          await tx.paymentAttempt.updateMany({
            where: { id: attempt.id, reversalStatus: 'PROCESSING' },
            data: { reversalStatus: 'REVIEW' },
          });
          await tx.paymentAudit.create({
            data: {
              paymentRequestId: attempt.paymentRequestId,
              attemptId: attempt.id,
              event: 'STALE_REVERSAL_MARKED_FOR_REVIEW',
              actor: 'SYSTEM',
            },
          });
        });
      }
    } catch {
      this.logger.error('Stale payment scan failed');
    }
  }
}
