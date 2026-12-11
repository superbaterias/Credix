import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';

@Injectable()
export class CredixCrypto {
  sha256Password(value: string): string {
    const encoding = process.env.CREDIX_PASSWORD_HASH_ENCODING;
    if (encoding !== 'hex' && encoding !== 'base64') {
      throw new ServiceUnavailableException('Credix password hash encoding must be confirmed and configured');
    }
    return createHash('sha256').update(value, 'utf8').digest(encoding);
  }

  encryptJson(value: Record<string, string>): string {
    const keyHex = process.env.CREDIX_AES_KEY_HEX ?? '';
    if (!/^[\da-fA-F]{64}$/.test(keyHex)) {
      throw new ServiceUnavailableException('Credix encryption is not configured');
    }
    const key = Buffer.from(keyHex, 'hex');
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-cbc', key, iv);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([iv, encrypted]).toString('base64');
  }

  tokenHash(token: string): string {
    if (!/^[\da-f]{64}$/.test(token)) throw new BadRequestException('Invalid payment link');
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }
}
