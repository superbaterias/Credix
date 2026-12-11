import type { PaymentStatus } from './payment-status.type';

export interface PaymentInfo {
  status: PaymentStatus;
  externalReference: string;
  amountMinor: number;
  currency: '188' | '840';
  expiresAt: string;
  allowedInstallments: number[];
}
