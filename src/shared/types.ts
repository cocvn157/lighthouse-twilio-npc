export type ClueId = 'barometer_mismatch' | 'cipher_mismatch' | 'smuggler_cove';

export type LighthouseEnding =
  | 'SAFE_PASSAGE_SMUGGLERS_EXPOSED'
  | 'SAFE_PASSAGE_UNSOLVED'
  | 'REEF_GROUNDING';

export type ReefRiskLevel = 'CRITICAL' | 'ELEVATED' | 'CLEARED' | 'GROUNDED';

export type LampMode = 'SPUTTERING' | 'BACKUP_ACTIVE' | 'EXTINGUISHED';

export interface ClueRecord {
  id: ClueId;
  code: string;
  title: string;
  forgedClaim: string;
  verifiedFact: string;
  discoveredAtTurn: number | null;
  verified: boolean;
}

export interface VesselTelemetry {
  name: string;
  soulsAboard: number;
  distanceToReefNm: number;
  bearingDeg: number;
  headingDeg: number;
  speedKnots: number;
  cpaMinutes: number;
  courseAlteredPortDeg: number;
  trackHistory: Array<{
    turn: number;
    distanceNm: number;
    bearingDeg: number;
    status: ReefRiskLevel;
  }>;
}

export interface StormTelemetry {
  timestampUtc: string;
  galeForce: number;
  windKnots: number;
  windDirection: string;
  barometerHpa: number;
  barometerTrend: 'FALLING' | 'STEADY';
  visibilityNm: number;
}

export interface HardwareTelemetry {
  lampMode: LampMode;
  mantlePrimed: boolean;
  fresnelRpm: number;
  luminancePct: number;
  beamRangeNm: number;
  beamAngleDeg: number;
  foghornSoundedCount: number;
  lastFoghornEchoBearingDeg: number | null;
  smugglerSignalLocked: boolean;
  forgedOrderRefused: boolean;
}

export interface TranscriptEntry {
  id: string;
  turn: number;
  speaker: 'operator' | 'keeper' | 'system';
  text: string;
  timestampIso: string;
  interrupted?: boolean;
  dtmfDigit?: string;
}

export interface BargeInEvent {
  turn: number;
  utteranceUntilInterrupt: string;
  abortedTokenIndex: number;
  totalTokensPlanned: number;
  timestampIso: string;
}

export interface LighthouseState {
  callSid: string;
  sessionId: string;
  callerPhoneRaw: string;
  operatorBadgeRaw: string;
  vesselManifestRaw: string;
  turn: number;
  active: boolean;
  ended: boolean;
  ending: LighthouseEnding | null;
  reefRisk: ReefRiskLevel;
  eliasTrust: number;
  eliasReadingForgedOrder: boolean;
  storm: StormTelemetry;
  vessel: VesselTelemetry;
  hardware: HardwareTelemetry;
  clues: Record<ClueId, ClueRecord>;
  bargeInCount: number;
  lastBargeIn: BargeInEvent | null;
  dtmfHistory: string[];
  transcript: TranscriptEntry[];
  lastUpdatedIso: string;
}

export interface RedactedHandoffPayload {
  schemaVersion: '1.0';
  station: 'CAPE_MARROW_1912';
  callSid: string;
  sessionId: string;
  recordedAtIso: string;
  ending: LighthouseEnding;
  endingSummary: string;
  soulsAboard: number;
  soulsSaved: number;
  vessel: {
    name: string;
    finalDistanceToReefNm: number;
    finalBearingDeg: number;
    reefRisk: ReefRiskLevel;
  };
  hardware: {
    lampMode: LampMode;
    mantlePrimed: boolean;
    luminancePct: number;
    fresnelRpm: number;
    foghornSoundedCount: number;
    smugglerSignalLocked: boolean;
  };
  investigation: {
    verifiedClueCount: number;
    verifiedClueIds: ClueId[];
    forgedOrderNumber: string;
    smugglerVessel: string | null;
  };
  voiceMetrics: {
    turns: number;
    bargeInCount: number;
    dtmfSequence: string[];
  };
  callerPhoneRedacted: string;
  operatorBadgeRedacted: string;
  vesselManifestRedacted: string;
  redactedTranscriptExcerpt: string[];
  piiMaskCounts: {
    phones: number;
    badges: number;
    manifests: number;
    emails: number;
  };
  redactionHash: string;
}

/* Twilio ConversationRelay inbound frames (Twilio -> App Server) */
export type RelayInboundMessage =
  | {
      type: 'setup';
      sessionId?: string;
      callSid?: string;
      from?: string;
      to?: string;
      callerName?: string;
      customParameters?: Record<string, string>;
    }
  | {
      type: 'prompt';
      voicePrompt: string;
      lang?: string;
      last?: boolean;
    }
  | {
      type: 'interrupt';
      utteranceUntilInterrupt?: string;
      durationUntilInterruptMs?: number;
    }
  | {
      type: 'dtmf';
      digit: string;
    }
  | {
      type: 'error';
      description?: string;
    };

/* Twilio ConversationRelay outbound frames (App Server -> Twilio) */
export type RelayOutboundMessage =
  | {
      type: 'text';
      token: string;
      last: boolean;
      interruptible?: boolean;
    }
  | {
      type: 'end';
      handoffData: string;
    }
  | {
      type: 'play';
      source: string;
      loop?: number;
    };

export interface WireFrameRecord {
  id: string;
  direction: 'inbound' | 'outbound';
  timestampIso: string;
  callSid: string;
  frameType: string;
  payload: Record<string, unknown>;
}

export type OpsFeedMessage =
  | {
      type: 'state';
      callSid: string;
      state: LighthouseState;
    }
  | {
      type: 'wire';
      frame: WireFrameRecord;
    }
  | {
      type: 'barge_in';
      callSid: string;
      event: BargeInEvent;
    }
  | {
      type: 'handoff';
      callSid: string;
      handoff: RedactedHandoffPayload;
    };
