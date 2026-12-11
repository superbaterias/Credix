import type { PAYMENT_STATUS } from '../constants/payment-status.constants';

export type PaymentStatus = (typeof PAYMENT_STATUS)[keyof typeof PAYMENT_STATUS];
