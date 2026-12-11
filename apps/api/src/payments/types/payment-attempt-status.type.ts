import type { PAYMENT_ATTEMPT_STATUS } from '../constants/payment-attempt-status.constant';

export type PaymentAttemptStatus =
  (typeof PAYMENT_ATTEMPT_STATUS)[keyof typeof PAYMENT_ATTEMPT_STATUS];
