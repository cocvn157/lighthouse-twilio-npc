import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  applyDtmf,
  applyInterrupt,
  applySetup,
  applyVoicePrompt,
  createInitialLighthouseState,
  evaluateEnding,
} from '../shared/lighthouseEngine.js';
import { buildRedactedHandoff, maskPhoneNumber } from '../shared/redaction.js';
import { buildConversationRelayTwiML, deriveRelayUrls } from '../shared/twiml.js';
import type {
  LighthouseState,
  OpsFeedMessage,
  RedactedHandoffPayload,
  RelayInboundMessage,
  RelayOutboundMessage,
  WireFrameRecord,
} from '../shared/types.js';
import { LighthouseCallStore } from './callStore.js';
import { streamNpcUtterance } from './llmAdapter.js';
import { verifyTwilioSignature } from './twilioSignature.js';

export interface LighthouseServerConfig {
  port?: number;
  host?: string;
  publicBaseUrl?: string;
  twilioAccountSid?: string;
  twilioAuthToken?: string;
  twilioPhoneNumber?: string;
  validateSignature?: boolean;
  tokenDelayMs?: number;
  staticDir?: string;
}

export interface LighthouseServerHandle {
  httpServer: http.Server;
  wssRelay: WebSocketServer;
  wssOps: WebSocketServer;
  store: LighthouseCallStore;
  listen: (port?: number, host?: string) => Promise<{ port: number; host: string; baseUrl: string; wsUrl: string }>;
  close: () => Promise<void>;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function readRawBody(req: http.IncomingMessage, maxBytes = 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseFormParams(rawBody: string): Record<string, string> {
  const params: Record<string, string> = {};
  const sp = new URLSearchParams(rawBody);
  for (const [k, v] of sp.entries()) {
    params[k] = v;
  }
  return params;
}

function getEffectiveBaseUrl(req: http.IncomingMessage, configuredBase?: string): string {
  if (configuredBase && configuredBase.trim()) {
    return configuredBase.trim().replace(/\/+$/, '');
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.length > 0
      ? protoHeader.split(',')[0].trim()
      : 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || '127.0.0.1:8787';
  const cleanHost = Array.isArray(host) ? host[0] : host;
  return `${proto}://${cleanHost}`;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Twilio-Signature',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function sendXml(res: http.ServerResponse, status: number, xml: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/xml; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(xml);
}

export function createLighthouseServer(config: LighthouseServerConfig = {}): LighthouseServerHandle {
  const store = new LighthouseCallStore();
  const startedAt = Date.now();
  const tokenDelayMs = config.tokenDelayMs ?? 38;
  const validateSignature = config.validateSignature ?? false;
  const twilioAuthToken = config.twilioAuthToken ?? '';
  const staticDir = config.staticDir ?? path.resolve(process.cwd(), 'dist', 'web');

  const wssRelay = new WebSocketServer({ noServer: true });
  const wssOps = new WebSocketServer({ noServer: true });

  function broadcastOps(msg: OpsFeedMessage): void {
    const encoded = JSON.stringify(msg);
    for (const client of wssOps.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(encoded);
      }
    }
  }

  function recordAndBroadcastWire(
    direction: 'inbound' | 'outbound',
    callSid: string,
    frameType: string,
    payload: Record<string, unknown>
  ): void {
    const frame: WireFrameRecord = {
      id: `wf-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
      direction,
      timestampIso: new Date().toISOString(),
      callSid,
      frameType,
      payload,
    };
    store.recordWireFrame(frame);
    broadcastOps({ type: 'wire', frame });
  }

  function tryServeStatic(reqPath: string, res: http.ServerResponse): boolean {
    if (!fs.existsSync(staticDir)) {
      return false;
    }
    const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const candidate = path.resolve(staticDir, safeRel);
    if (!candidate.startsWith(path.resolve(staticDir))) {
      return false;
    }

    let fileToServe = candidate;
    if (!fs.existsSync(fileToServe) || fs.statSync(fileToServe).isDirectory()) {
      const indexFallback = path.resolve(staticDir, 'index.html');
      if (!fs.existsSync(indexFallback)) {
        return false;
      }
      fileToServe = indexFallback;
    }

    const ext = path.extname(fileToServe).toLowerCase();
    const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
    const content = fs.readFileSync(fileToServe);
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    res.end(content);
    return true;
  }

  const httpServer = http.createServer(async (req, res) => {
    try {
      const method = (req.method ?? 'GET').toUpperCase();
      const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = parsedUrl.pathname;

      if (method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Twilio-Signature',
        });
        res.end();
        return;
      }

      if (pathname === '/health' && method === 'GET') {
        const calls = store.listCalls();
        sendJson(res, 200, {
          ok: true,
          service: 'lighthouse-1912',
          station: 'CAPE_MARROW_1912',
          activeCalls: calls.filter((c) => c.active).length,
          totalCalls: calls.length,
          storedHandoffs: calls.filter((c) => c.hasHandoff).length,
          signatureValidation: validateSignature,
          uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        });
        return;
      }

      if (pathname === '/twiml' && (method === 'GET' || method === 'POST')) {
        const rawBody = method === 'POST' ? await readRawBody(req) : '';
        const formParams = method === 'POST' ? parseFormParams(rawBody) : {};
        const baseUrl = getEffectiveBaseUrl(req, config.publicBaseUrl);
        const fullRequestUrl = `${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`;

        if (validateSignature && twilioAuthToken) {
          const sigHeader = req.headers['x-twilio-signature'];
          const sig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
          const valid = verifyTwilioSignature(
            twilioAuthToken,
            sig,
            fullRequestUrl,
            method === 'POST' ? formParams : {}
          );
          if (!valid) {
            sendJson(res, 403, { ok: false, error: 'Invalid X-Twilio-Signature' });
            return;
          }
        }

        const { wsUrl, handoffActionUrl } = deriveRelayUrls(baseUrl);
        const xml = buildConversationRelayTwiML({
          wsUrl,
          handoffActionUrl,
          customParameters: {
            station: 'CAPE_MARROW_1912',
            scenario: 'SS_HALCYON_STORM_WATCH',
            operatorBadge: formParams.OperatorBadge ?? parsedUrl.searchParams.get('operatorBadge') ?? 'CG-OP-4821',
            vesselManifest: formParams.VesselManifest ?? parsedUrl.searchParams.get('vesselManifest') ?? 'MAN-1912-8841',
          },
        });
        sendXml(res, 200, xml);
        return;
      }

      if (pathname === '/handoff' && method === 'POST') {
        const rawBody = await readRawBody(req);
        const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
        const isJson = contentType.includes('application/json');
        const formParams = isJson ? {} : parseFormParams(rawBody);
        const baseUrl = getEffectiveBaseUrl(req, config.publicBaseUrl);
        const fullRequestUrl = `${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`;

        if (validateSignature && twilioAuthToken) {
          const sigHeader = req.headers['x-twilio-signature'];
          const sig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
          const valid = verifyTwilioSignature(twilioAuthToken, sig, fullRequestUrl, formParams);
          if (!valid) {
            sendJson(res, 403, { ok: false, error: 'Invalid X-Twilio-Signature' });
            return;
          }
        }

        let callSid = formParams.CallSid ?? '';
        let handoffDataRaw = formParams.HandoffData ?? '';

        if (isJson && rawBody.trim()) {
          const parsed = JSON.parse(rawBody) as { callSid?: string; CallSid?: string; handoffData?: unknown; HandoffData?: unknown };
          callSid = parsed.callSid ?? parsed.CallSid ?? callSid;
          const hd = parsed.handoffData ?? parsed.HandoffData;
          handoffDataRaw = typeof hd === 'string' ? hd : hd ? JSON.stringify(hd) : '';
        }

        let handoff: RedactedHandoffPayload | undefined;
        if (handoffDataRaw) {
          try {
            const parsedHandoff = JSON.parse(handoffDataRaw) as RedactedHandoffPayload;
            if (parsedHandoff && parsedHandoff.redactionHash && parsedHandoff.callSid) {
              handoff = parsedHandoff;
              callSid = parsedHandoff.callSid;
            }
          } catch {
            // Fall through to synthesizing from stored state
          }
        }

        if (!handoff && callSid) {
          const existing = store.getHandoff(callSid);
          if (existing) {
            handoff = existing;
          } else {
            const existingState = store.getState(callSid) ?? createInitialLighthouseState({ callSid });
            const ending = existingState.ending ?? evaluateEnding(existingState);
            handoff = buildRedactedHandoff(existingState, ending);
          }
        }

        if (!handoff) {
          const fallbackState = createInitialLighthouseState({
            callSid: callSid || `CA1912HANDOFF${Date.now().toString(16).toUpperCase()}`,
          });
          handoff = buildRedactedHandoff(fallbackState, evaluateEnding(fallbackState));
        }

        store.saveHandoff(handoff);
        broadcastOps({ type: 'handoff', callSid: handoff.callSid, handoff });

        const accept = String(req.headers.accept ?? '').toLowerCase();
        if (accept.includes('application/json') || isJson) {
          sendJson(res, 200, { ok: true, handoff });
        } else {
          sendXml(res, 200, '<?xml version="1.0" encoding="UTF-8"?>\n<Response><Hangup/></Response>');
        }
        return;
      }

      if (pathname.startsWith('/api/handoff/') && method === 'GET') {
        const callSid = decodeURIComponent(pathname.slice('/api/handoff/'.length));
        const handoff = store.getHandoff(callSid);
        if (!handoff) {
          sendJson(res, 404, { ok: false, error: `Handoff not found for ${callSid}` });
          return;
        }
        sendJson(res, 200, { ok: true, handoff });
        return;
      }

      if (pathname === '/api/calls' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          calls: store.listCalls(),
          recentWireFrames: store.getRecentWireFrames(40),
        });
        return;
      }

      if (pathname === '/api/outbound-call' && method === 'POST') {
        const rawBody = await readRawBody(req);
        let parsed: { to?: string; operatorBadge?: string; vesselManifest?: string } = {};
        try {
          parsed = rawBody.trim() ? (JSON.parse(rawBody) as typeof parsed) : {};
        } catch {
          sendJson(res, 400, { ok: false, error: 'Invalid JSON request body' });
          return;
        }

        const to = (parsed.to ?? '').trim();
        if (!/^\+?[1-9]\d{6,14}$/.test(to.replace(/[\s()-]/g, ''))) {
          sendJson(res, 400, { ok: false, error: 'Valid E.164 destination phone number is required' });
          return;
        }

        const baseUrl = getEffectiveBaseUrl(req, config.publicBaseUrl);
        const twimlUrl = `${baseUrl}/twiml`;

        if (
          config.twilioAccountSid &&
          config.twilioAuthToken &&
          config.twilioPhoneNumber &&
          config.publicBaseUrl
        ) {
          const auth = Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString('base64');
          const form = new URLSearchParams({
            To: to,
            From: config.twilioPhoneNumber,
            Url: twimlUrl,
            Method: 'POST',
          });
          const resp = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.twilioAccountSid)}/Calls.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${auth}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: form.toString(),
            }
          );
          const data = (await resp.json()) as { sid?: string; status?: string; message?: string };
          if (!resp.ok) {
            sendJson(res, resp.status, { ok: false, error: data.message ?? 'Twilio API error' });
            return;
          }
          sendJson(res, 201, {
            ok: true,
            mode: 'twilio_live',
            callSid: data.sid,
            status: data.status,
            toRedacted: maskPhoneNumber(to).masked,
            twimlUrl,
          });
          return;
        }

        const simCallSid = `CA1912OUT${Date.now().toString(16).toUpperCase()}`;
        const simState = createInitialLighthouseState({
          callSid: simCallSid,
          callerPhoneRaw: to,
          operatorBadgeRaw: parsed.operatorBadge ?? 'CG-OP-4821',
          vesselManifestRaw: parsed.vesselManifest ?? 'MAN-1912-8841',
        });
        store.upsertState(simState);
        broadcastOps({ type: 'state', callSid: simState.callSid, state: simState });

        sendJson(res, 202, {
          ok: true,
          mode: 'simulated',
          callSid: simCallSid,
          toRedacted: maskPhoneNumber(to).masked,
          twimlUrl,
          note: 'TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN not configured; registered local simulation session.',
        });
        return;
      }

      if (
        method === 'GET' &&
        !pathname.startsWith('/api/') &&
        !pathname.startsWith('/ws/') &&
        tryServeStatic(pathname, res)
      ) {
        return;
      }

      sendJson(res, 404, { ok: false, error: `Route not found: ${pathname}` });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal server error';
      sendJson(res, 500, { ok: false, error: message });
    }
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (parsedUrl.pathname === '/ws/conversation-relay') {
      wssRelay.handleUpgrade(req, socket, head, (ws) => {
        wssRelay.emit('connection', ws, req);
      });
    } else if (parsedUrl.pathname === '/ws/ops-feed') {
      wssOps.handleUpgrade(req, socket, head, (ws) => {
        wssOps.emit('connection', ws, req);
      });
    } else {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
    }
  });

  wssOps.on('connection', (ws) => {
    const calls = store.listCalls();
    if (calls.length > 0) {
      const latest = store.getState(calls[0].callSid);
      if (latest && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'state', callSid: latest.callSid, state: latest } satisfies OpsFeedMessage));
      }
      const handoff = store.getHandoff(calls[0].callSid);
      if (handoff && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'handoff', callSid: handoff.callSid, handoff } satisfies OpsFeedMessage));
      }
    }
    for (const frame of store.getRecentWireFrames(20)) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'wire', frame } satisfies OpsFeedMessage));
      }
    }
  });

  wssRelay.on('connection', (ws) => {
    let state: LighthouseState = createInitialLighthouseState();
    let activeAbort: AbortController | null = null;
    let activeStreamMeta: { sentTokens: number; totalTokens: number; emittedText: string } = {
      sentTokens: 0,
      totalTokens: 0,
      emittedText: '',
    };

    const sendRelayFrame = (frame: RelayOutboundMessage) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(frame));
        if (frame.type !== 'text' || frame.last) {
          recordAndBroadcastWire('outbound', state.callSid, frame.type, {
            ...frame,
            ...(frame.type === 'text' ? { streamedTokens: activeStreamMeta.sentTokens + 1 } : {}),
          });
        }
      }
    };

    const cancelActiveStream = () => {
      if (activeAbort && !activeAbort.signal.aborted) {
        activeAbort.abort();
      }
      activeAbort = null;
    };

    const runStreamedReply = async (
      replyText: string,
      interruptible: boolean,
      onComplete?: () => void
    ) => {
      cancelActiveStream();
      const controller = new AbortController();
      activeAbort = controller;
      activeStreamMeta = { sentTokens: 0, totalTokens: 0, emittedText: '' };

      const outcome = await streamNpcUtterance(replyText, {
        signal: controller.signal,
        tokenDelayMs,
        onToken: (token, index, total, isLast) => {
          activeStreamMeta = {
            sentTokens: index + 1,
            totalTokens: total,
            emittedText: activeStreamMeta.emittedText + token,
          };
          if (ws.readyState === WebSocket.OPEN) {
            const frame: RelayOutboundMessage = {
              type: 'text',
              token,
              last: isLast,
              interruptible,
            };
            ws.send(JSON.stringify(frame));
            if (index === 0 || isLast) {
              recordAndBroadcastWire('outbound', state.callSid, 'text', {
                token: index === 0 ? `${token}...` : token,
                tokenIndex: index + 1,
                totalTokens: total,
                last: isLast,
                interruptible,
              });
            }
          }
        },
      });

      if (activeAbort === controller) {
        activeAbort = null;
      }

      if (!outcome.aborted && onComplete) {
        onComplete();
      }
    };

    ws.on('message', (rawData) => {
      let msg: RelayInboundMessage;
      try {
        msg = JSON.parse(rawData.toString('utf8')) as RelayInboundMessage;
      } catch {
        return;
      }

      if (msg.type === 'setup') {
        cancelActiveStream();
        const custom = msg.customParameters ?? {};
        state = createInitialLighthouseState({
          callSid: msg.callSid || state.callSid,
          sessionId: msg.sessionId || state.sessionId,
          callerPhoneRaw: msg.from || '+1-207-555-0194',
          operatorBadgeRaw: custom.operatorBadge || 'CG-OP-4821',
          vesselManifestRaw: custom.vesselManifest || 'MAN-1912-8841',
        });

        recordAndBroadcastWire('inbound', state.callSid, 'setup', {
          callSid: state.callSid,
          sessionId: state.sessionId,
          fromRedacted: maskPhoneNumber(state.callerPhoneRaw).masked,
        });

        const result = applySetup(state);
        state = result.state;
        store.upsertState(state);
        broadcastOps({ type: 'state', callSid: state.callSid, state });

        void runStreamedReply(result.replyText, result.interruptible);
        return;
      }

      if (msg.type === 'interrupt') {
        const snapshot = { ...activeStreamMeta };
        cancelActiveStream();
        const utterance =
          msg.utteranceUntilInterrupt && msg.utteranceUntilInterrupt.trim().length > 0
            ? msg.utteranceUntilInterrupt
            : snapshot.emittedText || 'Keeper Ward interrupted mid-stream';

        recordAndBroadcastWire('inbound', state.callSid, 'interrupt', {
          utteranceUntilInterrupt: utterance.slice(0, 120),
          abortedAtToken: snapshot.sentTokens,
          totalTokensPlanned: snapshot.totalTokens,
        });

        state = applyInterrupt(
          state,
          utterance,
          snapshot.sentTokens,
          Math.max(snapshot.totalTokens, snapshot.sentTokens)
        );
        store.upsertState(state);
        if (state.lastBargeIn) {
          broadcastOps({ type: 'barge_in', callSid: state.callSid, event: state.lastBargeIn });
        }
        broadcastOps({ type: 'state', callSid: state.callSid, state });
        return;
      }

      if (msg.type === 'prompt') {
        cancelActiveStream();
        recordAndBroadcastWire('inbound', state.callSid, 'prompt', {
          voicePrompt: msg.voicePrompt,
          lang: msg.lang ?? 'en-US',
        });

        const result = applyVoicePrompt(state, msg.voicePrompt ?? '');
        state = result.state;
        store.upsertState(state);
        broadcastOps({ type: 'state', callSid: state.callSid, state });

        void runStreamedReply(result.replyText, result.interruptible);
        return;
      }

      if (msg.type === 'dtmf') {
        cancelActiveStream();
        const digit = String(msg.digit ?? '').slice(0, 1);
        recordAndBroadcastWire('inbound', state.callSid, 'dtmf', { digit });

        const result = applyDtmf(state, digit);
        state = result.state;
        store.upsertState(state);
        broadcastOps({ type: 'state', callSid: state.callSid, state });

        if (result.shouldEnd && result.handoff) {
          const finalHandoff = result.handoff;
          store.saveHandoff(finalHandoff);
          broadcastOps({ type: 'handoff', callSid: state.callSid, handoff: finalHandoff });

          void runStreamedReply(result.replyText, false, () => {
            sendRelayFrame({
              type: 'end',
              handoffData: JSON.stringify(finalHandoff),
            });
          });
        } else {
          void runStreamedReply(result.replyText, result.interruptible);
        }
      }
    });

    ws.on('close', () => {
      cancelActiveStream();
    });
  });

  return {
    httpServer,
    wssRelay,
    wssOps,
    store,
    listen: (port = config.port ?? 8787, host = config.host ?? '127.0.0.1') =>
      new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          httpServer.off('error', reject);
          const addr = httpServer.address();
          const boundPort = typeof addr === 'object' && addr ? addr.port : port;
          const baseUrl = `http://${host}:${boundPort}`;
          resolve({
            port: boundPort,
            host,
            baseUrl,
            wsUrl: `ws://${host}:${boundPort}/ws/conversation-relay`,
          });
        });
      }),
    close: async () => {
      for (const ws of wssRelay.clients) {
        ws.terminate();
      }
      for (const ws of wssOps.clients) {
        ws.terminate();
      }
      await new Promise<void>((resolve) => {
        wssRelay.close(() => {
          wssOps.close(() => {
            httpServer.close(() => resolve());
          });
        });
      });
    },
  };
}
