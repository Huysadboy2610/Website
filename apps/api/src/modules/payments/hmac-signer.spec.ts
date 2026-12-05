import { signWebhookPayload, verifyWebhookSignature } from './hmac-signer';

describe('hmac-signer [Review Focus #4]', () => {
  const secret = 'super-secret-webhook-key-for-tests';
  const payload = JSON.stringify({
    eventId: 'evt-12345',
    paymentCode: 'PAY-261205-ABCD1234',
    status: 'SUCCEEDED',
    amountVnd: 200000,
  });
  const rawBody = Buffer.from(payload, 'utf8');
  const nowSec = 1_750_000_000;

  it('verifies a valid HMAC-SHA256 signature within the replay window', () => {
    const signature = signWebhookPayload(rawBody, nowSec, secret);
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);

    const ok = verifyWebhookSignature(
      rawBody,
      signature,
      String(nowSec),
      secret,
      nowSec,
    );
    expect(ok).toBe(true);

    // String input produces identical signature to Buffer input
    expect(signWebhookPayload(payload, nowSec, secret)).toBe(signature);

    // Boundary values at exact +/-300s skew are accepted
    expect(
      verifyWebhookSignature(rawBody, signature, String(nowSec), secret, nowSec + 300),
    ).toBe(true);
    expect(
      verifyWebhookSignature(rawBody, signature, String(nowSec), secret, nowSec - 300),
    ).toBe(true);
  });

  it('rejects a payload with even a single tampered byte', () => {
    const signature = signWebhookPayload(rawBody, nowSec, secret);
    const tampered = Buffer.from(rawBody);
    tampered[tampered.length - 2] = tampered[tampered.length - 2] ^ 0x01;

    expect(
      verifyWebhookSignature(tampered, signature, String(nowSec), secret, nowSec),
    ).toBe(false);
  });

  it('rejects a signature computed with the wrong secret', () => {
    const signature = signWebhookPayload(rawBody, nowSec, 'wrong-secret');

    expect(
      verifyWebhookSignature(rawBody, signature, String(nowSec), secret, nowSec),
    ).toBe(false);
  });

  it('rejects a tampered timestamp header even when within skew', () => {
    const signature = signWebhookPayload(rawBody, nowSec, secret);

    expect(
      verifyWebhookSignature(rawBody, signature, String(nowSec + 1), secret, nowSec),
    ).toBe(false);
  });

  it('rejects timestamps older than 300s or more than 300s in the future', () => {
    const oldTs = nowSec - 301;
    const oldSig = signWebhookPayload(rawBody, oldTs, secret);
    expect(
      verifyWebhookSignature(rawBody, oldSig, String(oldTs), secret, nowSec),
    ).toBe(false);

    const futureTs = nowSec + 301;
    const futureSig = signWebhookPayload(rawBody, futureTs, secret);
    expect(
      verifyWebhookSignature(rawBody, futureSig, String(futureTs), secret, nowSec),
    ).toBe(false);
  });

  it('returns false without throwing on malformed, short, or missing signatures and headers', () => {
    const malformedSignatures = [
      '',
      'sha256=',
      'sha256=deadbeef',
      'md5=0123456789abcdef',
      'not-a-valid-header',
      `sha256=${'a'.repeat(65)}`,
    ];

    for (const badSig of malformedSignatures) {
      expect(() =>
        verifyWebhookSignature(rawBody, badSig, String(nowSec), secret, nowSec),
      ).not.toThrow();
      expect(
        verifyWebhookSignature(rawBody, badSig, String(nowSec), secret, nowSec),
      ).toBe(false);
    }

    expect(
      verifyWebhookSignature(undefined, 'sha256=abc', String(nowSec), secret, nowSec),
    ).toBe(false);
    expect(
      verifyWebhookSignature(rawBody, undefined, String(nowSec), secret, nowSec),
    ).toBe(false);
    expect(
      verifyWebhookSignature(rawBody, 'sha256=abc', undefined, secret, nowSec),
    ).toBe(false);
    expect(
      verifyWebhookSignature(rawBody, 'sha256=abc', 'not-a-number', secret, nowSec),
    ).toBe(false);
    expect(
      verifyWebhookSignature(rawBody, 'sha256=abc', `${nowSec}.5`, secret, nowSec),
    ).toBe(false);
    expect(
      verifyWebhookSignature(rawBody, 'sha256=abc', String(nowSec), '', nowSec),
    ).toBe(false);
  });
});
