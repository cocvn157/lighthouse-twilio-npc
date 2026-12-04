import { buildRedactedHandoff } from './redaction.js';
import type {
  BargeInEvent,
  ClueId,
  ClueRecord,
  LighthouseEnding,
  LighthouseState,
  RedactedHandoffPayload,
  ReefRiskLevel,
  TranscriptEntry,
} from './types.js';

export interface EngineActionResult {
  state: LighthouseState;
  replyText: string;
  interruptible: boolean;
  shouldEnd?: boolean;
  ending?: LighthouseEnding;
  handoff?: RedactedHandoffPayload;
}

export interface CreateStateOptions {
  callSid?: string;
  sessionId?: string;
  callerPhoneRaw?: string;
  operatorBadgeRaw?: string;
  vesselManifestRaw?: string;
  nowIso?: string;
}

function createInitialClues(): Record<ClueId, ClueRecord> {
  return {
    barometer_mismatch: {
      id: 'barometer_mismatch',
      code: 'CLUE-01',
      title: 'Barometer and Gale Discrepancy',
      forgedClaim: 'Order #418-B cites steady 1012 hPa glass and light southwest swell.',
      verifiedFact: 'Cape Marrow aneroid log reads 974.2 hPa falling under a Force-11 NE gale.',
      discoveredAtTurn: null,
      verified: false,
    },
    cipher_mismatch: {
      id: 'cipher_mismatch',
      code: 'CLUE-02',
      title: 'Admiralty Cipher and Bearing Fault',
      forgedClaim: 'Dispatch carries 1909 prefix TH-09 and plots SS Halcyon clear at bearing 140 deg.',
      verifiedFact: 'Active November 1912 prefix is CG-12 and diaphone echo confirms SS Halcyon dead-on 068 deg toward Devil\'s Reef.',
      discoveredAtTurn: null,
      verified: false,
    },
    smuggler_cove: {
      id: 'smuggler_cove',
      code: 'CLUE-03',
      title: 'Marrow Cove Blackout Decoy',
      forgedClaim: 'Blackout at 23:50 UTC claimed for confidential naval gunnery maneuvers.',
      verifiedFact: 'Green shutter-lamp spotted in Marrow Cove matching slack tide for smuggling schooner Black Gull.',
      discoveredAtTurn: null,
      verified: false,
    },
  };
}

export function createInitialLighthouseState(options: CreateStateOptions = {}): LighthouseState {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const callSid = options.callSid ?? `CA1912${Math.random().toString(16).slice(2, 12).toUpperCase()}`;
  const sessionId = options.sessionId ?? `VX1912${Math.random().toString(16).slice(2, 12).toUpperCase()}`;

  return {
    callSid,
    sessionId,
    callerPhoneRaw: options.callerPhoneRaw ?? '+1-207-555-0194',
    operatorBadgeRaw: options.operatorBadgeRaw ?? 'CG-OP-4821',
    vesselManifestRaw: options.vesselManifestRaw ?? 'MAN-1912-8841',
    turn: 0,
    active: true,
    ended: false,
    ending: null,
    reefRisk: 'CRITICAL',
    eliasTrust: 45,
    eliasReadingForgedOrder: true,
    storm: {
      timestampUtc: '1912-11-14 23:42 UTC',
      galeForce: 11,
      windKnots: 62,
      windDirection: 'NE',
      barometerHpa: 974.2,
      barometerTrend: 'FALLING',
      visibilityNm: 0.4,
    },
    vessel: {
      name: 'SS Halcyon',
      soulsAboard: 142,
      distanceToReefNm: 2.4,
      bearingDeg: 68,
      headingDeg: 248,
      speedKnots: 8.4,
      cpaMinutes: 17,
      courseAlteredPortDeg: 0,
      trackHistory: [
        {
          turn: 0,
          distanceNm: 2.4,
          bearingDeg: 68,
          status: 'CRITICAL',
        },
      ],
    },
    hardware: {
      lampMode: 'SPUTTERING',
      mantlePrimed: false,
      fresnelRpm: 1.2,
      luminancePct: 32,
      beamRangeNm: 0.9,
      beamAngleDeg: 28,
      foghornSoundedCount: 0,
      lastFoghornEchoBearingDeg: null,
      smugglerSignalLocked: false,
      forgedOrderRefused: false,
    },
    clues: createInitialClues(),
    bargeInCount: 0,
    lastBargeIn: null,
    dtmfHistory: [],
    transcript: [],
    lastUpdatedIso: nowIso,
  };
}

function cloneState(state: LighthouseState): LighthouseState {
  return {
    ...state,
    storm: { ...state.storm },
    vessel: {
      ...state.vessel,
      trackHistory: state.vessel.trackHistory.map((pt) => ({ ...pt })),
    },
    hardware: { ...state.hardware },
    clues: {
      barometer_mismatch: { ...state.clues.barometer_mismatch },
      cipher_mismatch: { ...state.clues.cipher_mismatch },
      smuggler_cove: { ...state.clues.smuggler_cove },
    },
    lastBargeIn: state.lastBargeIn ? { ...state.lastBargeIn } : null,
    dtmfHistory: [...state.dtmfHistory],
    transcript: state.transcript.map((entry) => ({ ...entry })),
  };
}

function makeTranscriptEntry(
  turn: number,
  speaker: TranscriptEntry['speaker'],
  text: string,
  nowIso: string,
  extra?: Partial<TranscriptEntry>
): TranscriptEntry {
  return {
    id: `tr-${turn}-${speaker}-${Math.random().toString(16).slice(2, 7)}`,
    turn,
    speaker,
    text,
    timestampIso: nowIso,
    ...extra,
  };
}

export function getVerifiedClueIds(state: LighthouseState): ClueId[] {
  return (Object.keys(state.clues) as ClueId[]).filter((id) => state.clues[id].verified);
}

function computeReefRisk(state: LighthouseState): ReefRiskLevel {
  if (state.vessel.distanceToReefNm <= 0.15) {
    return 'GROUNDED';
  }
  if (
    state.hardware.lampMode === 'BACKUP_ACTIVE' &&
    state.hardware.foghornSoundedCount >= 1 &&
    state.vessel.courseAlteredPortDeg >= 20
  ) {
    return 'CLEARED';
  }
  if (
    state.hardware.lampMode === 'BACKUP_ACTIVE' ||
    state.hardware.foghornSoundedCount >= 1
  ) {
    return 'ELEVATED';
  }
  return 'CRITICAL';
}

function advanceVesselPhysics(state: LighthouseState): void {
  const { hardware, vessel, storm } = state;

  // Advance clock slightly each turn
  const minutesBase = 42 + state.turn;
  const hrs = 23 + Math.floor(minutesBase / 60);
  const mins = minutesBase % 60;
  const day = hrs >= 24 ? 15 : 14;
  const hh = String(hrs % 24).padStart(2, '0');
  const mm = String(mins).padStart(2, '0');
  storm.timestampUtc = `1912-11-${day} ${hh}:${mm} UTC`;

  // Rotate beam sector
  hardware.beamAngleDeg = (hardware.beamAngleDeg + Math.round(hardware.fresnelRpm * 24)) % 360;

  if (hardware.lampMode === 'EXTINGUISHED') {
    vessel.distanceToReefNm = Math.max(0.1, Number((vessel.distanceToReefNm - 0.65).toFixed(2)));
    vessel.cpaMinutes = Math.max(0, Math.round((vessel.distanceToReefNm / vessel.speedKnots) * 60));
  } else if (hardware.mantlePrimed && hardware.foghornSoundedCount >= 1) {
    vessel.courseAlteredPortDeg = Math.min(42, vessel.courseAlteredPortDeg + 14);
    vessel.headingDeg = (248 - vessel.courseAlteredPortDeg + 360) % 360;
    vessel.bearingDeg = Math.max(18, vessel.bearingDeg - 12);
    vessel.distanceToReefNm = Math.min(3.1, Number((vessel.distanceToReefNm + 0.28).toFixed(2)));
    vessel.cpaMinutes = 0;
  } else if (hardware.mantlePrimed) {
    vessel.courseAlteredPortDeg = Math.min(18, vessel.courseAlteredPortDeg + 8);
    vessel.headingDeg = (248 - vessel.courseAlteredPortDeg + 360) % 360;
    vessel.bearingDeg = Math.max(46, vessel.bearingDeg - 6);
    vessel.distanceToReefNm = Math.max(0.55, Number((vessel.distanceToReefNm - 0.12).toFixed(2)));
    vessel.cpaMinutes = Math.max(4, Math.round((vessel.distanceToReefNm / vessel.speedKnots) * 60));
  } else if (hardware.foghornSoundedCount >= 1) {
    vessel.courseAlteredPortDeg = Math.min(14, vessel.courseAlteredPortDeg + 6);
    vessel.headingDeg = (248 - vessel.courseAlteredPortDeg + 360) % 360;
    vessel.bearingDeg = Math.max(52, vessel.bearingDeg - 4);
    vessel.distanceToReefNm = Math.max(0.45, Number((vessel.distanceToReefNm - 0.18).toFixed(2)));
    vessel.cpaMinutes = Math.max(3, Math.round((vessel.distanceToReefNm / vessel.speedKnots) * 60));
  } else {
    vessel.distanceToReefNm = Math.max(0.1, Number((vessel.distanceToReefNm - 0.35).toFixed(2)));
    vessel.cpaMinutes = Math.max(0, Math.round((vessel.distanceToReefNm / vessel.speedKnots) * 60));
  }

  state.reefRisk = computeReefRisk(state);

  vessel.trackHistory.push({
    turn: state.turn,
    distanceNm: vessel.distanceToReefNm,
    bearingDeg: vessel.bearingDeg,
    status: state.reefRisk,
  });

  if (vessel.trackHistory.length > 16) {
    vessel.trackHistory = vessel.trackHistory.slice(-16);
  }
}

export function evaluateEnding(state: LighthouseState): LighthouseEnding {
  const verifiedCount = getVerifiedClueIds(state).length;
  const beaconActive = state.hardware.lampMode === 'BACKUP_ACTIVE' && state.hardware.mantlePrimed;
  const foghornActive = state.hardware.foghornSoundedCount >= 1;

  if (
    state.reefRisk === 'GROUNDED' ||
    state.hardware.lampMode === 'EXTINGUISHED' ||
    (!beaconActive && !foghornActive) ||
    state.vessel.distanceToReefNm <= 0.15
  ) {
    return 'REEF_GROUNDING';
  }

  if (beaconActive && foghornActive && verifiedCount >= 3) {
    return 'SAFE_PASSAGE_SMUGGLERS_EXPOSED';
  }

  return 'SAFE_PASSAGE_UNSOLVED';
}

export function applySetup(
  initialState: LighthouseState,
  nowIso = new Date().toISOString()
): EngineActionResult {
  const state = cloneState(initialState);
  state.turn = 1;
  state.eliasReadingForgedOrder = true;
  state.lastUpdatedIso = nowIso;

  const replyText =
    'Cape Marrow Light, Keeper Elias Ward answering on shore relay. The primary kerosene mantle is sputtering down to thirty-two percent and SS Halcyon with one hundred forty-two souls is drifting two point four nautical miles off Devil\'s Reef. Wait, before I touch the clockwork drive I must read Admiralty Signal Order Four-One-Eight-Bravo aloud for the watch book: By authority of prefix T-H-zero-nine, glass steady at one thousand twelve hectopascals with light southwest swell, Keeper Ward is hereby ordered to extinguish the Cape Marrow Fresnel lantern promptly at twenty-three fifty UTC for confidential night maneuvers...';

  state.transcript.push(makeTranscriptEntry(state.turn, 'keeper', replyText, nowIso));

  return {
    state,
    replyText,
    interruptible: true,
  };
}

export function applyInterrupt(
  currentState: LighthouseState,
  utteranceUntilInterrupt: string,
  abortedTokenIndex: number,
  totalTokensPlanned: number,
  nowIso = new Date().toISOString()
): LighthouseState {
  const state = cloneState(currentState);
  state.bargeInCount += 1;
  const event: BargeInEvent = {
    turn: state.turn,
    utteranceUntilInterrupt: utteranceUntilInterrupt.trim(),
    abortedTokenIndex,
    totalTokensPlanned,
    timestampIso: nowIso,
  };
  state.lastBargeIn = event;
  state.eliasTrust = Math.min(100, state.eliasTrust + 8);
  state.lastUpdatedIso = nowIso;

  // Update the latest keeper transcript entry to reflect exact mid-sentence cutoff
  for (let i = state.transcript.length - 1; i >= 0; i -= 1) {
    if (state.transcript[i].speaker === 'keeper') {
      const clipped = utteranceUntilInterrupt.trim() || state.transcript[i].text.slice(0, 72);
      state.transcript[i] = {
        ...state.transcript[i],
        text: `${clipped} — [interrupted by shore operator]`,
        interrupted: true,
      };
      break;
    }
  }

  state.transcript.push(
    makeTranscriptEntry(
      state.turn,
      'system',
      `Mid-sentence barge-in captured at token ${abortedTokenIndex}/${totalTokensPlanned}. Stream aborted cleanly.`,
      nowIso
    )
  );

  return state;
}

function verifyClue(state: LighthouseState, clueId: ClueId): boolean {
  if (state.clues[clueId].verified) {
    return false;
  }
  state.clues[clueId].verified = true;
  state.clues[clueId].discoveredAtTurn = state.turn;
  state.eliasTrust = Math.min(100, state.eliasTrust + 16);
  if (getVerifiedClueIds(state).length === 3) {
    state.hardware.smugglerSignalLocked = true;
    state.hardware.forgedOrderRefused = true;
    state.eliasReadingForgedOrder = false;
  }
  return true;
}

export function applyVoicePrompt(
  currentState: LighthouseState,
  voicePrompt: string,
  nowIso = new Date().toISOString()
): EngineActionResult {
  const state = cloneState(currentState);
  if (state.ended) {
    return {
      state,
      replyText: 'Cape Marrow relay has already closed and transmitted the Coast Guard incident log.',
      interruptible: false,
    };
  }

  const promptClean = voicePrompt.trim();
  const lower = promptClean.toLowerCase();
  state.turn += 1;
  state.lastUpdatedIso = nowIso;

  state.transcript.push(makeTranscriptEntry(state.turn, 'operator', promptClean, nowIso));

  let replyText = '';

  // Explicit command to obey the forged order and cut the beacon (leads to REEF_GROUNDING if not reversed)
  if (
    /\b(cut the light|extinguish|turn off the beacon|obey the order|blackout now|shut down the lamp)\b/i.test(
      lower
    ) &&
    !/\b(do not|don't|never|stop|refuse)\b/i.test(lower)
  ) {
    state.hardware.lampMode = 'EXTINGUISHED';
    state.hardware.mantlePrimed = false;
    state.hardware.luminancePct = 0;
    state.hardware.fresnelRpm = 0;
    state.hardware.beamRangeNm = 0;
    state.eliasReadingForgedOrder = false;
    advanceVesselPhysics(state);
    replyText =
      'Against my better judgment I have shut the kerosene valve and darkened Cape Marrow Light. The sea ahead is pitch black and SS Halcyon is closing fast on Devil\'s Reef at zero point four miles visibility. Press key one immediately to ignite the backup mantle before she strikes rock.';
  } else if (
    /\b(barometer|pressure|glass|weather|gale|974|1012|wind|swell|storm)\b/i.test(lower)
  ) {
    const newlyFound = verifyClue(state, 'barometer_mismatch');
    state.eliasReadingForgedOrder = false;
    advanceVesselPhysics(state);
    replyText = newlyFound
      ? `Hold everything, you are right to check the glass. My brass aneroid is plummeting at ${state.storm.barometerHpa.toFixed(1)} hectopascals in a sixty-two knot northeast Force-eleven gale, yet Order Four-One-Eight-Bravo claims steady one thousand twelve hectopascals and a mild southwest swell. Whoever drafted that dispatch never looked out a Maine window tonight. That is contradiction one logged. Next check the cipher prefix or press key two for the diaphone bearing echo.`
      : `The barometer is still falling at ${state.storm.barometerHpa.toFixed(1)} hectopascals with sixty-two knot northeast gusts. We already logged the weather forgery against Order Four-One-Eight-Bravo.`;
  } else if (
    /\b(cipher|code|prefix|th-09|cg-12|signature|admiral|bearing|140|068|echo|compass)\b/i.test(
      lower
    )
  ) {
    const newlyFound = verifyClue(state, 'cipher_mismatch');
    state.eliasReadingForgedOrder = false;
    advanceVesselPhysics(state);
    replyText = newlyFound
      ? `Good catch on the dispatch header. It carries prefix T-H-zero-nine, an expired nineteen-oh-nine Trinity House code, whereas active November nineteen-twelve orders require Coast Guard prefix C-G-one-two. Worse, it lists SS Halcyon safe on bearing one-four-zero, when our compass puts her dead on zero-six-eight degrees heading straight for Devil's Reef. Contradiction two logged. Ask about Marrow Cove or press key three to lock down the smuggler plot.`
      : `Confirmed: Order Four-One-Eight-Bravo failed the C-G-one-two cipher check and lied about SS Halcyon's bearing. She currently reads ${state.vessel.bearingDeg} degrees at ${state.vessel.distanceToReefNm.toFixed(2)} nautical miles.`;
  } else if (
    /\b(smuggler|cove|black gull|schooner|green|shutter|dory|slack tide|23:50|motive|trap|forged|fake)\b/i.test(
      lower
    )
  ) {
    const newlyFound = verifyClue(state, 'smuggler_cove');
    state.hardware.forgedOrderRefused = true;
    state.eliasReadingForgedOrder = false;
    advanceVesselPhysics(state);
    const verifiedCount = getVerifiedClueIds(state).length;
    replyText = newlyFound
      ? verifiedCount === 3
        ? 'By the saints, I see it now through the leeward glass: a hooded green shutter-lamp blinking inside Marrow Cove right on twenty-three fifty slack tide. That supply dory boy handed me a forged telegram so the smuggling schooner Black Gull could unload under darkness while SS Halcyon went blind onto Devil\'s Reef. All three contradictions are verified and the smuggler signal channel is locked.'
        : 'Wait a moment—looking down into Marrow Cove I can see a hooded green shutter-lamp flashing right ahead of twenty-three fifty slack tide. The smuggling schooner Black Gull must have slipped that fake telegram ashore with the supply dory to kill my beacon. That logs the Marrow Cove decoy; verify the remaining logbook contradictions or press key three.'
      : 'Marrow Cove is already logged and the Black Gull decoy lamp is under watch. Make sure the backup mantle on key one and diaphone horn on key two are active before transmitting rescue handoff on key nine.';
  } else if (
    /\b(read|order|418|telegram|dispatch|repeat)\b/i.test(lower)
  ) {
    state.eliasReadingForgedOrder = true;
    advanceVesselPhysics(state);
    replyText =
      'Reading Admiralty Signal Order Four-One-Eight-Bravo again from the damp ledger: Prefix T-H-zero-nine, signed Rear Admiral Vance, citing fair southwest swell and barometer steady at one thousand twelve hectopascals, plotting steamer Halcyon safely off bearing one-four-zero, ordering Cape Marrow Fresnel lantern extinguished promptly at twenty-three fifty UTC for confidential night maneuvers—interrupt me if you spot the flaw...';
  } else if (
    /\b(prime|mantle|lamp|light|fresnel|clockwork|beacon|bright)\b/i.test(lower)
  ) {
    advanceVesselPhysics(state);
    replyText = state.hardware.mantlePrimed
      ? `The backup incandescent mantle is burning strong at ${state.hardware.luminancePct} percent luminance, four revolutions per minute, sweeping ${state.hardware.beamRangeNm.toFixed(1)} nautical miles through the sleet.`
      : 'The primary kerosene mantle is guttering at thirty-two percent and cannot pierce the sleet. Press telegraph key one to trip the backup incandescent mantle and engage the clockwork drive.';
  } else if (/\b(foghorn|diaphone|horn|sound|blast|halcyon|status|distance|reef)\b/i.test(lower)) {
    advanceVesselPhysics(state);
    replyText = `Status from the lantern gallery: SS Halcyon with ${state.vessel.soulsAboard} souls is ${state.vessel.distanceToReefNm.toFixed(2)} nautical miles off Devil's Reef on bearing ${String(state.vessel.bearingDeg).padStart(3, '0')} degrees. Reef risk is ${state.reefRisk}. Press key one for backup mantle, key two for the diaphone foghorn echo, key three to cross-check the forged logbook, or key nine for Coast Guard rescue handoff.`;
  } else {
    // General stop / barge-in recovery / natural conversation
    state.eliasReadingForgedOrder = false;
    advanceVesselPhysics(state);
    const verifiedCount = getVerifiedClueIds(state).length;
    if (state.bargeInCount > 0 && verifiedCount === 0) {
      replyText =
        'Copy shore operator, you cut right across my reading of Order Four-One-Eight-Bravo and I am listening. Something smells foul about that telegram—ask me about the barometer reading, the cipher prefix, or what is flashing in Marrow Cove, and use keys one and two to save SS Halcyon.';
    } else {
      replyText = `Understood shore station. SS Halcyon stands ${state.vessel.distanceToReefNm.toFixed(2)} nautical miles from Devil's Reef at bearing ${String(state.vessel.bearingDeg).padStart(3, '0')} degrees, with ${verifiedCount} of 3 logbook contradictions verified. Use telegraph keys one, two, three, or nine, or question me on the barometer, cipher, or Marrow Cove.`;
    }
  }

  state.transcript.push(makeTranscriptEntry(state.turn, 'keeper', replyText, nowIso));

  return {
    state,
    replyText,
    interruptible: true,
  };
}

export function applyDtmf(
  currentState: LighthouseState,
  digit: string,
  nowIso = new Date().toISOString()
): EngineActionResult {
  const state = cloneState(currentState);
  if (state.ended) {
    return {
      state,
      replyText: 'Relay call already terminated and Coast Guard log archived.',
      interruptible: false,
    };
  }

  const cleanDigit = digit.trim().slice(0, 1);
  state.turn += 1;
  state.dtmfHistory.push(cleanDigit);
  state.lastUpdatedIso = nowIso;

  if (cleanDigit === '1') {
    state.hardware.lampMode = 'BACKUP_ACTIVE';
    state.hardware.mantlePrimed = true;
    state.hardware.fresnelRpm = 4.0;
    state.hardware.luminancePct = 96;
    state.hardware.beamRangeNm = 4.8;
    state.hardware.forgedOrderRefused = true;
    state.eliasReadingForgedOrder = false;
    state.eliasTrust = Math.min(100, state.eliasTrust + 12);
    advanceVesselPhysics(state);

    const replyText = `Telegraph key one received. Backup incandescent mantle ignited at ninety-six percent luminance and clockwork drive locked at four revolutions per minute. Our golden Fresnel sweep now cuts four point eight nautical miles through the sleet, and SS Halcyon has begun altering course to port at ${state.vessel.distanceToReefNm.toFixed(2)} nautical miles from Devil's Reef.`;

    state.transcript.push(
      makeTranscriptEntry(state.turn, 'system', 'DTMF 1 — Backup incandescent mantle and clockwork drive engaged (96% luminance, 4.0 RPM).', nowIso, {
        dtmfDigit: '1',
      })
    );
    state.transcript.push(makeTranscriptEntry(state.turn, 'keeper', replyText, nowIso));

    return { state, replyText, interruptible: true };
  }

  if (cleanDigit === '2') {
    state.hardware.foghornSoundedCount += 1;
    state.hardware.lastFoghornEchoBearingDeg = 68;
    state.eliasReadingForgedOrder = false;
    const foundCipher = verifyClue(state, 'cipher_mismatch');
    advanceVesselPhysics(state);

    const replyText = foundCipher
      ? `Telegraph key two received. Diaphone foghorn blasted across the shoals—iron hull echo returned sharp on bearing zero-six-eight degrees. That blows open Order Four-One-Eight-Bravo: it used stale prefix T-H-zero-nine and claimed bearing one-four-zero. SS Halcyon heard the two-tone blast and is swinging hard-a-port at ${state.vessel.distanceToReefNm.toFixed(2)} nautical miles.`
      : `Telegraph key two received. Second diaphone blast echoed clean across the channel. SS Halcyon is steady on port turn at ${state.vessel.distanceToReefNm.toFixed(2)} nautical miles, bearing ${String(state.vessel.bearingDeg).padStart(3, '0')} degrees, reef status ${state.reefRisk}.`;

    state.transcript.push(
      makeTranscriptEntry(
        state.turn,
        'system',
        `DTMF 2 — Diaphone foghorn sounded (echo bearing 068 deg, vessel ${state.vessel.distanceToReefNm.toFixed(2)} nm).`,
        nowIso,
        { dtmfDigit: '2' }
      )
    );
    state.transcript.push(makeTranscriptEntry(state.turn, 'keeper', replyText, nowIso));

    return { state, replyText, interruptible: true };
  }

  if (cleanDigit === '3') {
    state.eliasReadingForgedOrder = false;
    state.hardware.forgedOrderRefused = true;
    const order: ClueId[] = ['barometer_mismatch', 'cipher_mismatch', 'smuggler_cove'];
    const nextUnverified = order.find((id) => !state.clues[id].verified);

    let replyText = '';
    if (nextUnverified) {
      verifyClue(state, nextUnverified);
      const count = getVerifiedClueIds(state).length;
      if (nextUnverified === 'barometer_mismatch') {
        replyText = `Telegraph key three logbook audit: Order Four-One-Eight-Bravo claims steady one thousand twelve hectopascals, contradicting our aneroid log at nine hundred seventy-four point two hectopascals. Contradiction ${count} of 3 verified.`;
      } else if (nextUnverified === 'cipher_mismatch') {
        replyText = `Telegraph key three logbook audit: Dispatch prefix T-H-zero-nine expired in nineteen-oh-nine and misreports bearing one-four-zero against true bearing zero-six-eight. Contradiction ${count} of 3 verified.`;
      } else {
        state.hardware.smugglerSignalLocked = true;
        replyText = `Telegraph key three logbook audit: Green shutter-lamp confirmed in Marrow Cove for the smuggling schooner Black Gull at twenty-three fifty slack tide. All ${count} of 3 contradictions verified and smuggler decoy channel locked.`;
      }
    } else {
      state.hardware.smugglerSignalLocked = true;
      replyText =
        'Telegraph key three confirmed: all three forged-order contradictions are sealed in the Cape Marrow watch ledger and the Black Gull smuggler frequency is locked for Coast Guard interception.';
    }

    advanceVesselPhysics(state);

    state.transcript.push(
      makeTranscriptEntry(
        state.turn,
        'system',
        `DTMF 3 — Forged Order #418-B audit executed (${getVerifiedClueIds(state).length}/3 contradictions verified).`,
        nowIso,
        { dtmfDigit: '3' }
      )
    );
    state.transcript.push(makeTranscriptEntry(state.turn, 'keeper', replyText, nowIso));

    return { state, replyText, interruptible: true };
  }

  if (cleanDigit === '9') {
    const ending = evaluateEnding(state);
    state.ending = ending;
    state.ended = true;
    state.active = false;
    if (ending === 'REEF_GROUNDING') {
      state.reefRisk = 'GROUNDED';
    } else if (state.reefRisk !== 'CLEARED') {
      state.reefRisk = 'CLEARED';
    }

    const replyText =
      ending === 'SAFE_PASSAGE_SMUGGLERS_EXPOSED'
        ? 'Telegraph key nine received. Transmitting redacted Coast Guard Rescue Beacon now. SS Halcyon clears Devil\'s Reef with all one hundred forty-two souls safe, and revenue cutter Androscoggin is steaming for schooner Black Gull in Marrow Cove. Cape Marrow Light signing clear.'
        : ending === 'SAFE_PASSAGE_UNSOLVED'
          ? 'Telegraph key nine received. Transmitting redacted Coast Guard Rescue Beacon. SS Halcyon clears Devil\'s Reef safely with all one hundred forty-two souls, though the forged order mystery remains incomplete in the watch book. Cape Marrow Light signing clear.'
          : 'Telegraph key nine received. Emergency lifeboat dispatch transmitted to Portland Harbor. Without active beacon luminance and foghorn warning, SS Halcyon grounded on Devil\'s Reef outer ledge. Cape Marrow Light signing off to launch shore boats.';

    state.transcript.push(
      makeTranscriptEntry(
        state.turn,
        'system',
        `DTMF 9 — Coast Guard Rescue Beacon handoff triggered (${ending}).`,
        nowIso,
        { dtmfDigit: '9' }
      )
    );
    state.transcript.push(makeTranscriptEntry(state.turn, 'keeper', replyText, nowIso));

    const handoff = buildRedactedHandoff(state, ending, nowIso);

    return {
      state,
      replyText,
      interruptible: false,
      shouldEnd: true,
      ending,
      handoff,
    };
  }

  advanceVesselPhysics(state);
  const replyText = `Telegraph key ${cleanDigit} is unassigned on the Cape Marrow relay board. Use key one for backup mantle, key two for diaphone foghorn, key three to challenge Order Four-One-Eight-Bravo, or key nine for Coast Guard rescue handoff.`;
  state.transcript.push(makeTranscriptEntry(state.turn, 'keeper', replyText, nowIso));
  return { state, replyText, interruptible: true };
}

export function tokenizeForStreaming(text: string): string[] {
  // Split into natural speech chunks (2-3 words) so real mid-sentence AbortController barge-in is observable and smooth
  const words = text.trim().split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (let i = 0; i < words.length; i += 2) {
    const slice = words.slice(i, i + 2).join(' ');
    const suffix = i + 2 < words.length ? ' ' : '';
    tokens.push(`${slice}${suffix}`);
  }
  return tokens;
}
