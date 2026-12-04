import { describe, expect, it } from 'vitest';
import { computeTwilioSignature, verifyTwilioSignature } from '../src/server/twilioSignature.js';
import { buildConversationRelayTwiML, deriveRelayUrls, escapeXmlAttr } from '../src/shared/twiml.js';

describe('TwiML Builder & Twilio Signature Verification', () => {
  it('escapes XML special characters cleanly', () => {
    expect(escapeXmlAttr('A&B "quoted" \'single\' <tag>')).toBe(
      'A&amp;B &quot;quoted&quot; &apos;single&apos; &lt;tag&gt;'
    );
  });

  it('derives wss and https URLs from https public base URL', () => {
    const urls = deriveRelayUrls('https://cape-marrow.example.com/');
    expect(urls.wsUrl).toBe('wss://cape-marrow.example.com/ws/conversation-relay');
    expect(urls.handoffActionUrl).toBe('https://cape-marrow.example.com/handoff');
  });

  it('derives ws and http URLs from http local base URL', () => {
    const urls = deriveRelayUrls('http://127.0.0.1:8787');
    expect(urls.wsUrl).toBe('ws://127.0.0.1:8787/ws/conversation-relay');
    expect(urls.handoffActionUrl).toBe('http://127.0.0.1:8787/handoff');
  });

  it('builds valid ConversationRelay TwiML with dtmfDetection, interruptible, en-US voice, and parameters', () => {
    const xml = buildConversationRelayTwiML({
      wsUrl: 'wss://cape-marrow.example.com/ws/conversation-relay',
      handoffActionUrl: 'https://cape-marrow.example.com/handoff',
      customParameters: {
        station: 'CAPE_MARROW_1912',
        operatorBadge: 'CG-OP-4821',
      },
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<Connect action="https://cape-marrow.example.com/handoff" method="POST">');
    expect(xml).toContain('url="wss://cape-marrow.example.com/ws/conversation-relay"');
    expect(xml).toContain('language="en-US"');
    expect(xml).toContain('dtmfDetection="true"');
    expect(xml).toContain('interruptible="true"');
    expect(xml).toContain('<Parameter name="station" value="CAPE_MARROW_1912" />');
    expect(xml).toContain('<Parameter name="operatorBadge" value="CG-OP-4821" />');
  });

  it('computes Twilio HMAC-SHA1 signature matching reference algorithm with sorted POST params', () => {
    // Official Twilio security docs reference vector (CallSid + Caller + Digits + From + To)
    const authToken = '12345';
    const url = 'https://mycompany.com/myapp.php?foo=1&bar=2';
    const paramsA = {
      To: '+18005551212',
      From: '+14158675309',
      Digits: '1234',
      Caller: '+14158675309',
      CallSid: 'CA1234567890ABCDE',
    };
    const paramsB = {
      CallSid: 'CA1234567890ABCDE',
      Caller: '+14158675309',
      Digits: '1234',
      From: '+14158675309',
      To: '+18005551212',
    };
    const sigA = computeTwilioSignature(authToken, url, paramsA);
    const sigB = computeTwilioSignature(authToken, url, paramsB);
    expect(sigA).toBe('RSOYDt4T1cUTdK1PDd93/VVr8B8=');
    expect(sigA).toBe(sigB);
    expect(verifyTwilioSignature(authToken, sigA, url, paramsB)).toBe(true);
  });

  it('produces distinct signatures for different URLs or query strings', () => {
    const authToken = 'cape-marrow-token';
    const sig1 = computeTwilioSignature(authToken, 'https://cape.example/twiml?a=1', { CallSid: 'CA1' });
    const sig2 = computeTwilioSignature(authToken, 'https://cape.example/twiml?a=2', { CallSid: 'CA1' });
    expect(sig1).not.toBe(sig2);
  });

  it('rejects tampered POST parameters', () => {
    const authToken = 'test-auth-token-1912';
    const url = 'https://cape-marrow.example.com/twiml';
    const sig = computeTwilioSignature(authToken, url, { CallSid: 'CA111', From: '+12075550194' });
    expect(
      verifyTwilioSignature(authToken, sig, url, { CallSid: 'CA999', From: '+12075550194' })
    ).toBe(false);
  });

  it('rejects missing signature, empty auth token, or wrong signature length', () => {
    const url = 'https://cape-marrow.example.com/twiml';
    expect(verifyTwilioSignature('secret', undefined, url, {})).toBe(false);
    expect(verifyTwilioSignature('', 'abc', url, {})).toBe(false);
    expect(verifyTwilioSignature('secret', 'short', url, {})).toBe(false);
  });
});
