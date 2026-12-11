import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PAYMENT_ATTEMPT_STATUS } from '../constants/payment-attempt-status.constant';
import { PAYMENT_REQUEST_STATUS } from '../constants/payment-request-status.constant';
import { CredixClient } from '../credix/credix-client.service';
import { CredixCrypto } from '../credix/credix-crypto';
import { PaymentEmailService } from '../email/payment-email.service';
import { PaymentRequestsService } from './payment-requests.service';

describe('PaymentRequestsService charge state transitions', () => {
  const request = {
    id: '81d0f090-cc84-4951-a2c0-08481f8b6142',
    externalReference: 'POS-12345',
    idempotencyKey: 'request-12345',
    tokenHash: 'a'.repeat(64),
    amountMinor: 20000,
    currency: '188',
    customerEmail: 'customer@example.com',
    cashUser: 'Staff Member',
    status: PAYMENT_REQUEST_STATUS.PENDING,
    emailDeliveryStatus: 'SENT',
    emailLastError: null,
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let service: PaymentRequestsService;
  let prisma: Record<string, any>;
  let tx: Record<string, any>;
  let credix: Record<string, any>;

  beforeEach(() => {
    tx = {
      paymentRequest: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), update: vi.fn() },
      paymentAttempt: {
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockResolvedValue({ id: 'attempt-1' }),
      },
      paymentAudit: { create: vi.fn() },
    };
    prisma = {
      paymentRequest: {
        findUnique: vi.fn().mockResolvedValue({ ...request }),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      paymentAttempt: { update: vi.fn() },
      paymentAudit: { create: vi.fn() },
      $queryRaw: vi.fn().mockResolvedValue([{ count: 1 }]),
      $transaction: vi.fn(async (operation: unknown) => {
        if (typeof operation === 'function') return operation(tx);
        return Promise.all(operation as Promise<unknown>[]);
      }),
    };
    credix = {
      ensureAuthorizationConfigured: vi.fn(),
      authorize: vi.fn(),
    };
    process.env.PAYMENT_ALLOWED_INSTALLMENTS = '1';
    service = new PaymentRequestsService(
      prisma as any,
      { tokenHash: vi.fn().mockReturnValue('a'.repeat(64)) } as unknown as CredixCrypto,
      credix as unknown as CredixClient,
      {} as PaymentEmailService,
    );
  });

  it('marks the request paid only for an approved Credix response', async () => {
    credix.authorize.mockResolvedValue({ type: 'success', responseCode: '00', authorizationNumber: '123456' });
    const result = await service.charge('b'.repeat(64), {
      cardNumber: '4111111111111111', expiration: '10/2030', cvv: '123', quota: 1,
    });
    expect(result.status).toBe('PAID');
    expect(prisma.paymentRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: PAYMENT_REQUEST_STATUS.PAID },
    }));
    const persistedAttempt = tx.paymentAttempt.create.mock.calls[0][0].data;
    expect(persistedAttempt).toMatchObject({ lastFour: '1111', quota: 1 });
    expect(JSON.stringify(persistedAttempt)).not.toContain('4111111111111111');
    expect(JSON.stringify(persistedAttempt)).not.toContain('123');
  });

  it('leaves a confirmed decline retryable and does not classify it as paid', async () => {
    credix.authorize.mockResolvedValue({ type: 'error', responseCode: '05' });
    const result = await service.charge('b'.repeat(64), {
      cardNumber: '4111111111111111', expiration: '10/2030', cvv: '123', quota: 1,
    });
    expect(result.status).toBe('FAILED');
    expect(prisma.paymentRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: PAYMENT_REQUEST_STATUS.FAILED },
    }));
    expect(prisma.paymentAttempt.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: PAYMENT_ATTEMPT_STATUS.DECLINED }),
    }));
  });

  it('moves an unconfirmed provider result to review and blocks retries', async () => {
    credix.authorize.mockResolvedValue({ type: 'success', responseCode: '98' });
    const result = await service.charge('b'.repeat(64), {
      cardNumber: '4111111111111111', expiration: '10/2030', cvv: '123', quota: 1,
    });
    expect(result.status).toBe('REVIEW');
    expect(prisma.paymentRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: PAYMENT_REQUEST_STATUS.REVIEW },
    }));
  });
});
