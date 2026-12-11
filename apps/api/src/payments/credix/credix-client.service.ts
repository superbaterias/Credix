import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CredixCrypto } from './credix-crypto';
import type { CredixAuthorizationResult } from '../types/credix-authorization-result.type';
import type { CredixCardData } from '../types/credix-card-data.type';
import type { CredixReversalData } from '../types/credix-reversal-data.type';

const APPROVED_RESPONSE_CODES = new Set(['00', '11', '85']);
const MANUAL_REVIEW_RESPONSE_CODES = new Set(['01', '02', '76', '91', '94', '95', '96']);

export function isCredixApproved(type: unknown, responseCode: unknown): boolean {
  return type === 'success' && typeof responseCode === 'string' && APPROVED_RESPONSE_CODES.has(responseCode);
}

export function requiresCredixReview(responseCode: unknown): boolean {
  return typeof responseCode === 'string' && MANUAL_REVIEW_RESPONSE_CODES.has(responseCode);
}

export function formatMinorAmount(amountMinor: number): string {
  return `${Math.floor(amountMinor / 100)}.${String(amountMinor % 100).padStart(2, '0')}`;
}

@Injectable()
export class CredixClient {
  constructor(private readonly crypto: CredixCrypto) {}

  ensureAuthorizationConfigured(): void {
    const authorizationUrl = this.resolveAuthorizationUrl();
    const required = [
      authorizationUrl,
      process.env.CREDIX_SERVICE_USER,
      process.env.CREDIX_SERVICE_PASSWORD,
      process.env.CREDIX_PASSWORD_HASH_ENCODING,
      process.env.CREDIX_AES_KEY_HEX,
      process.env.CREDIX_CONSUMPTION_MOVEMENT_TYPE,
    ];
    if (required.some((value) => !value?.trim())) {
      throw new ServiceUnavailableException(
        'Credix authorization contract is not fully configured',
      );
    }
    if (!['hex', 'base64'].includes(process.env.CREDIX_PASSWORD_HASH_ENCODING!)) {
      throw new ServiceUnavailableException('Credix password hash encoding is not configured correctly');
    }
    this.validateUrl(authorizationUrl!);
    if (!/^[\da-fA-F]{64}$/.test(process.env.CREDIX_AES_KEY_HEX!)) {
      throw new ServiceUnavailableException('Credix encryption is not configured');
    }
  }

  ensureReversalConfigured(): void {
    const required = [
      process.env.CREDIX_NO_CARD_REVERSAL_URL,
      process.env.CREDIX_SERVICE_USER,
      process.env.CREDIX_SERVICE_PASSWORD,
      process.env.CREDIX_AES_KEY_HEX,
      process.env.CREDIX_PASSWORD_HASH_ENCODING,
    ];
    if (required.some((value) => !value?.trim())) {
      throw new ServiceUnavailableException('Credix reversal contract is not configured');
    }
    if (!['hex', 'base64'].includes(process.env.CREDIX_PASSWORD_HASH_ENCODING!)) {
      throw new ServiceUnavailableException('Credix password hash encoding is not configured correctly');
    }
    this.validateUrl(process.env.CREDIX_NO_CARD_REVERSAL_URL!);
  }

  async authorize(input: CredixCardData): Promise<CredixAuthorizationResult> {
    this.ensureAuthorizationConfigured();
    const payload: Record<string, string> = {
      user: process.env.CREDIX_SERVICE_USER!,
      pass: this.crypto.sha256Password(process.env.CREDIX_SERVICE_PASSWORD!),
      cardNum: input.cardNumber,
      expDate: input.expiration,
      cvv: input.cvv,
      amount: formatMinorAmount(input.amountMinor),
      quota: String(input.quota),
      currencyType: input.currency,
      movementType: process.env.CREDIX_CONSUMPTION_MOVEMENT_TYPE!,
      cashUser: input.cashUser,
      channel: process.env.CREDIX_CHANNEL ?? '109',
      pin: '',
      track: '',
      terminalId: process.env.CREDIX_TERMINAL_ID ?? '',
    };
    const raw = await this.postEncrypted(
      this.resolveAuthorizationUrl()!,
      payload,
    );
    const type = raw.type === 'success' || raw.type === 'error' ? raw.type : 'unknown';
    const responseCode = this.safeString(raw.responseCode, 8);
    const authorizationNumber = this.safeString(raw.authorizationNumber, 64);
    const message = this.safeString(raw.message, 500);
    if (isCredixApproved(type, responseCode)) {
      return { type, responseCode, authorizationNumber, message };
    }
    if (type === 'error') {
      return {
        type: requiresCredixReview(responseCode) ? 'review' : 'error',
        responseCode,
        authorizationNumber,
        message,
      };
    }
    return { type: 'unknown', responseCode, authorizationNumber, message };
  }

  async reverse(input: CredixReversalData): Promise<CredixAuthorizationResult> {
    this.ensureReversalConfigured();
    const payload: Record<string, string> = {
      user: process.env.CREDIX_SERVICE_USER!,
      pass: this.crypto.sha256Password(process.env.CREDIX_SERVICE_PASSWORD!),
      cardNum: input.cardLastFour,
      authorizationCode: input.authorizationNumber,
      amount: formatMinorAmount(input.amountMinor),
      currencyType: input.currency,
      movementType: '16',
      channel: process.env.CREDIX_CHANNEL ?? '109',
      terminalId: process.env.CREDIX_TERMINAL_ID ?? '',
    };
    const raw = await this.postEncrypted(process.env.CREDIX_NO_CARD_REVERSAL_URL!, payload);
    const type = raw.type === 'success' || raw.type === 'error' ? raw.type : 'unknown';
    return {
      type,
      responseCode: this.safeString(raw.responseCode, 8),
      authorizationNumber: this.safeString(raw.authorizationNumber, 64),
      message: this.safeString(raw.message, 500),
    };
  }

  private async postEncrypted(
    endpoint: string,
    payload: Record<string, string>,
  ): Promise<Record<string, unknown>> {
    this.validateUrl(endpoint);
    const timeoutMs = Math.min(
      Math.max(Number(process.env.PAYMENT_PROVIDER_TIMEOUT_MS ?? 20_000), 1_000),
      60_000,
    );
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'text/json', accept: 'application/json' },
        body: JSON.stringify({
          user: process.env.CREDIX_SERVICE_USER!,
          data: this.crypto.encryptJson(payload),
        }),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
    } catch {
      // The provider may have processed a request even when its response was lost.
      throw new ProviderOutcomeUnknownError();
    }
    if (!response.ok) throw new ProviderOutcomeUnknownError();
    try {
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('Invalid provider response');
      }
      return body as Record<string, unknown>;
    } catch {
      throw new ProviderOutcomeUnknownError();
    }
  }

  private safeString(value: unknown, maxLength: number): string | undefined {
    if (typeof value !== 'string') return undefined;
    const cleaned = value
      .replace(/[\u0000-\u001f<>]/g, '')
      .replace(/(?:\d[ -]?){13,19}/g, '[redacted]');
    return cleaned.slice(0, maxLength) || undefined;
  }

  private validateUrl(value: string): void {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new ServiceUnavailableException('Credix endpoint is not configured correctly');
    }
    if (
      url.protocol !== 'https:' &&
      !(process.env.NODE_ENV !== 'production' && url.hostname === 'localhost')
    ) {
      throw new ServiceUnavailableException('Credix endpoint must use HTTPS');
    }
  }

  private resolveAuthorizationUrl(): string | undefined {
    const directUrl = process.env.CREDIX_AUTHORIZATION_URL?.trim();
    if (directUrl) return directUrl;

    const baseUrl = process.env.CREDIX_API_BASE_URL?.trim();
    const authorizationPath = process.env.CREDIX_AUTHORIZATION_PATH?.trim();
    if (!baseUrl || !authorizationPath || !authorizationPath.startsWith('/') || authorizationPath.startsWith('//')) {
      return undefined;
    }

    try {
      return new URL(authorizationPath, baseUrl).toString();
    } catch {
      return undefined;
    }
  }
}

export class ProviderOutcomeUnknownError extends Error {
  constructor() {
    super('Provider outcome is unknown');
    this.name = 'ProviderOutcomeUnknownError';
  }
}
