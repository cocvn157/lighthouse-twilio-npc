import React, { useEffect, useRef, useState } from 'react';
import { Mic, Send, Slash, Volume2, VolumeX } from 'lucide-react';
import type { LighthouseState } from '../../shared/types.js';
import type { StreamingState } from '../hooks/useLighthouseClient.js';

interface VoiceConsoleProps {
  state: LighthouseState;
  streaming: StreamingState;
  voiceAudioEnabled: boolean;
  onToggleVoiceAudio: () => void;
  onSendPrompt: (text: string) => void;
  onBargeIn: () => void;
}

const QUICK_PROMPTS = [
  {
    label: 'Check barometer vs Order 418-B',
    prompt: 'Hold on Elias, check your barometer reading against Order 418-B right now.',
  },
  {
    label: 'Verify cipher TH-09 and bearing',
    prompt: 'Check the Admiralty cipher prefix TH-09 and SS Halcyon true compass bearing.',
  },
  {
    label: 'Inspect Marrow Cove at 23:50',
    prompt: 'Look down into Marrow Cove for a smuggler green shutter-lamp at 23:50 slack tide.',
  },
  {
    label: 'Read Order 418-B verbatim',
    prompt: 'Read Admiralty Signal Order 418-B verbatim from the ledger.',
  },
];

export const VoiceConsole: React.FC<VoiceConsoleProps> = ({
  state,
  streaming,
  voiceAudioEnabled,
  onToggleVoiceAudio,
  onSendPrompt,
  onBargeIn,
}) => {
  const [inputText, setInputText] = useState('');
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (transcriptEndRef.current) {
      transcriptEndRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [state.transcript.length, streaming.partialText]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || state.ended) return;
    onSendPrompt(inputText);
    setInputText('');
  };

  return (
    <section className="panel" aria-label="Voice relay console">
      <div className="panel-header">
        <div className="panel-title-group">
          <Mic size={16} strokeWidth={1.5} color="#A9B7C7" />
          <h2 className="panel-title">Keeper Elias Ward · Voice relay</h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onToggleVoiceAudio}
            aria-pressed={voiceAudioEnabled}
            style={{ height: 30, padding: '0 10px', fontSize: 12 }}
          >
            {voiceAudioEnabled ? (
              <Volume2 size={16} strokeWidth={1.5} color="#A9B7C7" />
            ) : (
              <VolumeX size={16} strokeWidth={1.5} color="#76889E" />
            )}
            <span>{voiceAudioEnabled ? 'Audio on' : 'Audio muted'}</span>
          </button>
          <button
            type="button"
            className={`btn ${streaming.active ? 'btn-amber' : ''}`}
            disabled={!streaming.active || state.ended}
            onClick={onBargeIn}
            data-testid="barge-in-btn"
            style={{ height: 30, padding: '0 10px', fontSize: 12 }}
          >
            <Slash size={16} strokeWidth={1.5} />
            <span>Barge in</span>
            <span className="keycap">ESC</span>
          </button>
        </div>
      </div>

      <div className="panel-body">
        <div className={`stream-live-box ${streaming.active ? 'active' : ''}`} data-testid="stream-box">
          <div className="stream-live-header" style={{ marginBottom: streaming.active ? 6 : 0 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span
                className={`status-dot ${streaming.active ? 'offline' : state.ended ? 'critical' : 'live'}`}
              />
              <span>
                {streaming.active
                  ? 'Keeper Ward speaking — press ESC to barge in'
                  : state.ended
                    ? 'Relay closed · Coast Guard handoff transmitted'
                    : 'Channel open · awaiting shore operator'}
              </span>
            </span>
            <span className="mono">
              {streaming.active
                ? `Tokens ${streaming.tokenCount}/${streaming.totalTokensEstimate}`
                : `Barge-ins ${state.bargeInCount}`}
            </span>
          </div>
          {streaming.active && (
            <p className="stream-live-text" data-testid="stream-text">
              {streaming.partialText}
            </p>
          )}
        </div>

        <div className="transcript-list" aria-live="polite" data-testid="transcript-list">
          {state.transcript.map((entry) => (
            <div
              key={entry.id}
              className={`transcript-row ${entry.speaker} ${entry.interrupted ? 'interrupted' : ''}`}
            >
              <div className="transcript-meta">
                <span className="transcript-speaker">
                  {entry.speaker === 'operator'
                    ? 'Shore operator'
                    : entry.speaker === 'keeper'
                      ? 'Keeper Elias Ward'
                      : 'Relay telegraph'}
                </span>
                <span className="mono">
                  Turn {entry.turn}
                  {entry.dtmfDigit ? ` · DTMF ${entry.dtmfDigit}` : ''}
                  {entry.interrupted ? ' · Aborted' : ''}
                </span>
              </div>
              <p className="transcript-text">{entry.text}</p>
            </div>
          ))}
          <div ref={transcriptEndRef} />
        </div>

        <div className="quick-prompts">
          {QUICK_PROMPTS.map((item, idx) => (
            <button
              key={item.label}
              type="button"
              className="prompt-chip"
              disabled={state.ended}
              onClick={() => onSendPrompt(item.prompt)}
              data-testid={`quick-prompt-${idx}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <form className="prompt-form" onSubmit={handleSubmit}>
          <input
            type="text"
            className="prompt-input"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Speak over shore wireless to Keeper Ward"
            disabled={state.ended}
            aria-label="Shore wireless voice prompt"
            data-testid="prompt-input"
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={state.ended || !inputText.trim()}
            data-testid="send-prompt-btn"
          >
            <Send size={16} strokeWidth={1.5} />
            <span>Transmit</span>
          </button>
        </form>
      </div>
    </section>
  );
};
