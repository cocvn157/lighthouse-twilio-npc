import type { LighthouseState, RedactedHandoffPayload, WireFrameRecord } from '../shared/types.js';

export interface CallSummaryRecord {
  callSid: string;
  sessionId: string;
  active: boolean;
  ended: boolean;
  turn: number;
  reefRisk: LighthouseState['reefRisk'];
  verifiedClues: number;
  bargeInCount: number;
  ending: LighthouseState['ending'];
  lastUpdatedIso: string;
  hasHandoff: boolean;
}

export class LighthouseCallStore {
  private readonly states = new Map<string, LighthouseState>();
  private readonly handoffs = new Map<string, RedactedHandoffPayload>();
  private readonly wireFrames: WireFrameRecord[] = [];
  private readonly maxWireFrames = 200;

  upsertState(state: LighthouseState): void {
    this.states.set(state.callSid, state);
  }

  getState(callSid: string): LighthouseState | undefined {
    return this.states.get(callSid);
  }

  saveHandoff(handoff: RedactedHandoffPayload): void {
    this.handoffSet(handoff.callSid, handoff);
  }

  private handoffSet(callSid: string, handoff: RedactedHandoffPayload): void {
    this.handoffs.set(callSid, handoff);
  }

  getHandoff(callSid: string): RedactedHandoffPayload | undefined {
    return this.handoffs.get(callSid);
  }

  recordWireFrame(frame: WireFrameRecord): void {
    this.wireFrames.push(frame);
    if (this.wireFrames.length > this.maxWireFrames) {
      this.wireFrames.splice(0, this.wireFrames.length - this.maxWireFrames);
    }
  }

  getRecentWireFrames(limit = 50): WireFrameRecord[] {
    return this.wireFrames.slice(-limit);
  }

  listCalls(): CallSummaryRecord[] {
    return Array.from(this.states.values())
      .map((state) => ({
        callSid: state.callSid,
        sessionId: state.sessionId,
        active: state.active,
        ended: state.ended,
        turn: state.turn,
        reefRisk: state.reefRisk,
        verifiedClues: Object.values(state.clues).filter((c) => c.verified).length,
        bargeInCount: state.bargeInCount,
        ending: state.ending,
        lastUpdatedIso: state.lastUpdatedIso,
        hasHandoff: this.handoffs.has(state.callSid),
      }))
      .sort((a, b) => b.lastUpdatedIso.localeCompare(a.lastUpdatedIso));
  }
}
