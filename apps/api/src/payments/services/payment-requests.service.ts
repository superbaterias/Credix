import {
  ConflictException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PAYMENT_ATTEMPT_STATUS } from '../constants/payment-attempt-status.constant';
import { PAYMENT_REQUEST_STATUS } from '../constants/payment-request-status.constant';
import { PrismaService } from '../../prisma/prisma.service';
import { CredixClient, isCredixApproved, ProviderOutcomeUnknownError } from '../credix/credix-client.service';
import { CredixCrypto } from '../credix/credix-crypto';
import { PaymentEmailService } from '../email/payment-email.service';
import type { ChargePaymentDto } from '../dto/charge-payment.dto';
import type { CreatePaymentRequestDto } from '../dto/create-payment-request.dto';
import type { PaymentAttemptStatus } from '../types/payment-attempt-status.type';
import type { PaymentRequestStatus } from '../types/payment-request-status.type';
import { allowedInstallmentValues, cardDataError } from '../rules/payment-rules';

@Injectable()
export class PaymentRequestsService {
  private readonly logger = new Logger(PaymentRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CredixCrypto,
    private readonly credix: CredixClient,
    private readonly email: PaymentEmailService,
  ) {}

  async create(dto: CreatePaymentRequestDto, idempotencyKey: string) {
    if (!/^[\w.:\-]{8,128}$/.test(idempotencyKey)) {
      throw new UnprocessableEntityException('Idempotency-Key must contain 8 to 128 safe characters');
    }
    const existing = await this.prisma.paymentRequest.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      const sameRequest =
        existing.externalReference === dto.externalReference &&
        existing.amountMinor === dto.amountMinor &&
        existing.currency === dto.currency &&
        existing.customerEmail.toLowerCase() === dto.customerEmail.toLowerCase() &&
        existing.cashUser === dto.cashUser;
      if (!sameRequest) throw new ConflictException('Idempotency-Key was already used with different payment data');
      return this.staffView(existing);
    }

    const token = randomBytes(32).toString('hex');
    const tokenHash = this.crypto.tokenHash(token);
    const ttlHours = this.positiveInteger(process.env.PAYMENT_LINK_TTL_HOURS, 24, 168);
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
    let request;
    try {
      request = await this.prisma.$transaction(async (tx) => {
        const created = await tx.paymentRequest.create({
          data: {
            externalReference: dto.externalReference,
            idempotencyKey,
            tokenHash,
            amountMinor: dto.amountMinor,
            currency: dto.currency,
            customerEmail: dto.customerEmail,
            cashUser: dto.cashUser,
            expiresAt,
          },
        });
        await tx.paymentAudit.create({
          data: {
            paymentRequestId: created.id,
            event: 'PAYMENT_REQUEST_CREATED',
            actor: 'POS_API',
            details: { currency: created.currency, amountMinor: created.amountMinor },
          },
        });
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const sameKey = await this.prisma.paymentRequest.findUnique({ where: { idempotencyKey } });
        if (sameKey) {
          const sameRequest =
            sameKey.externalReference === dto.externalReference &&
            sameKey.amountMinor === dto.amountMinor &&
            sameKey.currency === dto.currency &&
            sameKey.customerEmail.toLowerCase() === dto.customerEmail.toLowerCase() &&
            sameKey.cashUser === dto.cashUser;
          if (sameRequest) return this.staffView(sameKey);
          throw new ConflictException('Idempotency-Key was already used with different payment data');
        }
        const prior = await this.prisma.paymentRequest.findUnique({
          where: { externalReference: dto.externalReference },
        });
        if (prior) throw new ConflictException('A payment request already exists for this reference');
      }
      throw error;
    }

    const emailStatus = await this.deliver(request, token);
    const updated = await this.prisma.paymentRequest.update({
      where: { id: request.id },
      data: {
        emailDeliveryStatus: emailStatus.ok ? 'SENT' : 'FAILED',
        emailLastError: emailStatus.ok ? null : emailStatus.errorCode,
      },
    });
    return this.staffView(updated);
  }

  async getForStaff(id: string) {
    const request = await this.prisma.paymentRequest.findUnique({
      where: { id },
      include: {
        attempts: { orderBy: { number: 'desc' }, take: 10 },
        audits: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!request) throw new NotFoundException('Payment request not found');
    return {
      ...this.staffView(request),
      attempts: request.attempts.map((attempt) => ({
        id: attempt.id,
        number: attempt.number,
        status: attempt.status,
        authorizationNumber: attempt.authorizationNumber,
        responseCode: attempt.responseCode,
        message: attempt.providerMessage,
        lastFour: attempt.lastFour,
        quota: attempt.quota,
        reversalStatus: attempt.reversalStatus,
        startedAt: attempt.startedAt,
        completedAt: attempt.completedAt,
      })),
      events: request.audits.map((audit) => ({
        event: audit.event,
        actor: audit.actor,
        details: audit.details,
        createdAt: audit.createdAt,
      })),
    };
  }

  async resend(id: string) {
    const current = await this.prisma.paymentRequest.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Payment request not found');
    if (
      current.status === PAYMENT_REQUEST_STATUS.PAID ||
      current.status === PAYMENT_REQUEST_STATUS.REVERSED ||
      current.status === PAYMENT_REQUEST_STATUS.CANCELLED
    ) {
      throw new ConflictException('This payment request can no longer be sent');
    }
    if (current.expiresAt <= new Date()) {
      await this.expire(current.id);
      throw new GoneException('This payment request has expired');
    }

    const token = randomBytes(32).toString('hex');
    const updated = await this.prisma.paymentRequest.updateMany({
      where: {
        id,
        tokenHash: current.tokenHash,
        status: { in: [PAYMENT_REQUEST_STATUS.PENDING, PAYMENT_REQUEST_STATUS.FAILED] },
        expiresAt: { gt: new Date() },
      },
      data: {
        tokenHash: this.crypto.tokenHash(token),
        emailDeliveryStatus: 'PENDING',
        emailLastError: null,
      },
    });
    if (updated.count !== 1) throw new ConflictException('Payment request is currently processing');
    await this.audit(id, null, 'PAYMENT_LINK_ROTATED', 'POS_API');
    const emailStatus = await this.deliver(current, token);
    const saved = await this.prisma.paymentRequest.update({
      where: { id },
      data: {
        emailDeliveryStatus: emailStatus.ok ? 'SENT' : 'FAILED',
        emailLastError: emailStatus.ok ? null : emailStatus.errorCode,
      },
    });
    return this.staffView(saved);
  }

  async cancel(id: string) {
    const request = await this.prisma.paymentRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Payment request not found');
    const cancelled = await this.prisma.paymentRequest.updateMany({
      where: {
        id,
        tokenHash: request.tokenHash,
        status: { in: [PAYMENT_REQUEST_STATUS.PENDING, PAYMENT_REQUEST_STATUS.FAILED] },
      },
      data: {
        status: PAYMENT_REQUEST_STATUS.CANCELLED,
      },
    });
    if (cancelled.count !== 1) throw new ConflictException('Only a pending or declined request can be cancelled');
    await this.audit(id, null, 'PAYMENT_REQUEST_CANCELLED', 'POS_API');
    return this.getForStaff(id);
  }

  async getForCustomer(token: string) {
    const request = await this.findByToken(token);
    if (request.expiresAt <= new Date()) {
      await this.expire(request.id);
      return {
        status: PAYMENT_REQUEST_STATUS.EXPIRED,
        externalReference: request.externalReference,
        amountMinor: request.amountMinor,
        currency: request.currency,
        expiresAt: request.expiresAt,
        allowedInstallments: this.allowedInstallments(),
      };
    }
    return {
      status: request.status,
      externalReference: request.externalReference,
      amountMinor: request.amountMinor,
      currency: request.currency,
      expiresAt: request.expiresAt,
      allowedInstallments: this.allowedInstallments(),
    };
  }

  async charge(token: string, dto: ChargePaymentDto) {
    const request = await this.findByToken(token);
    await this.consumeRateLimit(request.tokenHash);
    if (request.expiresAt <= new Date()) {
      await this.expire(request.id);
      throw new GoneException('This payment request has expired');
    }
    if (request.status === PAYMENT_REQUEST_STATUS.PAID) {
      throw new ConflictException('This payment has already been approved');
    }
    if (request.status === PAYMENT_REQUEST_STATUS.REVIEW || request.status === PAYMENT_REQUEST_STATUS.PROCESSING) {
      throw new ConflictException('This payment is being reviewed. Contact the merchant before retrying.');
    }
    if (
      request.status === PAYMENT_REQUEST_STATUS.REVERSED ||
      request.status === PAYMENT_REQUEST_STATUS.CANCELLED ||
      request.status === PAYMENT_REQUEST_STATUS.EXPIRED
    ) {
      throw new GoneException('This payment request is no longer available');
    }
    const quotas = this.allowedInstallments();
    if (!quotas.includes(dto.quota)) {
      throw new UnprocessableEntityException('Select one of the available installment options');
    }
    this.validateCard(dto);
    this.credix.ensureAuthorizationConfigured();

    const maxAttempts = this.positiveInteger(process.env.PAYMENT_MAX_ATTEMPTS, 5, 20);
    const started = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.paymentRequest.updateMany({
        where: {
          id: request.id,
          status: { in: [PAYMENT_REQUEST_STATUS.PENDING, PAYMENT_REQUEST_STATUS.FAILED] },
          expiresAt: { gt: new Date() },
        },
        data: { status: PAYMENT_REQUEST_STATUS.PROCESSING },
      });
      if (changed.count !== 1) return { conflict: true as const };
      const previousAttempts = await tx.paymentAttempt.count({ where: { paymentRequestId: request.id } });
      if (previousAttempts >= maxAttempts) {
        await tx.paymentRequest.update({
          where: { id: request.id },
          data: { status: PAYMENT_REQUEST_STATUS.FAILED },
        });
        return { limited: true as const };
      }
      const attempt = await tx.paymentAttempt.create({
        data: {
          paymentRequestId: request.id,
          number: previousAttempts + 1,
          lastFour: dto.cardNumber.slice(-4),
          quota: dto.quota,
        },
      });
      await tx.paymentAudit.create({
        data: {
          paymentRequestId: request.id,
          attemptId: attempt.id,
          event: 'PAYMENT_ATTEMPT_STARTED',
          actor: 'CUSTOMER',
          details: { quota: dto.quota },
        },
      });
      return { attempt, limited: false as const };
    });
    if ('conflict' in started) throw new ConflictException('Payment request is already being processed');
    if (started.limited) throw new HttpException('No more attempts are available for this payment', HttpStatus.TOO_MANY_REQUESTS);

    try {
      const result = await this.credix.authorize({
        cardNumber: dto.cardNumber,
        expiration: dto.expiration,
        cvv: dto.cvv,
        amountMinor: request.amountMinor,
        currency: request.currency as '188' | '840',
        quota: dto.quota,
        cashUser: request.cashUser,
      });
      if (isCredixApproved(result.type, result.responseCode)) {
        await this.finishAttempt(request.id, started.attempt.id, {
          attempt: PAYMENT_ATTEMPT_STATUS.APPROVED,
          request: PAYMENT_REQUEST_STATUS.PAID,
          authorizationNumber: result.authorizationNumber,
          responseCode: result.responseCode,
          message: result.message,
        });
        return { status: 'PAID', message: 'Pago aprobado.' };
      }
      if (result.type === 'error') {
        await this.finishAttempt(request.id, started.attempt.id, {
          attempt: PAYMENT_ATTEMPT_STATUS.DECLINED,
          request: PAYMENT_REQUEST_STATUS.FAILED,
          authorizationNumber: result.authorizationNumber,
          responseCode: result.responseCode,
          message: result.message,
        });
        return {
          status: 'FAILED',
          message: this.customerDeclineMessage(result.responseCode),
        };
      }
      await this.finishAttempt(request.id, started.attempt.id, {
        attempt: PAYMENT_ATTEMPT_STATUS.UNKNOWN,
        request: PAYMENT_REQUEST_STATUS.REVIEW,
        authorizationNumber: result.authorizationNumber,
        responseCode: result.responseCode,
        message: result.message,
      });
      return {
        status: 'REVIEW',
        message: 'No pudimos confirmar el resultado. No vuelvas a intentarlo; el comercio verificará el pago.',
      };
    } catch (error) {
      if (error instanceof ProviderOutcomeUnknownError) {
        await this.finishAttempt(request.id, started.attempt.id, {
          attempt: PAYMENT_ATTEMPT_STATUS.UNKNOWN,
          request: PAYMENT_REQUEST_STATUS.REVIEW,
          message: 'Provider outcome unknown',
        });
        return {
          status: 'REVIEW',
          message: 'No pudimos confirmar el resultado. No vuelvas a intentarlo; el comercio verificará el pago.',
        };
      }
      await this.finishAttempt(request.id, started.attempt.id, {
        attempt: PAYMENT_ATTEMPT_STATUS.UNKNOWN,
        request: PAYMENT_REQUEST_STATUS.REVIEW,
        message: 'Provider response could not be classified',
      });
      return {
        status: 'REVIEW',
        message: 'No pudimos confirmar el resultado. No vuelvas a intentarlo; el comercio verificará el pago.',
      };
    } finally {
      dto.cardNumber = '';
      dto.expiration = '';
      dto.cvv = '';
    }
  }

  async reverse(id: string) {
    this.credix.ensureReversalConfigured();
    const request = await this.prisma.paymentRequest.findUnique({
      where: { id },
      include: { attempts: { orderBy: { number: 'desc' }, take: 1 } },
    });
    if (!request) throw new NotFoundException('Payment request not found');
    if (request.status !== PAYMENT_REQUEST_STATUS.PAID) {
      throw new ConflictException('Only an approved payment can be reversed through this operation');
    }
    const attempt = request.attempts[0];
    if (!attempt?.authorizationNumber || !attempt.lastFour) {
      throw new ConflictException('The provider authorization details required for reversal are unavailable');
    }
    const locked = await this.prisma.paymentRequest.updateMany({
      where: { id, status: PAYMENT_REQUEST_STATUS.PAID },
      data: { status: PAYMENT_REQUEST_STATUS.PROCESSING },
    });
    if (locked.count !== 1) throw new ConflictException('This payment is already being reversed');
    await this.prisma.paymentAttempt.update({
      where: { id: attempt.id },
      data: { reversalStatus: 'PROCESSING', reversalStartedAt: new Date() },
    });
    await this.audit(id, attempt.id, 'REVERSAL_STARTED', 'POS_API');
    try {
      const result = await this.credix.reverse({
        cardLastFour: attempt.lastFour,
        authorizationNumber: attempt.authorizationNumber,
        amountMinor: request.amountMinor,
        currency: request.currency as '188' | '840',
      });
      const approved = isCredixApproved(result.type, result.responseCode);
      const status = approved ? PAYMENT_REQUEST_STATUS.REVERSED : PAYMENT_REQUEST_STATUS.REVIEW;
      await this.prisma.$transaction([
        this.prisma.paymentRequest.update({ where: { id }, data: { status } }),
        this.prisma.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            reversalStatus: approved ? 'REVERSED' : 'REVIEW',
          },
        }),
        this.prisma.paymentAudit.create({
          data: {
            paymentRequestId: id,
            attemptId: attempt.id,
            event: approved ? 'REVERSAL_APPROVED' : 'REVERSAL_REVIEW',
            actor: 'POS_API',
            details: { responseCode: result.responseCode ?? null },
          },
        }),
      ]);
      return { status: approved ? 'REVERSED' : 'REVIEW', responseCode: result.responseCode };
    } catch {
      await this.prisma.$transaction([
        this.prisma.paymentRequest.update({ where: { id }, data: { status: PAYMENT_REQUEST_STATUS.REVIEW } }),
        this.prisma.paymentAttempt.update({ where: { id: attempt.id }, data: { reversalStatus: 'REVIEW' } }),
        this.prisma.paymentAudit.create({
          data: { paymentRequestId: id, attemptId: attempt.id, event: 'REVERSAL_OUTCOME_UNKNOWN', actor: 'POS_API' },
        }),
      ]);
      return { status: 'REVIEW', message: 'Reversal outcome is unknown; verify with Credix before retrying.' };
    }
  }

  private async findByToken(token: string) {
    if (!/^[\da-f]{64}$/.test(token)) throw new NotFoundException('Payment request not found');
    const tokenHash = this.crypto.tokenHash(token);
    const request = await this.prisma.paymentRequest.findUnique({ where: { tokenHash } });
    if (!request) throw new NotFoundException('Payment request not found');
    return request;
  }

  private async deliver(
    request: { id: string; customerEmail: string; externalReference: string; amountMinor: number; currency: string; expiresAt: Date },
    token: string,
  ) {
    const base = process.env.WEB_BASE_URL;
    if (!base) return { ok: false, errorCode: 'MAIL_CONFIG' };
    let url: URL;
    try {
      url = new URL(base);
    } catch {
      return { ok: false, errorCode: 'WEB_URL_CONFIG' };
    }
    if (url.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && url.hostname === 'localhost')) {
      return { ok: false, errorCode: 'WEB_URL_CONFIG' };
    }
    try {
      await this.email.sendPaymentLink({
        email: request.customerEmail,
        externalReference: request.externalReference,
        amountMinor: request.amountMinor,
        currency: request.currency,
        expiresAt: request.expiresAt,
        link: `${url.origin}/pagar/${token}`,
      });
      await this.audit(request.id, null, 'PAYMENT_LINK_EMAIL_SENT', 'SYSTEM');
      return { ok: true as const, errorCode: undefined };
    } catch (error) {
      // Log only the SMTP status, never the message body: it contains the payment link.
      const smtp = error as { code?: string; responseCode?: number; response?: string; message?: string };
      this.logger.warn(
        `Payment link email failed for ${request.externalReference}: ${smtp.code ?? 'ERROR'} ${smtp.responseCode ?? ''} ${smtp.response ?? smtp.message ?? ''}`.trim(),
      );
      await this.audit(request.id, null, 'PAYMENT_LINK_EMAIL_FAILED', 'SYSTEM');
      return { ok: false as const, errorCode: 'MAIL_DELIVERY' };
    }
  }

  private async consumeRateLimit(tokenHash: string) {
    const key = createHash('sha256').update(`payment-charge:${tokenHash}`).digest('hex');
    const rows = await this.prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "RateLimitBucket" ("key", "count", "expiresAt", "updatedAt")
      VALUES (${key}, 1, NOW() + INTERVAL '1 minute', NOW())
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimitBucket"."expiresAt" <= NOW() THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
        "expiresAt" = CASE WHEN "RateLimitBucket"."expiresAt" <= NOW() THEN NOW() + INTERVAL '1 minute' ELSE "RateLimitBucket"."expiresAt" END,
        "updatedAt" = NOW()
      RETURNING "count"
    `;
    if ((rows[0]?.count ?? 0) > 10) throw new HttpException('Too many payment attempts. Please wait and try again.', HttpStatus.TOO_MANY_REQUESTS);
  }

  private async finishAttempt(
    requestId: string,
    attemptId: string,
    result: {
      attempt: PaymentAttemptStatus;
      request: PaymentRequestStatus;
      authorizationNumber?: string;
      responseCode?: string;
      message?: string;
    },
  ) {
    await this.prisma.$transaction([
      this.prisma.paymentAttempt.update({
        where: { id: attemptId },
        data: {
          status: result.attempt,
          authorizationNumber: result.authorizationNumber,
          responseCode: result.responseCode,
          providerMessage:
            result.attempt === PAYMENT_ATTEMPT_STATUS.APPROVED
              ? 'Approved by Credix'
              : result.attempt === PAYMENT_ATTEMPT_STATUS.DECLINED
                ? 'Declined by Credix'
                : 'Provider outcome unknown',
          completedAt: new Date(),
        },
      }),
      this.prisma.paymentRequest.update({ where: { id: requestId }, data: { status: result.request } }),
      this.prisma.paymentAudit.create({
        data: {
          paymentRequestId: requestId,
          attemptId,
          event: `PAYMENT_${result.attempt}`,
          actor: 'CREDIX',
          details: { responseCode: result.responseCode ?? null },
        },
      }),
    ]);
  }

  private async expire(id: string) {
    await this.prisma.paymentRequest.updateMany({
      where: {
        id,
        status: { in: [PAYMENT_REQUEST_STATUS.PENDING, PAYMENT_REQUEST_STATUS.FAILED] },
        expiresAt: { lte: new Date() },
      },
      data: { status: PAYMENT_REQUEST_STATUS.EXPIRED },
    });
  }

  private async audit(paymentRequestId: string, attemptId: string | null, event: string, actor: string) {
    await this.prisma.paymentAudit.create({
      data: { paymentRequestId, attemptId, event, actor },
    });
  }

  private allowedInstallments(): number[] {
    return allowedInstallmentValues(process.env.PAYMENT_ALLOWED_INSTALLMENTS ?? '1');
  }

  private positiveInteger(raw: string | undefined, fallback: number, max: number): number {
    const value = Number(raw);
    return Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback;
  }

  private customerDeclineMessage(responseCode?: string): string {
    if (responseCode === '28') return 'El servicio no está disponible temporalmente. Espera un momento antes de volver a intentar.';
    return 'Credix no aprobó el pago. Verifica los datos o intenta con otro medio.';
  }

  private validateCard(dto: ChargePaymentDto) {
    const error = cardDataError(dto.cardNumber, dto.expiration);
    if (error) throw new UnprocessableEntityException(error);
  }

  private staffView(request: {
    id: string;
    externalReference: string;
    amountMinor: number;
    currency: string;
    status: string;
    emailDeliveryStatus: string;
    emailLastError: string | null;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
    cashUser?: string;
  }) {
    return {
      id: request.id,
      externalReference: request.externalReference,
      amountMinor: request.amountMinor,
      currency: request.currency,
      status: request.status,
      emailDeliveryStatus: request.emailDeliveryStatus,
      emailLastError: request.emailLastError,
      expiresAt: request.expiresAt,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
    };
  }
}

