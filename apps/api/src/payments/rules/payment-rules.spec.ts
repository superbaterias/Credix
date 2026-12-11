import { describe, expect, it } from 'vitest';
import { allowedInstallmentValues, cardDataError } from './payment-rules';
import { formatMinorAmount, isCredixApproved, requiresCredixReview } from '../credix/credix-client.service';

describe('payment rules', () => {
  it('accepts only configured, unique installment values', () => {
    expect(allowedInstallmentValues('1, 3,3,0,1000,12')).toEqual([1, 3, 12]);
    expect(allowedInstallmentValues('x,-1')).toEqual([1]);
  });

  it('formats integer minor units without floating point rounding', () => {
    expect(formatMinorAmount(20000)).toBe('200.00');
    expect(formatMinorAmount(12345)).toBe('123.45');
    expect(formatMinorAmount(9)).toBe('0.09');
  });

  it('approves only documented success response codes', () => {
    expect(isCredixApproved('success', '00')).toBe(true);
    expect(isCredixApproved('success', '11')).toBe(true);
    expect(isCredixApproved('success', '85')).toBe(true);
    expect(isCredixApproved('success', '01')).toBe(false);
    expect(isCredixApproved('error', '00')).toBe(false);
    expect(isCredixApproved('success', undefined)).toBe(false);
  });

  it('holds response codes requiring manual authorization or reconciliation for review', () => {
    for (const code of ['01', '02', '76', '91', '94', '95', '96']) {
      expect(requiresCredixReview(code)).toBe(true);
    }
    expect(requiresCredixReview('05')).toBe(false);
    expect(requiresCredixReview('28')).toBe(false);
  });

  it('checks card checksum and expiration', () => {
    const now = new Date('2026-10-19T12:00:00Z');
    expect(cardDataError('4111111111111111', '10/2026', now)).toBeUndefined();
    expect(cardDataError('4111111111111112', '10/2026', now)).toBe('Check the card number');
    expect(cardDataError('4111111111111111', '09/2026', now)).toBe('The card has expired');
    expect(cardDataError('4111111111111111', '13/2030', now)).toBe('Check the expiration date');
  });
});
