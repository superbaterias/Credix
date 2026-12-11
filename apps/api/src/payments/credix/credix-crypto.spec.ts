import { afterEach, describe, expect, it } from 'vitest';
import { createDecipheriv } from 'node:crypto';
import { CredixCrypto } from './credix-crypto';

describe('CredixCrypto', () => {
  const originalKey = process.env.CREDIX_AES_KEY_HEX;
  const originalHashEncoding = process.env.CREDIX_PASSWORD_HASH_ENCODING;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.CREDIX_AES_KEY_HEX;
    else process.env.CREDIX_AES_KEY_HEX = originalKey;
    if (originalHashEncoding === undefined) delete process.env.CREDIX_PASSWORD_HASH_ENCODING;
    else process.env.CREDIX_PASSWORD_HASH_ENCODING = originalHashEncoding;
  });

  it('hashes the service password using the explicitly configured encoding', () => {
    process.env.CREDIX_PASSWORD_HASH_ENCODING = 'hex';
    expect(new CredixCrypto().sha256Password('password')).toBe(
      '5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8',
    );
  });

  it('prefixes AES-256-CBC ciphertext with a random IV and base64 encodes it', () => {
    const keyHex = '0123456789abcdef'.repeat(4);
    process.env.CREDIX_AES_KEY_HEX = keyHex;
    const crypto = new CredixCrypto();
    const input = { amount: '200.00', channel: '109' };
    const first = Buffer.from(crypto.encryptJson(input), 'base64');
    const second = Buffer.from(crypto.encryptJson(input), 'base64');
    expect(first.length).toBeGreaterThan(16);
    expect((first.length - 16) % 16).toBe(0);
    expect(first.subarray(0, 16).equals(second.subarray(0, 16))).toBe(false);

    const decipher = createDecipheriv('aes-256-cbc', Buffer.from(keyHex, 'hex'), first.subarray(0, 16));
    const clear = Buffer.concat([decipher.update(first.subarray(16)), decipher.final()]).toString('utf8');
    expect(JSON.parse(clear)).toEqual(input);
  });
});
