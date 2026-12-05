import { createHmac, timingSafeEqual } from 'node:crypto';

const SIGNATURE_PREFIX = 'sha256=';
const STRICT_UINT_REGEX = /^\d+$/;

export function signWebhookPayload(
  rawBody: Buffer | string,
  timestampSec: number,
  secret: string,
): string {
  const rawBodyStr = Buffer.isBuffer(rawBody)
    ? rawBody.toString('utf8')
    : rawBody;
  const digest = createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBodyStr}`, 'utf8')
    .digest('hex');
  return `${SIGNATURE_PREFIX}${digest}`;
}

export function verifyWebhookSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  timestampHeader: string | undefined,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  maxSkewSec = 300,
): boolean {
  if (
    !rawBody ||
    !Buffer.isBuffer(rawBody) ||
    !signatureHeader ||
    !timestampHeader ||
    !secret
  ) {
    return false;
  }

  const trimmedTs = timestampHeader.trim();
  if (!STRICT_UINT_REGEX.test(trimmedTs)) {
    return false;
  }

  const parsedTs = Number.parseInt(trimmedTs, 10);
  if (!Number.isSafeInteger(parsedTs)) {
    return false;
  }

  if (Math.abs(nowSec - parsedTs) > maxSkewSec) {
    return false;
  }

  const trimmedSig = signatureHeader.trim();
  if (!trimmedSig.startsWith(SIGNATURE_PREFIX)) {
    return false;
  }

  const expected = signWebhookPayload(rawBody, parsedTs, secret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(trimmedSig, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}
