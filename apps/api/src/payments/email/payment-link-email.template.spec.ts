import { describe, expect, it } from 'vitest';
import { buildPaymentLinkEmail } from './payment-link-email.template';

const base = {
  externalReference: 'FAC-1001',
  amountMinor: 1_250_000,
  currency: '188',
  expiresAt: new Date('2026-10-20T18:00:00Z'),
  link: 'https://pagos.example.com/pagar/abc',
};

describe('buildPaymentLinkEmail', () => {
  it('includes amount, reference and link in every part', () => {
    const email = buildPaymentLinkEmail(base);
    expect(email.subject).toContain('12');
    for (const part of [email.text, email.html]) {
      expect(part).toContain('FAC-1001');
      expect(part).toContain('https://pagos.example.com/pagar/abc');
      expect(part).toMatch(/12\s?500,00/);
    }
  });

  it('formats dollars when the currency is 840', () => {
    const email = buildPaymentLinkEmail({ ...base, currency: '840', amountMinor: 4_999 });
    expect(email.text).toMatch(/49,99/);
    expect(email.text).toMatch(/USD|US\$|\$/);
  });

  it('escapes HTML in the reference and link', () => {
    const email = buildPaymentLinkEmail({
      ...base,
      externalReference: '<script>x</script>',
      link: 'https://pagos.example.com/pagar/a"b',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).not.toContain('a"b');
  });

  it('falls back to a wordmark when no logo URL is given', () => {
    expect(buildPaymentLinkEmail(base).html).toContain('SUPER BATERÍAS');
    expect(buildPaymentLinkEmail({ ...base, logoUrl: 'https://x.test/logo.png' }).html).toContain('src="https://x.test/logo.png"');
  });
});
