import crypto from 'node:crypto';

/**
 * Computes the official Twilio webhook X-Twilio-Signature HMAC-SHA1 header value.
 * Algorithm: URL concatenated with sorted POST parameter key+value pairs, HMAC-SHA1 with AuthToken, Base64 encoded.
 */
export function computeTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string> = {}
): string {
  const sortedKeys = Object.keys(params).sort();
  let data = url;
  for (const key of sortedKeys) {
    data += key + params[key];
  }
  return crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

export function verifyTwilioSignature(
  authToken: string,
  expectedSignature: string | undefined,
  url: string,
  params: Record<string, string> = {}
): boolean {
  if (!authToken || !expectedSignature) {
    return false;
  }
  const computed = computeTwilioSignature(authToken, url, params);
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(expectedSignature.trim(), 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}
