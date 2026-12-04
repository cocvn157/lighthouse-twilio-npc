import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyDtmf,
  applyInterrupt,
  applySetup,
  applyVoicePrompt,
  createInitialLighthouseState,
  tokenizeForStreaming,
} from '../../shared/lighthouseEngine.js';
import { maskPhoneNumber } from '../../shared/redaction.js';
import { buildConversationRelayTwiML, deriveRelayUrls } from '../../shared/twiml.js';
import type {
  LighthouseState,
  OpsFeedMessage,
  RedactedHandoffPayload,
  RelayOutboundMessage,
  WireFrameRecord,
} from '../../shared/types.js';

export type ConnectionMode = 'detecting' | 'live' | 'offline';

export interface StreamingState {
  active: boolean;
  partialText: string;
  tokenCount: number;
  totalTokensEstimate: number;
}

export interface LighthouseClientApi {
  mode: ConnectionMode;
  connected: boolean;
  state: LighthouseState;
  streaming: StreamingState;
  wireFrames: WireFrameRecord[];
  handoff: RedactedHandoffPayload | null;
  twimlXml: string;
  foghornPulseId: number;
  voiceAudioEnabled: boolean;
  setVoiceAudioEnabled: (enabled: boolean) => void;
  startNewCall: () => void;
  sendPrompt: (text: string) => void;
  triggerBargeIn: () => void;
  sendDtmf: (digit: string) => void;
  switchMode: (target: 'live' | 'offline') => void;
}

function makeWireFrame(
  direction: 'inbound' | 'outbound',
  callSid: string,
  frameType: string,
  payload: Record<string, unknown>
): WireFrameRecord {
  return {
    id: `wf-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    direction,
    timestampIso: new Date().toISOString(),
    callSid,
    frameType,
    payload,
  };
}

function getDefaultBaseUrl(): string {
  if (typeof window === 'undefined') {
    return 'https://lighthouse-1912.onrender.com';
  }
  const { protocol, host } = window.location;
  if (host.includes('github.io')) {
    return 'https://lighthouse-1912.onrender.com';
  }
  return `${protocol}//${host}`;
}

export function useLighthouseClient(): LighthouseClientApi {
  const [mode, setMode] = useState<ConnectionMode>('detecting');
  const [connected, setConnected] = useState(false);
  const [state, setState] = useState<LighthouseState>(() => createInitialLighthouseState());
  const [streaming, setStreaming] = useState<StreamingState>({
    active: false,
    partialText: '',
    tokenCount: 0,
    totalTokensEstimate: 0,
  });
  const [wireFrames, setWireFrames] = useState<WireFrameRecord[]>([]);
  const [handoff, setHandoff] = useState<RedactedHandoffPayload | null>(null);
  const [twimlXml, setTwimlXml] = useState<string>(() => {
    const { wsUrl, handoffActionUrl } = deriveRelayUrls(getDefaultBaseUrl());
    return buildConversationRelayTwiML({
      wsUrl,
      handoffActionUrl,
      customParameters: {
        station: 'CAPE_MARROW_1912',
        scenario: 'SS_HALCYON_STORM_WATCH',
        operatorBadge: 'CG-OP-4821',
        vesselManifest: 'MAN-1912-8841',
      },
    });
  });
  const [foghornPulseId, setFoghornPulseId] = useState(0);
  const [voiceAudioEnabled, setVoiceAudioEnabled] = useState(false);

  const relayWsRef = useRef<WebSocket | null>(null);
  const opsWsRef = useRef<WebSocket | null>(null);
  const offlineAbortRef = useRef<AbortController | null>(null);
  const offlineStateRef = useRef<LighthouseState>(state);
  const streamPartialRef = useRef<string>('');
  const streamTokenCountRef = useRef<number>(0);
  const streamTotalRef = useRef<number>(0);
  const voiceAudioRef = useRef<boolean>(false);

  useEffect(() => {
    voiceAudioRef.current = voiceAudioEnabled;
    if (!voiceAudioEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [voiceAudioEnabled]);

  const speakIfEnabled = useCallback((text: string) => {
    if (!voiceAudioRef.current || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = 1.02;
      utter.pitch = 0.88;
      window.speechSynthesis.speak(utter);
    } catch {
      // Speech synthesis is optional browser enhancement
    }
  }, []);

  const stopSpeechIfActive = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const appendWireFrame = useCallback((frame: WireFrameRecord) => {
    setWireFrames((prev) => [...prev.slice(-49), frame]);
  }, []);

  const cancelOfflineStream = useCallback(() => {
    if (offlineAbortRef.current && !offlineAbortRef.current.signal.aborted) {
      offlineAbortRef.current.abort();
    }
    offlineAbortRef.current = null;
  }, []);

  const streamOfflineReply = useCallback(
    async (
      callSid: string,
      replyText: string,
      interruptible: boolean,
      onFinished?: () => void
    ) => {
      cancelOfflineStream();
      const controller = new AbortController();
      offlineAbortRef.current = controller;

      const tokens = tokenizeForStreaming(replyText);
      streamPartialRef.current = '';
      streamTokenCountRef.current = 0;
      streamTotalRef.current = tokens.length;

      setStreaming({
        active: true,
        partialText: '',
        tokenCount: 0,
        totalTokensEstimate: tokens.length,
      });

      speakIfEnabled(replyText);

      for (let i = 0; i < tokens.length; i += 1) {
        if (controller.signal.aborted) {
          return;
        }
        const token = tokens[i];
        const isLast = i === tokens.length - 1;
        streamPartialRef.current += token;
        streamTokenCountRef.current = i + 1;

        setStreaming({
          active: !isLast,
          partialText: streamPartialRef.current,
          tokenCount: i + 1,
          totalTokensEstimate: tokens.length,
        });

        if (i === 0 || isLast) {
          appendWireFrame(
            makeWireFrame('outbound', callSid, 'text', {
              token: i === 0 ? `${token}...` : token,
              tokenIndex: i + 1,
              totalTokens: tokens.length,
              last: isLast,
              interruptible,
            })
          );
        }

        if (!isLast) {
          const ok = await new Promise<boolean>((resolve) => {
            const timer = window.setTimeout(() => {
              controller.signal.removeEventListener('abort', onAbort);
              resolve(true);
            }, 68);
            const onAbort = () => {
              window.clearTimeout(timer);
              resolve(false);
            };
            controller.signal.addEventListener('abort', onAbort, { once: true });
          });
          if (!ok) {
            return;
          }
        }
      }

      if (offlineAbortRef.current === controller) {
        offlineAbortRef.current = null;
      }

      setStreaming((prev) => ({ ...prev, active: false }));
      if (onFinished) {
        onFinished();
      }
    },
    [appendWireFrame, cancelOfflineStream, speakIfEnabled]
  );

  const startOfflineCall = useCallback(() => {
    cancelOfflineStream();
    stopSpeechIfActive();
    setHandoff(null);
    setWireFrames([]);

    const fresh = createInitialLighthouseState();
    appendWireFrame(
      makeWireFrame('inbound', fresh.callSid, 'setup', {
        callSid: fresh.callSid,
        sessionId: fresh.sessionId,
        fromRedacted: maskPhoneNumber(fresh.callerPhoneRaw).masked,
      })
    );

    const setupResult = applySetup(fresh);
    offlineStateRef.current = setupResult.state;
    setState(setupResult.state);
    setConnected(true);
    void streamOfflineReply(setupResult.state.callSid, setupResult.replyText, setupResult.interruptible);
  }, [appendWireFrame, cancelOfflineStream, stopSpeechIfActive, streamOfflineReply]);

  const closeSockets = useCallback(() => {
    if (relayWsRef.current) {
      try {
        relayWsRef.current.close();
      } catch {
        // ignore
      }
      relayWsRef.current = null;
    }
    if (opsWsRef.current) {
      try {
        opsWsRef.current.close();
      } catch {
        // ignore
      }
      opsWsRef.current = null;
    }
  }, []);

  const startLiveCall = useCallback(() => {
    closeSockets();
    cancelOfflineStream();
    stopSpeechIfActive();
    setHandoff(null);
    setWireFrames([]);
    streamPartialRef.current = '';
    streamTokenCountRef.current = 0;
    streamTotalRef.current = 0;
    setStreaming({ active: false, partialText: '', tokenCount: 0, totalTokensEstimate: 0 });

    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const opsWs = new WebSocket(`${wsProto}//${host}/ws/ops-feed`);
    const relayWs = new WebSocket(`${wsProto}//${host}/ws/conversation-relay`);

    opsWsRef.current = opsWs;
    relayWsRef.current = relayWs;

    opsWs.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as OpsFeedMessage;
        if (msg.type === 'state') {
          setState(msg.state);
        } else if (msg.type === 'wire') {
          appendWireFrame(msg.frame);
        } else if (msg.type === 'handoff') {
          setHandoff(msg.handoff);
        }
      } catch {
        // ignore malformed ops frame
      }
    };

    relayWs.onopen = () => {
      setConnected(true);
      const callSid = `CA1912${Math.random().toString(16).slice(2, 12).toUpperCase()}`;
      const sessionId = `VX1912${Math.random().toString(16).slice(2, 12).toUpperCase()}`;
      relayWs.send(
        JSON.stringify({
          type: 'setup',
          callSid,
          sessionId,
          from: '+1-207-555-0194',
          to: '+1-207-555-1912',
          customParameters: {
            station: 'CAPE_MARROW_1912',
            operatorBadge: 'CG-OP-4821',
            vesselManifest: 'MAN-1912-8841',
          },
        })
      );
    };

    relayWs.onmessage = (ev) => {
      try {
        const frame = JSON.parse(String(ev.data)) as RelayOutboundMessage;
        if (frame.type === 'text') {
          if (streamTokenCountRef.current === 0) {
            streamPartialRef.current = frame.token;
          } else {
            streamPartialRef.current += frame.token;
          }
          streamTokenCountRef.current += 1;
          const isActive = !frame.last;
          setStreaming({
            active: isActive,
            partialText: streamPartialRef.current,
            tokenCount: streamTokenCountRef.current,
            totalTokensEstimate: Math.max(streamTokenCountRef.current + (isActive ? 6 : 0), streamTokenCountRef.current),
          });
          if (frame.last) {
            speakIfEnabled(streamPartialRef.current);
            streamTokenCountRef.current = 0;
          }
        } else if (frame.type === 'end') {
          setStreaming((prev) => ({ ...prev, active: false }));
          try {
            const parsedHandoff = JSON.parse(frame.handoffData) as RedactedHandoffPayload;
            setHandoff(parsedHandoff);
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      }
    };

    relayWs.onclose = () => {
      setConnected(false);
    };
  }, [appendWireFrame, cancelOfflineStream, closeSockets, speakIfEnabled, stopSpeechIfActive]);

  useEffect(() => {
    let cancelled = false;

    async function detectBackend() {
      const host = window.location.hostname;
      const isStaticHost = host.includes('github.io') || window.location.protocol === 'file:';
      if (isStaticHost) {
        if (!cancelled) {
          setMode('offline');
          startOfflineCall();
        }
        return;
      }

      try {
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), 1600);
        const resp = await fetch('/health', { signal: ctrl.signal });
        window.clearTimeout(timer);
        if (!cancelled && resp.ok) {
          const data = (await resp.json()) as { ok?: boolean; service?: string };
          if (data.ok && data.service === 'lighthouse-1912') {
            try {
              const twimlResp = await fetch('/twiml');
              if (twimlResp.ok) {
                const xml = await twimlResp.text();
                if (!cancelled) {
                  setTwimlXml(xml);
                }
              }
            } catch {
              // keep generated TwiML
            }
            if (!cancelled) {
              setMode('live');
              startLiveCall();
              return;
            }
          }
        }
      } catch {
        // Fallback seamlessly to offline simulator
      }

      if (!cancelled) {
        setMode('offline');
        startOfflineCall();
      }
    }

    void detectBackend();

    return () => {
      cancelled = true;
      closeSockets();
      cancelOfflineStream();
      stopSpeechIfActive();
    };
  }, [cancelOfflineStream, closeSockets, startLiveCall, startOfflineCall, stopSpeechIfActive]);

  const startNewCall = useCallback(() => {
    if (mode === 'live') {
      startLiveCall();
    } else {
      startOfflineCall();
    }
  }, [mode, startLiveCall, startOfflineCall]);

  const sendPrompt = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      stopSpeechIfActive();

      if (mode === 'live' && relayWsRef.current && relayWsRef.current.readyState === WebSocket.OPEN) {
        streamPartialRef.current = '';
        streamTokenCountRef.current = 0;
        relayWsRef.current.send(
          JSON.stringify({
            type: 'prompt',
            voicePrompt: clean,
            lang: 'en-US',
            last: true,
          })
        );
        return;
      }

      cancelOfflineStream();
      const current = offlineStateRef.current;
      appendWireFrame(
        makeWireFrame('inbound', current.callSid, 'prompt', {
          voicePrompt: clean,
          lang: 'en-US',
        })
      );
      const result = applyVoicePrompt(current, clean);
      offlineStateRef.current = result.state;
      setState(result.state);
      void streamOfflineReply(result.state.callSid, result.replyText, result.interruptible);
    },
    [appendWireFrame, cancelOfflineStream, mode, stopSpeechIfActive, streamOfflineReply]
  );

  const triggerBargeIn = useCallback(() => {
    stopSpeechIfActive();
    const utterance = streamPartialRef.current.trim();
    const abortedAt = streamTokenCountRef.current;
    const totalPlanned = Math.max(streamTotalRef.current, abortedAt);

    if (mode === 'live' && relayWsRef.current && relayWsRef.current.readyState === WebSocket.OPEN) {
      relayWsRef.current.send(
        JSON.stringify({
          type: 'interrupt',
          utteranceUntilInterrupt: utterance || 'Keeper Ward interrupted mid-sentence',
          durationUntilInterruptMs: Math.max(200, abortedAt * 65),
        })
      );
      streamTokenCountRef.current = 0;
      setStreaming((prev) => ({ ...prev, active: false }));
      return;
    }

    cancelOfflineStream();
    const current = offlineStateRef.current;
    appendWireFrame(
      makeWireFrame('inbound', current.callSid, 'interrupt', {
        utteranceUntilInterrupt: (utterance || 'Keeper Ward interrupted mid-sentence').slice(0, 120),
        abortedAtToken: abortedAt,
        totalTokensPlanned: totalPlanned,
      })
    );
    const updated = applyInterrupt(
      current,
      utterance || 'Keeper Ward interrupted mid-sentence',
      abortedAt,
      totalPlanned
    );
    offlineStateRef.current = updated;
    setState(updated);
    streamTokenCountRef.current = 0;
    setStreaming((prev) => ({ ...prev, active: false }));
  }, [appendWireFrame, cancelOfflineStream, mode, stopSpeechIfActive]);

  const sendDtmf = useCallback(
    (digit: string) => {
      const clean = digit.trim().slice(0, 1);
      if (!clean) return;
      stopSpeechIfActive();
      if (clean === '2') {
        setFoghornPulseId((n) => n + 1);
      }

      if (mode === 'live' && relayWsRef.current && relayWsRef.current.readyState === WebSocket.OPEN) {
        streamPartialRef.current = '';
        streamTokenCountRef.current = 0;
        relayWsRef.current.send(JSON.stringify({ type: 'dtmf', digit: clean }));
        return;
      }

      cancelOfflineStream();
      const current = offlineStateRef.current;
      appendWireFrame(makeWireFrame('inbound', current.callSid, 'dtmf', { digit: clean }));
      const result = applyDtmf(current, clean);
      offlineStateRef.current = result.state;
      setState(result.state);

      if (result.shouldEnd && result.handoff) {
        const finalHandoff = result.handoff;
        void streamOfflineReply(result.state.callSid, result.replyText, false, () => {
          setHandoff(finalHandoff);
          appendWireFrame(
            makeWireFrame('outbound', result.state.callSid, 'end', {
              handoffData: JSON.stringify(finalHandoff),
            })
          );
        });
      } else {
        void streamOfflineReply(result.state.callSid, result.replyText, result.interruptible);
      }
    },
    [appendWireFrame, cancelOfflineStream, mode, stopSpeechIfActive, streamOfflineReply]
  );

  const switchMode = useCallback(
    (target: 'live' | 'offline') => {
      if (target === 'offline') {
        closeSockets();
        setMode('offline');
        startOfflineCall();
      } else {
        setMode('live');
        startLiveCall();
      }
    },
    [closeSockets, startLiveCall, startOfflineCall]
  );

  return {
    mode,
    connected,
    state,
    streaming,
    wireFrames,
    handoff,
    twimlXml,
    foghornPulseId,
    voiceAudioEnabled,
    setVoiceAudioEnabled,
    startNewCall,
    sendPrompt,
    triggerBargeIn,
    sendDtmf,
    switchMode,
  };
}
