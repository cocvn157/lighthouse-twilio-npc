import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createLighthouseServer, type LighthouseServerHandle } from '../src/server/app.js';
import { computeTwilioSignature } from '../src/server/twilioSignature.js';
import type { OpsFeedMessage, RelayOutboundMessage } from '../src/shared/types.js';

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function collectFramesUntil(
  ws: WebSocket,
  predicate: (frames: RelayOutboundMessage[]) => boolean,
  timeoutMs = 5000
): Promise<RelayOutboundMessage[]> {
  return new Promise((resolve, reject) => {
    const frames: RelayOutboundMessage[] = [];
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error(`Timed out waiting for WS frames. Received ${frames.length} frames.`));
    }, timeoutMs);

    const onMsg = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(raw.toString('utf8')) as RelayOutboundMessage;
      frames.push(parsed);
      if (predicate(frames)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(frames);
      }
    };

    ws.on('message', onMsg);
  });
}

function collectOpsMessages(ws: WebSocket): OpsFeedMessage[] {
  const list: OpsFeedMessage[] = [];
  ws.on('message', (raw) => {
    list.push(JSON.parse(raw.toString('utf8')) as OpsFeedMessage);
  });
  return list;
}

function waitForCondition(check: () => boolean, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (check()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Timed out waiting for condition'));
        return;
      }
      setTimeout(tick, 20);
    };
    tick();
  });
}

describe('Live Loopback HTTP + WebSocket Integration Tests', () => {
  const servers: LighthouseServerHandle[] = [];

  async function bootServer(options: Parameters<typeof createLighthouseServer>[0] = {}) {
    const srv = createLighthouseServer({ tokenDelayMs: 14, ...options });
    servers.push(srv);
    const info = await srv.listen(0, '127.0.0.1');
    return { srv, ...info };
  }

  afterEach(async () => {
    while (servers.length > 0) {
      const srv = servers.pop()!;
      await srv.close();
    }
  });

  it('GET /health reports live service telemetry', async () => {
    const { baseUrl } = await bootServer();
    const resp = await fetch(`${baseUrl}/health`);
    expect(resp.status).toBe(200);
    const body = (await resp.json()) as { ok: boolean; service: string; station: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe('lighthouse-1912');
    expect(body.station).toBe('CAPE_MARROW_1912');
  });

  it('GET /twiml returns valid ConversationRelay XML pointing to loopback WS and handoff', async () => {
    const { baseUrl, port } = await bootServer();
    const resp = await fetch(`${baseUrl}/twiml`);
    expect(resp.status).toBe(200);
    expect(resp.headers.get('content-type')).toContain('text/xml');
    const xml = await resp.text();
    expect(xml).toContain(`<Connect action="http://127.0.0.1:${port}/handoff" method="POST">`);
    expect(xml).toContain(`url="ws://127.0.0.1:${port}/ws/conversation-relay"`);
    expect(xml).toContain('dtmfDetection="true"');
    expect(xml).toContain('interruptible="true"');
    expect(xml).toContain('language="en-US"');
  });

  it('POST /twiml accepts form body and propagates custom parameters', async () => {
    const { baseUrl } = await bootServer();
    const resp = await fetch(`${baseUrl}/twiml`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        CallSid: 'CA_POST_01',
        OperatorBadge: 'CG-OP-9100',
        VesselManifest: 'MAN-1912-9900',
      }).toString(),
    });
    expect(resp.status).toBe(200);
    const xml = await resp.text();
    expect(xml).toContain('<Parameter name="operatorBadge" value="CG-OP-9100" />');
    expect(xml).toContain('<Parameter name="vesselManifest" value="MAN-1912-9900" />');
  });

  it('POST /twiml enforces HMAC-SHA1 X-Twilio-Signature when validateSignature is enabled', async () => {
    const authToken = 'cape-marrow-test-secret';
    const { baseUrl } = await bootServer({
      validateSignature: true,
      twilioAuthToken: authToken,
    });
    const twimlUrl = `${baseUrl}/twiml`;
    const params = { CallSid: 'CA_SIG_01', From: '+12075550194' };

    const badResp = await fetch(twimlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': 'invalid-sig',
      },
      body: new URLSearchParams(params).toString(),
    });
    expect(badResp.status).toBe(403);

    const validSig = computeTwilioSignature(authToken, twimlUrl, params);
    const goodResp = await fetch(twimlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': validSig,
      },
      body: new URLSearchParams(params).toString(),
    });
    expect(goodResp.status).toBe(200);
    expect(await goodResp.text()).toContain('<ConversationRelay');
  });

  it('OPTIONS preflight returns 204 CORS headers', async () => {
    const { baseUrl } = await bootServer();
    const resp = await fetch(`${baseUrl}/api/calls`, { method: 'OPTIONS' });
    expect(resp.status).toBe(204);
    expect(resp.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('GET /api/handoff/:callSid returns 404 when no handoff exists yet', async () => {
    const { baseUrl } = await bootServer();
    const resp = await fetch(`${baseUrl}/api/handoff/CA_MISSING_99`);
    expect(resp.status).toBe(404);
  });

  it('POST /handoff accepts form callback, stores redacted handoff, and returns TwiML Hangup', async () => {
    const { baseUrl } = await bootServer();
    const resp = await fetch(`${baseUrl}/handoff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ CallSid: 'CA_FORM_HANDOFF_1' }).toString(),
    });
    expect(resp.status).toBe(200);
    expect(await resp.text()).toContain('<Hangup/>');

    const getResp = await fetch(`${baseUrl}/api/handoff/CA_FORM_HANDOFF_1`);
    expect(getResp.status).toBe(200);
    const data = (await getResp.json()) as { ok: boolean; handoff: { callSid: string; redactionHash: string } };
    expect(data.ok).toBe(true);
    expect(data.handoff.callSid).toBe('CA_FORM_HANDOFF_1');
    expect(data.handoff.redactionHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('POST /handoff rejects invalid signature when signature validation is active', async () => {
    const { baseUrl } = await bootServer({
      validateSignature: true,
      twilioAuthToken: 'strict-token',
    });
    const resp = await fetch(`${baseUrl}/handoff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ CallSid: 'CA_BLOCKED' }).toString(),
    });
    expect(resp.status).toBe(403);
  });

  it('POST /api/outbound-call validates E.164 input and supports simulated local mode with redacted phone', async () => {
    const { baseUrl } = await bootServer();
    const bad = await fetch(`${baseUrl}/api/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: 'not-a-phone' }),
    });
    expect(bad.status).toBe(400);

    const ok = await fetch(`${baseUrl}/api/outbound-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '+12075550194', operatorBadge: 'CG-OP-4821' }),
    });
    expect(ok.status).toBe(202);
    const body = (await ok.json()) as { ok: boolean; mode: string; toRedacted: string; callSid: string };
    expect(body.ok).toBe(true);
    expect(body.mode).toBe('simulated');
    expect(body.toRedacted).toBe('[REDACTED_PHONE:****94]');
    expect(body.callSid).toContain('CA1912OUT');
  });

  it('returns 404 JSON for unknown routes', async () => {
    const { baseUrl } = await bootServer();
    const resp = await fetch(`${baseUrl}/api/does-not-exist`);
    expect(resp.status).toBe(404);
  });

  it('WS /ws/conversation-relay streams text tokens on setup until last:true', async () => {
    const { wsUrl } = await bootServer();
    const ws = await openWs(wsUrl);
    try {
      const donePromise = collectFramesUntil(
        ws,
        (frames) => frames.some((f) => f.type === 'text' && f.last === true)
      );
      ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_WS_SETUP_1', from: '+12075550194' }));
      const frames = await donePromise;
      const textFrames = frames.filter((f) => f.type === 'text');
      expect(textFrames.length).toBeGreaterThan(8);
      const fullText = textFrames.map((f) => (f.type === 'text' ? f.token : '')).join('');
      expect(fullText).toContain('Cape Marrow Light');
      expect(fullText).toContain('Order Four-One-Eight-Bravo');
    } finally {
      ws.close();
    }
  });

  it('WS /ws/conversation-relay aborts active streaming mid-sentence via real AbortController on interrupt', async () => {
    const { wsUrl, baseUrl } = await bootServer({ tokenDelayMs: 35 });
    const opsWs = await openWs(`${baseUrl.replace('http', 'ws')}/ws/ops-feed`);
    const opsMessages = collectOpsMessages(opsWs);
    const ws = await openWs(wsUrl);

    try {
      const receivedTokens: string[] = [];
      let sawLastTrue = false;

      const gotThreeTokens = new Promise<void>((resolve) => {
        ws.on('message', (raw) => {
          const frame = JSON.parse(raw.toString('utf8')) as RelayOutboundMessage;
          if (frame.type === 'text') {
            receivedTokens.push(frame.token);
            if (frame.last) {
              sawLastTrue = true;
            }
            if (receivedTokens.length === 3) {
              resolve();
            }
          }
        });
      });

      ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_WS_BARGE_1', from: '+12075550194' }));
      await gotThreeTokens;

      const utteranceSoFar = receivedTokens.join('');
      ws.send(
        JSON.stringify({
          type: 'interrupt',
          utteranceUntilInterrupt: utteranceSoFar,
          durationUntilInterruptMs: 120,
        })
      );

      // Wait longer than multiple token intervals to confirm stream truly aborted
      await new Promise((r) => setTimeout(r, 240));

      expect(sawLastTrue).toBe(false);
      expect(receivedTokens.length).toBeLessThan(10);

      await waitForCondition(() => opsMessages.some((m) => m.type === 'barge_in'));
      const bargeMsg = opsMessages.find((m) => m.type === 'barge_in');
      expect(bargeMsg?.type).toBe('barge_in');
      if (bargeMsg && bargeMsg.type === 'barge_in') {
        expect(bargeMsg.event.abortedTokenIndex).toBeGreaterThanOrEqual(3);
        expect(bargeMsg.event.totalTokensPlanned).toBeGreaterThan(bargeMsg.event.abortedTokenIndex);
      }
    } finally {
      ws.close();
      opsWs.close();
    }
  });

  it('WS /ws/conversation-relay handles prompt frames uncovering barometer contradiction', async () => {
    const { wsUrl, baseUrl } = await bootServer({ tokenDelayMs: 4 });
    const opsWs = await openWs(`${baseUrl.replace('http', 'ws')}/ws/ops-feed`);
    const opsMessages = collectOpsMessages(opsWs);
    const ws = await openWs(wsUrl);

    try {
      const setupDone = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_WS_PROMPT_1' }));
      await setupDone;

      const promptDone = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'Check the barometer against 1012 hPa!' }));
      const frames = await promptDone;
      const reply = frames.map((f) => (f.type === 'text' ? f.token : '')).join('');
      expect(reply).toContain('974.2');

      await waitForCondition(() =>
        opsMessages.some((m) => m.type === 'state' && m.state.clues.barometer_mismatch.verified)
      );
    } finally {
      ws.close();
      opsWs.close();
    }
  });

  it('WS /ws/conversation-relay handles DTMF 1, 2, 3 hardware relays and broadcasts ops-feed updates', async () => {
    const { wsUrl, baseUrl } = await bootServer({ tokenDelayMs: 4 });
    const opsWs = await openWs(`${baseUrl.replace('http', 'ws')}/ws/ops-feed`);
    const opsMessages = collectOpsMessages(opsWs);
    const ws = await openWs(wsUrl);

    try {
      let wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_WS_DTMF_1' }));
      await wait;

      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '1' }));
      await wait;

      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '2' }));
      await wait;

      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '3' }));
      await wait;

      await waitForCondition(() =>
        opsMessages.some(
          (m) =>
            m.type === 'state' &&
            m.state.hardware.mantlePrimed &&
            m.state.hardware.foghornSoundedCount === 1 &&
            m.state.clues.barometer_mismatch.verified &&
            m.state.clues.cipher_mismatch.verified
        )
      );
    } finally {
      ws.close();
      opsWs.close();
    }
  });

  it('WS /ws/conversation-relay full winning rescue flow emits end frame with redacted handoff persisted at GET /api/handoff/:callSid', async () => {
    const { wsUrl, baseUrl } = await bootServer({ tokenDelayMs: 3 });
    const ws = await openWs(wsUrl);
    const callSid = 'CA_WS_WIN_1912';

    try {
      let wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(
        JSON.stringify({
          type: 'setup',
          callSid,
          from: '+1-207-555-0194',
          customParameters: { operatorBadge: 'CG-OP-4821', vesselManifest: 'MAN-1912-8841' },
        })
      );
      await wait;

      // Prime backup mantle (DTMF 1)
      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '1' }));
      await wait;

      // Sound foghorn -> uncovers cipher_mismatch (DTMF 2)
      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '2' }));
      await wait;

      // Uncover barometer_mismatch via DTMF 3
      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '3' }));
      await wait;

      // Uncover smuggler_cove via DTMF 3
      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '3' }));
      await wait;

      // Relay Coast Guard Rescue Beacon (DTMF 9)
      const endFramesPromise = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'end'));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '9' }));
      const endFrames = await endFramesPromise;
      const endFrame = endFrames.find((f) => f.type === 'end');
      expect(endFrame?.type).toBe('end');
      if (endFrame && endFrame.type === 'end') {
        expect(endFrame.handoffData).not.toContain('207-555-0194');
        expect(endFrame.handoffData).not.toContain('CG-OP-4821');
        expect(endFrame.handoffData).not.toContain('MAN-1912-8841');
        const parsed = JSON.parse(endFrame.handoffData) as {
          ending: string;
          redactionHash: string;
          investigation: { verifiedClueCount: number; smugglerVessel: string };
        };
        expect(parsed.ending).toBe('SAFE_PASSAGE_SMUGGLERS_EXPOSED');
        expect(parsed.investigation.verifiedClueCount).toBe(3);
        expect(parsed.investigation.smugglerVessel).toBe('Schooner Black Gull');
        expect(parsed.redactionHash).toMatch(/^[0-9a-f]{16}$/);

        const apiResp = await fetch(`${baseUrl}/api/handoff/${callSid}`);
        expect(apiResp.status).toBe(200);
        const apiJson = (await apiResp.json()) as { ok: boolean; handoff: { redactionHash: string } };
        expect(apiJson.handoff.redactionHash).toBe(parsed.redactionHash);
      }
    } finally {
      ws.close();
    }
  });

  it('WS /ws/conversation-relay reaches SAFE_PASSAGE_UNSOLVED when saved without exposing plot', async () => {
    const { wsUrl } = await bootServer({ tokenDelayMs: 3 });
    const ws = await openWs(wsUrl);
    try {
      let wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_WS_UNSOLVED' }));
      await wait;

      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '1' }));
      await wait;

      const endFramesPromise = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'end'));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '9' }));
      const endFrames = await endFramesPromise;
      const endFrame = endFrames.find((f) => f.type === 'end');
      expect(endFrame?.type).toBe('end');
      if (endFrame && endFrame.type === 'end') {
        const parsed = JSON.parse(endFrame.handoffData) as { ending: string; soulsSaved: number };
        expect(parsed.ending).toBe('SAFE_PASSAGE_UNSOLVED');
        expect(parsed.soulsSaved).toBe(142);
      }
    } finally {
      ws.close();
    }
  });

  it('WS /ws/conversation-relay reaches REEF_GROUNDING if operator obeys forged blackout order', async () => {
    const { wsUrl } = await bootServer({ tokenDelayMs: 3 });
    const ws = await openWs(wsUrl);
    try {
      let wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_WS_GROUNDED' }));
      await wait;

      wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'Obey the order and extinguish the lamp now.' }));
      await wait;

      const endFramesPromise = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'end'));
      ws.send(JSON.stringify({ type: 'dtmf', digit: '9' }));
      const endFrames = await endFramesPromise;
      const endFrame = endFrames.find((f) => f.type === 'end');
      expect(endFrame?.type).toBe('end');
      if (endFrame && endFrame.type === 'end') {
        const parsed = JSON.parse(endFrame.handoffData) as { ending: string };
        expect(parsed.ending).toBe('REEF_GROUNDING');
      }
    } finally {
      ws.close();
    }
  });

  it('GET /api/calls lists recorded calls and recent wire frames', async () => {
    const { wsUrl, baseUrl } = await bootServer({ tokenDelayMs: 3 });
    const ws = await openWs(wsUrl);
    try {
      const wait = collectFramesUntil(ws, (f) => f.some((x) => x.type === 'text' && x.last));
      ws.send(JSON.stringify({ type: 'setup', callSid: 'CA_LIST_TEST' }));
      await wait;

      const resp = await fetch(`${baseUrl}/api/calls`);
      expect(resp.status).toBe(200);
      const data = (await resp.json()) as {
        ok: boolean;
        calls: Array<{ callSid: string }>;
        recentWireFrames: Array<{ frameType: string }>;
      };
      expect(data.ok).toBe(true);
      expect(data.calls.some((c) => c.callSid === 'CA_LIST_TEST')).toBe(true);
      expect(data.recentWireFrames.some((w) => w.frameType === 'setup')).toBe(true);
    } finally {
      ws.close();
    }
  });

  it('WS /ws/ops-feed replays latest call state and recent wire frames to newly connected monitors', async () => {
    const { wsUrl, baseUrl } = await bootServer({ tokenDelayMs: 3 });
    const relayWs = await openWs(wsUrl);
    try {
      const wait = collectFramesUntil(relayWs, (f) => f.some((x) => x.type === 'text' && x.last));
      relayWs.send(JSON.stringify({ type: 'setup', callSid: 'CA_REPLAY_OPS' }));
      await wait;

      const opsWs = new WebSocket(`${baseUrl.replace('http', 'ws')}/ws/ops-feed`);
      const received = collectOpsMessages(opsWs);
      await new Promise<void>((resolve, reject) => {
        opsWs.once('open', () => resolve());
        opsWs.once('error', reject);
      });
      try {
        await waitForCondition(() =>
          received.some((m) => m.type === 'state' && m.callSid === 'CA_REPLAY_OPS')
        );
        expect(received.some((m) => m.type === 'wire')).toBe(true);
      } finally {
        opsWs.close();
      }
    } finally {
      relayWs.close();
    }
  });

  it('rejects WebSocket upgrade on unknown path', async () => {
    const { baseUrl } = await bootServer();
    await expect(openWs(`${baseUrl.replace('http', 'ws')}/ws/unknown-endpoint`)).rejects.toThrow();
  });
});
