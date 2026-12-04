import { sha256Hex16 } from './sha256.js';
import type {
  ClueId,
  LighthouseEnding,
  LighthouseState,
  RedactedHandoffPayload,
} from './types.js';

export interface RedactionResult {
  redacted: string;
  counts: {
    phones: number;
    badges: number;
    manifests: number;
    emails: number;
  };
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const BADGE_RE = /\b(?:CG-OP-\d{3,6}|BADGE[-#]\d{3,6}|OP#\d{3,6})\b/gi;
const MANIFEST_RE = /\b(?:MAN-\d{4}-\d{3,6}|PAX-\d{2,4}-\d{3,6}|MANIFEST#\d{3,6})\b/gi;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

export function redactText(input: string): RedactionResult {
  const counts = {
    phones: 0,
    badges: 0,
    manifests: 0,
    emails: 0,
  };

  let output = input;

  output = output.replace(EMAIL_RE, () => {
    counts.emails += 1;
    return '[REDACTED_EMAIL]';
  });

  output = output.replace(BADGE_RE, () => {
    counts.badges += 1;
    return '[REDACTED_BADGE]';
  });

  output = output.replace(MANIFEST_RE, () => {
    counts.manifests += 1;
    return '[REDACTED_MANIFEST]';
  });

  output = output.replace(PHONE_RE, () => {
    counts.phones += 1;
    return '[REDACTED_PHONE]';
  });

  return { redacted: output, counts };
}

export function maskPhoneNumber(rawPhone: string): { masked: string; count: number } {
  const trimmed = rawPhone.trim();
  if (!trimmed) {
    return { masked: '[REDACTED_PHONE]', count: 0 };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 7) {
    return {
      masked: `[REDACTED_PHONE:****${digits.slice(-2)}]`,
      count: 1,
    };
  }
  return { masked: '[REDACTED_PHONE]', count: 1 };
}

export function maskOperatorBadge(rawBadge: string): { masked: string; count: number } {
  if (!rawBadge.trim()) {
    return { masked: '[REDACTED_BADGE]', count: 0 };
  }
  const res = redactText(rawBadge);
  if (res.counts.badges > 0) {
    return { masked: res.redacted, count: res.counts.badges };
  }
  return { masked: '[REDACTED_BADGE]', count: 1 };
}

export function maskVesselManifest(rawManifest: string): { masked: string; count: number } {
  if (!rawManifest.trim()) {
    return { masked: '[REDACTED_MANIFEST]', count: 0 };
  }
  const res = redactText(rawManifest);
  if (res.counts.manifests > 0) {
    return { masked: res.redacted, count: res.counts.manifests };
  }
  return { masked: '[REDACTED_MANIFEST]', count: 1 };
}

function summarizeEnding(ending: LighthouseEnding, state: LighthouseState): { summary: string; soulsSaved: number } {
  switch (ending) {
    case 'SAFE_PASSAGE_SMUGGLERS_EXPOSED':
      return {
        summary: `SS Halcyon cleared Devil's Reef at ${state.vessel.distanceToReefNm.toFixed(2)} nm to port with all ${state.vessel.soulsAboard} souls safe. Forged Admiralty Order #418-B proven false; revenue cutter alerted to intercept schooner Black Gull in Marrow Cove.`,
        soulsSaved: state.vessel.soulsAboard,
      };
    case 'SAFE_PASSAGE_UNSOLVED':
      return {
        summary: `SS Halcyon cleared Devil's Reef at ${state.vessel.distanceToReefNm.toFixed(2)} nm with all ${state.vessel.soulsAboard} souls safe, but fewer than three logbook contradictions were verified before closing the relay.`,
        soulsSaved: state.vessel.soulsAboard,
      };
    case 'REEF_GROUNDING':
      return {
        summary: `SS Halcyon struck the outer shoal of Devil's Reef without sufficient beacon luminance and foghorn warning. Lifeboat stations at Cape Marrow and Portland Harbor dispatched immediately.`,
        soulsSaved: Math.max(0, state.vessel.soulsAboard - 24),
      };
  }
}

export function buildRedactedHandoff(
  state: LighthouseState,
  ending: LighthouseEnding,
  recordedAtIso = new Date().toISOString()
): RedactedHandoffPayload {
  const verifiedClueIds = (Object.keys(state.clues) as ClueId[]).filter(
    (id) => state.clues[id].verified
  );

  const phoneMask = maskPhoneNumber(state.callerPhoneRaw);
  const badgeMask = maskOperatorBadge(state.operatorBadgeRaw);
  const manifestMask = maskVesselManifest(state.vesselManifestRaw);

  const piiMaskCounts = {
    phones: phoneMask.count,
    badges: badgeMask.count,
    manifests: manifestMask.count,
    emails: 0,
  };

  const redactedTranscriptExcerpt = state.transcript.slice(-8).map((entry) => {
    const res = redactText(entry.text);
    piiMaskCounts.phones += res.counts.phones;
    piiMaskCounts.badges += res.counts.badges;
    piiMaskCounts.manifests += res.counts.manifests;
    piiMaskCounts.emails += res.counts.emails;
    const prefix = entry.speaker === 'operator' ? 'SHORE' : entry.speaker === 'keeper' ? 'WARD' : 'RELAY';
    return `[T${entry.turn} ${prefix}] ${res.redacted}`;
  });

  const { summary, soulsSaved } = summarizeEnding(ending, state);

  const basePayload = {
    schemaVersion: '1.0' as const,
    station: 'CAPE_MARROW_1912' as const,
    callSid: state.callSid,
    sessionId: state.sessionId,
    recordedAtIso,
    ending,
    endingSummary: summary,
    soulsAboard: state.vessel.soulsAboard,
    soulsSaved,
    vessel: {
      name: state.vessel.name,
      finalDistanceToReefNm: Number(state.vessel.distanceToReefNm.toFixed(2)),
      finalBearingDeg: state.vessel.bearingDeg,
      reefRisk: state.reefRisk,
    },
    hardware: {
      lampMode: state.hardware.lampMode,
      mantlePrimed: state.hardware.mantlePrimed,
      luminancePct: state.hardware.luminancePct,
      fresnelRpm: state.hardware.fresnelRpm,
      foghornSoundedCount: state.hardware.foghornSoundedCount,
      smugglerSignalLocked: state.hardware.smugglerSignalLocked,
    },
    investigation: {
      verifiedClueCount: verifiedClueIds.length,
      verifiedClueIds,
      forgedOrderNumber: '418-B',
      smugglerVessel: verifiedClueIds.length === 3 ? 'Schooner Black Gull' : null,
    },
    voiceMetrics: {
      turns: state.turn,
      bargeInCount: state.bargeInCount,
      dtmfSequence: [...state.dtmfHistory],
    },
    callerPhoneRedacted: phoneMask.masked,
    operatorBadgeRedacted: badgeMask.masked,
    vesselManifestRedacted: manifestMask.masked,
    redactedTranscriptExcerpt,
    piiMaskCounts,
  };

  const redactionHash = sha256Hex16(JSON.stringify(basePayload));

  return {
    ...basePayload,
    redactionHash,
  };
}
