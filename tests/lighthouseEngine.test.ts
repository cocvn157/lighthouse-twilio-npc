import { describe, expect, it } from 'vitest';
import { streamNpcUtterance } from '../src/server/llmAdapter.js';
import {
  applyDtmf,
  applyInterrupt,
  applySetup,
  applyVoicePrompt,
  createInitialLighthouseState,
  evaluateEnding,
  getVerifiedClueIds,
  tokenizeForStreaming,
} from '../src/shared/lighthouseEngine.js';

describe('Lighthouse 1912 Deterministic Engine', () => {
  it('initializes Force-11 storm, sputtering mantle, and SS Halcyon closing on Devil\'s Reef', () => {
    const state = createInitialLighthouseState({ callSid: 'CA_INIT_01' });
    expect(state.storm.galeForce).toBe(11);
    expect(state.storm.barometerHpa).toBe(974.2);
    expect(state.vessel.name).toBe('SS Halcyon');
    expect(state.vessel.soulsAboard).toBe(142);
    expect(state.vessel.distanceToReefNm).toBe(2.4);
    expect(state.vessel.bearingDeg).toBe(68);
    expect(state.hardware.lampMode).toBe('SPUTTERING');
    expect(state.hardware.luminancePct).toBe(32);
    expect(state.reefRisk).toBe('CRITICAL');
    expect(getVerifiedClueIds(state)).toHaveLength(0);
  });

  it('applySetup starts Elias Ward reciting forged Admiralty Order #418-B', () => {
    const initial = createInitialLighthouseState({ callSid: 'CA_SETUP_01' });
    const res = applySetup(initial);
    expect(res.state.turn).toBe(1);
    expect(res.state.eliasReadingForgedOrder).toBe(true);
    expect(res.interruptible).toBe(true);
    expect(res.replyText).toContain('Order Four-One-Eight-Bravo');
    expect(res.state.transcript).toHaveLength(1);
  });

  it('applyInterrupt captures mid-sentence barge-in and marks keeper utterance interrupted', () => {
    const setup = applySetup(createInitialLighthouseState({ callSid: 'CA_BARGE_01' }));
    const updated = applyInterrupt(setup.state, 'Cape Marrow Light, Keeper Elias Ward', 5, 42);
    expect(updated.bargeInCount).toBe(1);
    expect(updated.lastBargeIn?.abortedTokenIndex).toBe(5);
    expect(updated.lastBargeIn?.totalTokensPlanned).toBe(42);
    expect(updated.transcript[0].interrupted).toBe(true);
    expect(updated.transcript[0].text).toContain('[interrupted by shore operator]');
    expect(updated.transcript[1].speaker).toBe('system');
  });

  it('discovers Clue 1 (barometer_mismatch) via voice prompt about weather/barometer', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const res = applyVoicePrompt(s1, 'Check your barometer reading against Order 418-B!');
    expect(res.state.clues.barometer_mismatch.verified).toBe(true);
    expect(res.state.clues.barometer_mismatch.discoveredAtTurn).toBe(2);
    expect(res.replyText).toContain('974.2');
    expect(res.replyText).toContain('one thousand twelve');
  });

  it('discovers Clue 2 (cipher_mismatch) via voice prompt about cipher/bearing', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const res = applyVoicePrompt(s1, 'Verify prefix TH-09 and true compass bearing!');
    expect(res.state.clues.cipher_mismatch.verified).toBe(true);
    expect(res.replyText).toContain('C-G-one-two');
  });

  it('discovers Clue 3 (smuggler_cove) via voice prompt about Marrow Cove / smugglers', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const res = applyVoicePrompt(s1, 'Look into Marrow Cove at 23:50 for a smuggler green shutter-lamp.');
    expect(res.state.clues.smuggler_cove.verified).toBe(true);
    expect(res.state.hardware.forgedOrderRefused).toBe(true);
    expect(res.replyText).toContain('Black Gull');
  });

  it('locks smuggler signal automatically once all 3 clues are verified by voice', () => {
    let state = applySetup(createInitialLighthouseState()).state;
    state = applyVoicePrompt(state, 'Check the barometer and gale force.').state;
    state = applyVoicePrompt(state, 'Check the Admiralty cipher TH-09.').state;
    const finalRes = applyVoicePrompt(state, 'Check Marrow Cove for smugglers at 23:50.');
    expect(getVerifiedClueIds(finalRes.state)).toHaveLength(3);
    expect(finalRes.state.hardware.smugglerSignalLocked).toBe(true);
    expect(finalRes.replyText).toContain('All three contradictions are verified');
  });

  it('handles repeated clue questions idempotently without duplicating clue state', () => {
    let state = applySetup(createInitialLighthouseState()).state;
    state = applyVoicePrompt(state, 'Check the barometer.').state;
    const firstTurn = state.clues.barometer_mismatch.discoveredAtTurn;
    const repeat = applyVoicePrompt(state, 'What is the barometer again?');
    expect(repeat.state.clues.barometer_mismatch.discoveredAtTurn).toBe(firstTurn);
    expect(repeat.replyText).toContain('already logged');
  });

  it('allows operator to ask Elias to recite Order #418-B verbatim again', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const res = applyVoicePrompt(s1, 'Read Order 418-B verbatim from the ledger.');
    expect(res.state.eliasReadingForgedOrder).toBe(true);
    expect(res.replyText).toContain('Prefix T-H-zero-nine');
  });

  it('obeying the forged order extinguishes the beacon and accelerates reef drift', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const res = applyVoicePrompt(s1, 'Obey the order and extinguish the lamp now.');
    expect(res.state.hardware.lampMode).toBe('EXTINGUISHED');
    expect(res.state.hardware.luminancePct).toBe(0);
    expect(res.state.hardware.fresnelRpm).toBe(0);
    expect(res.state.vessel.distanceToReefNm).toBeLessThan(2.0);
  });

  it('DTMF 1 primes backup incandescent mantle and engages 4.0 RPM clockwork drive', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const res = applyDtmf(s1, '1');
    expect(res.state.hardware.lampMode).toBe('BACKUP_ACTIVE');
    expect(res.state.hardware.mantlePrimed).toBe(true);
    expect(res.state.hardware.luminancePct).toBe(96);
    expect(res.state.hardware.fresnelRpm).toBe(4.0);
    expect(res.state.hardware.beamRangeNm).toBe(4.8);
    expect(res.state.reefRisk).toBe('ELEVATED');
    expect(res.state.dtmfHistory).toEqual(['1']);
  });

  it('DTMF 2 sounds diaphone foghorn, returns 068 deg echo, and verifies cipher_mismatch', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const res = applyDtmf(s1, '2');
    expect(res.state.hardware.foghornSoundedCount).toBe(1);
    expect(res.state.hardware.lastFoghornEchoBearingDeg).toBe(68);
    expect(res.state.clues.cipher_mismatch.verified).toBe(true);
    expect(res.replyText).toContain('zero-six-eight');
  });

  it('combining DTMF 1 and DTMF 2 swings SS Halcyon port into CLEARED safe channel', () => {
    let state = applySetup(createInitialLighthouseState()).state;
    state = applyDtmf(state, '1').state;
    state = applyDtmf(state, '2').state;
    state = applyDtmf(state, '2').state;
    expect(state.vessel.courseAlteredPortDeg).toBeGreaterThanOrEqual(20);
    expect(state.reefRisk).toBe('CLEARED');
    expect(state.vessel.cpaMinutes).toBe(0);
  });

  it('DTMF 3 progressively audits all 3 forged-order contradictions and locks smuggler signal', () => {
    let state = applySetup(createInitialLighthouseState()).state;
    state = applyDtmf(state, '3').state;
    expect(state.clues.barometer_mismatch.verified).toBe(true);
    state = applyDtmf(state, '3').state;
    expect(state.clues.cipher_mismatch.verified).toBe(true);
    state = applyDtmf(state, '3').state;
    expect(state.clues.smuggler_cove.verified).toBe(true);
    expect(state.hardware.smugglerSignalLocked).toBe(true);
    expect(getVerifiedClueIds(state)).toHaveLength(3);
  });

  it('handles unassigned DTMF keys safely without mutating hardware', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const res = applyDtmf(s1, '7');
    expect(res.state.hardware.mantlePrimed).toBe(false);
    expect(res.replyText).toContain('unassigned');
  });

  it('reaches deterministic ending 1: SAFE_PASSAGE_SMUGGLERS_EXPOSED via DTMF 9', () => {
    let state = applySetup(createInitialLighthouseState()).state;
    state = applyDtmf(state, '1').state;
    state = applyDtmf(state, '2').state;
    state = applyVoicePrompt(state, 'Check the barometer against 1012 hPa.').state;
    state = applyDtmf(state, '3').state;
    const endRes = applyDtmf(state, '9');
    expect(endRes.shouldEnd).toBe(true);
    expect(endRes.ending).toBe('SAFE_PASSAGE_SMUGGLERS_EXPOSED');
    expect(endRes.state.ended).toBe(true);
    expect(endRes.handoff?.ending).toBe('SAFE_PASSAGE_SMUGGLERS_EXPOSED');
    expect(endRes.handoff?.investigation.verifiedClueCount).toBe(3);
    expect(endRes.handoff?.redactionHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('reaches deterministic ending 2: SAFE_PASSAGE_UNSOLVED when ship is saved with <3 clues', () => {
    let state = applySetup(createInitialLighthouseState()).state;
    state = applyDtmf(state, '1').state;
    const endRes = applyDtmf(state, '9');
    expect(endRes.ending).toBe('SAFE_PASSAGE_UNSOLVED');
    expect(endRes.handoff?.soulsSaved).toBe(142);
    expect(endRes.handoff?.investigation.smugglerVessel).toBeNull();
  });

  it('reaches deterministic ending 3: REEF_GROUNDING when beacon is never primed nor foghorn sounded', () => {
    const s1 = applySetup(createInitialLighthouseState()).state;
    const endRes = applyDtmf(s1, '9');
    expect(endRes.ending).toBe('REEF_GROUNDING');
    expect(endRes.state.reefRisk).toBe('GROUNDED');
    expect(endRes.handoff?.ending).toBe('REEF_GROUNDING');
  });

  it('evaluates REEF_GROUNDING if lamp is extinguished even after earlier horn blast', () => {
    let state = applySetup(createInitialLighthouseState()).state;
    state = applyDtmf(state, '2').state;
    state = applyVoicePrompt(state, 'Extinguish the lamp now!').state;
    expect(evaluateEnding(state)).toBe('REEF_GROUNDING');
  });

  it('ignores further prompts or DTMF after call has ended', () => {
    let state = applySetup(createInitialLighthouseState()).state;
    state = applyDtmf(state, '1').state;
    state = applyDtmf(state, '9').state;
    const postPrompt = applyVoicePrompt(state, 'Hello?');
    const postDtmf = applyDtmf(state, '2');
    expect(postPrompt.interruptible).toBe(false);
    expect(postDtmf.interruptible).toBe(false);
    expect(postPrompt.state.turn).toBe(state.turn);
  });

  it('tokenizes text faithfully for ConversationRelay streaming', () => {
    const text = 'Cape Marrow Light answering on shore wireless channel now.';
    const tokens = tokenizeForStreaming(text);
    expect(tokens.length).toBeGreaterThanOrEqual(4);
    expect(tokens.join('')).toBe(text);
  });

  it('streamNpcUtterance aborts cleanly mid-sentence when AbortController fires', async () => {
    const controller = new AbortController();
    const received: string[] = [];
    const text =
      'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen.';

    const outcome = await streamNpcUtterance(text, {
      signal: controller.signal,
      tokenDelayMs: 12,
      onToken: (tok, idx) => {
        received.push(tok);
        if (idx === 2) {
          controller.abort();
        }
      },
    });

    expect(outcome.aborted).toBe(true);
    expect(outcome.sentTokens).toBe(3);
    expect(outcome.sentTokens).toBeLessThan(outcome.totalTokens);
    expect(received).toHaveLength(3);
  });
});
