import type { PAYMENT_REQUEST_STATUS } from '../constants/payment-request-status.constant';

export type PaymentRequestStatus =
  (typeof PAYMENT_REQUEST_STATUS)[keyof typeof PAYMENT_REQUEST_STATUS];
