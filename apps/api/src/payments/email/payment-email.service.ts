import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { buildPaymentLinkEmail } from './payment-link-email.template';
import { SUPER_BATERIAS_LOGO_PNG_BASE64 } from './super-baterias-logo';

const LOGO_CID = 'super-baterias-logo@credix';

export interface PaymentLinkEmail {
  email: string;
  externalReference: string;
  amountMinor: number;
  currency: string;
  expiresAt: Date;
  link: string;
}

@Injectable()
export class PaymentEmailService {
  async sendPaymentLink(payment: PaymentLinkEmail) {
    const host = process.env.SMTP_HOST;
    const from = process.env.MAIL_FROM;
    if (!host || !from) throw new ServiceUnavailableException('Email delivery is not configured');
    const port = Number(process.env.SMTP_PORT ?? 587);
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE === 'true',
      auth:
        process.env.SMTP_USER && process.env.SMTP_PASSWORD
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
          : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    const { subject, text, html } = buildPaymentLinkEmail({
      externalReference: payment.externalReference,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      expiresAt: payment.expiresAt,
      link: payment.link,
      // Inline attachment: works in every client and in local development, unlike a hosted URL.
      logoUrl: `cid:${LOGO_CID}`,
    });
    try {
      await transporter.sendMail({
        from,
        to: payment.email,
        subject,
        text,
        html,
        attachments: [
          {
            filename: 'super-baterias-logo.png',
            content: Buffer.from(SUPER_BATERIAS_LOGO_PNG_BASE64, 'base64'),
            contentType: 'image/png',
            cid: LOGO_CID,
            contentDisposition: 'inline',
          },
        ],
      });
    } finally {
      transporter.close();
    }
  }
}
