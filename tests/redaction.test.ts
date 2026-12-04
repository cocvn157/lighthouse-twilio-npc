import { describe, expect, it } from 'vitest';
import {
  applyDtmf,
  applySetup,
  applyVoicePrompt,
  createInitialLighthouseState,
} from '../src/shared/lighthouseEngine.js';
import {
  buildRedactedHandoff,
  maskOperatorBadge,
  maskPhoneNumber,
  maskVesselManifest,
  redactText,
} from '../src/shared/redaction.js';
import { sha256Hex, sha256Hex16 } from '../src/shared/sha256.js';

describe('SHA-256 & PII Redaction', () => {
  it('computes RFC/NIST standard SHA-256 digest for known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex16('abc')).toMatch(/^[0-9a-f]{16}$/);
    expect(sha256Hex16('abc')).toBe('ba7816bf8f01cfea');
  });

  it('masks E.164 and US formatted phone numbers in free text', () => {
    const res = redactText('Call shore operator at +1-207-555-0194 or (207) 555-0188 immediately.');
    expect(res.redacted).not.toContain('207-555-0194');
    expect(res.redacted).not.toContain('555-0188');
    expect(res.counts.phones).toBe(2);
    expect(res.redacted).toContain('[REDACTED_PHONE]');
  });

  it('masks Coast Guard operator badges', () => {
    const res = redactText('Verified by CG-OP-4821 and relief officer BADGE-9042 (OP#7731).');
    expect(res.counts.badges).toBe(3);
    expect(res.redacted).not.toContain('CG-OP-4821');
    expect(res.redacted).not.toContain('BADGE-9042');
    expect(res.redacted).not.toContain('OP#7731');
  });

  it('masks vessel manifest and passenger registry IDs', () => {
    const res = redactText('SS Halcyon carrying MAN-1912-8841 and PAX-142-9910 under MANIFEST#44210.');
    expect(res.counts.manifests).toBe(3);
    expect(res.redacted).not.toContain('MAN-1912-8841');
    expect(res.redacted).not.toContain('PAX-142-9910');
    expect(res.redacted).not.toContain('MANIFEST#44210');
  });

  it('masks email addresses alongside phone and badge tokens', () => {
    const res = redactText('Dispatch copy to clerk@coastguard.example from +1-207-555-0194 badge CG-OP-4821.');
    expect(res.counts.emails).toBe(1);
    expect(res.counts.phones).toBe(1);
    expect(res.counts.badges).toBe(1);
    expect(res.redacted).toContain('[REDACTED_EMAIL]');
    expect(res.redacted).toContain('[REDACTED_PHONE]');
    expect(res.redacted).toContain('[REDACTED_BADGE]');
  });

  it('maskPhoneNumber preserves only last 2 digits with redacted tag', () => {
    const masked = maskPhoneNumber('+1-207-555-0194');
    expect(masked.masked).toBe('[REDACTED_PHONE:****94]');
    expect(masked.count).toBe(1);
    expect(maskPhoneNumber('').count).toBe(0);
  });

  it('maskOperatorBadge and maskVesselManifest fall back cleanly for non-standard IDs', () => {
    expect(maskOperatorBadge('CUSTOM-ID-99').masked).toBe('[REDACTED_BADGE]');
    expect(maskVesselManifest('SHIP-REG-11').masked).toBe('[REDACTED_MANIFEST]');
    expect(maskOperatorBadge('').count).toBe(0);
    expect(maskVesselManifest('').count).toBe(0);
  });

  it('builds a deterministic PII-redacted handoff with 16-hex redactionHash and zero raw PII leakage', () => {
    let state = createInitialLighthouseState({
      callSid: 'CA_TEST_REDACT_01',
      sessionId: 'VX_TEST_01',
      callerPhoneRaw: '+1-207-555-0194',
      operatorBadgeRaw: 'CG-OP-4821',
      vesselManifestRaw: 'MAN-1912-8841',
      nowIso: '2026-12-04T00:00:00.000Z',
    });
    state = applySetup(state, '2026-12-04T00:00:01.000Z').state;
    state = applyVoicePrompt(
      state,
      'Operator CG-OP-4821 calling from +1-207-555-0194 about manifest MAN-1912-8841 — check the barometer!',
      '2026-12-04T00:00:02.000Z'
    ).state;
    state = applyDtmf(state, '1', '2026-12-04T00:00:03.000Z').state;
    state = applyDtmf(state, '2', '2026-12-04T00:00:04.000Z').state;
    state = applyDtmf(state, '3', '2026-12-04T00:00:05.000Z').state;

    const handoffA = buildRedactedHandoff(state, 'SAFE_PASSAGE_SMUGGLERS_EXPOSED', '2026-12-04T00:00:10.000Z');
    const handoffB = buildRedactedHandoff(state, 'SAFE_PASSAGE_SMUGGLERS_EXPOSED', '2026-12-04T00:00:10.000Z');
    const handoffC = buildRedactedHandoff(state, 'SAFE_PASSAGE_UNSOLVED', '2026-12-04T00:00:10.000Z');

    expect(handoffA.redactionHash).toMatch(/^[0-9a-f]{16}$/);
    expect(handoffA.redactionHash).toBe(handoffB.redactionHash);
    expect(handoffA.redactionHash).not.toBe(handoffC.redactionHash);

    const serialized = JSON.stringify(handoffA);
    expect(serialized).not.toContain('207-555-0194');
    expect(serialized).not.toContain('CG-OP-4821');
    expect(serialized).not.toContain('MAN-1912-8841');
    expect(handoffA.piiMaskCounts.phones).toBeGreaterThanOrEqual(2);
    expect(handoffA.piiMaskCounts.badges).toBeGreaterThanOrEqual(2);
    expect(handoffA.piiMaskCounts.manifests).toBeGreaterThanOrEqual(2);
    expect(handoffA.investigation.smugglerVessel).toBe('Schooner Black Gull');
    expect(handoffA.soulsSaved).toBe(142);
  });

  it('summarizes REEF_GROUNDING ending accurately with casualty count', () => {
    const state = createInitialLighthouseState({ callSid: 'CA_GROUND_01' });
    const handoff = buildRedactedHandoff(state, 'REEF_GROUNDING', '2026-12-04T00:00:10.000Z');
    expect(handoff.ending).toBe('REEF_GROUNDING');
    expect(handoff.soulsSaved).toBeLessThan(handoff.soulsAboard);
    expect(handoff.endingSummary).toContain('Devil\'s Reef');
  });

  it('summarizes SAFE_PASSAGE_UNSOLVED ending accurately with all 142 souls saved', () => {
    const state = createInitialLighthouseState({ callSid: 'CA_UNSOLVED_01' });
    const handoff = buildRedactedHandoff(state, 'SAFE_PASSAGE_UNSOLVED', '2026-12-04T00:00:10.000Z');
    expect(handoff.ending).toBe('SAFE_PASSAGE_UNSOLVED');
    expect(handoff.soulsSaved).toBe(142);
    expect(handoff.investigation.smugglerVessel).toBeNull();
  });
});
