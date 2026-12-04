import React from 'react';
import { Flame, Radio, ShieldAlert, Volume2 } from 'lucide-react';
import { getVerifiedClueIds } from '../../shared/lighthouseEngine.js';
import type { LighthouseState } from '../../shared/types.js';

interface TelegraphKeypadProps {
  state: LighthouseState;
  onSendDtmf: (digit: string) => void;
}

export const TelegraphKeypad: React.FC<TelegraphKeypadProps> = ({ state, onSendDtmf }) => {
  const verifiedCount = getVerifiedClueIds(state).length;

  return (
    <section className="panel" aria-label="DTMF lighthouse telegraph relays">
      <div className="panel-header">
        <div className="panel-title-group">
          <Radio size={16} strokeWidth={1.5} color="#A9B7C7" />
          <h2 className="panel-title">Brass telegraph DTMF relays</h2>
        </div>
        <span className="panel-subtitle mono">Keys 1, 2, 3, 9</span>
      </div>
      <div className="panel-body">
        <div className="telegraph-grid">
          <button
            type="button"
            className={`telegraph-btn ${state.hardware.mantlePrimed ? 'engaged' : ''}`}
            disabled={state.ended}
            onClick={() => onSendDtmf('1')}
            data-testid="dtmf-1"
          >
            <div className="telegraph-top">
              <div className="telegraph-key-group">
                <span className="keycap">1</span>
                <Flame size={16} strokeWidth={1.5} color="#A9B7C7" />
                <span className="telegraph-name">Prime backup mantle</span>
              </div>
              <span className={`telegraph-status mono ${state.hardware.mantlePrimed ? 'active' : ''}`}>
                {state.hardware.mantlePrimed ? '96% · 4.0 RPM' : 'Standby'}
              </span>
            </div>
            <p className="telegraph-desc">
              Ignite incandescent mantle and lock clockwork drive to restore 4.8 nm Fresnel sweep.
            </p>
          </button>

          <button
            type="button"
            className={`telegraph-btn ${state.hardware.foghornSoundedCount > 0 ? 'engaged' : ''}`}
            disabled={state.ended}
            onClick={() => onSendDtmf('2')}
            data-testid="dtmf-2"
          >
            <div className="telegraph-top">
              <div className="telegraph-key-group">
                <span className="keycap">2</span>
                <Volume2 size={16} strokeWidth={1.5} color="#A9B7C7" />
                <span className="telegraph-name">Sound diaphone foghorn</span>
              </div>
              <span
                className={`telegraph-status mono ${state.hardware.foghornSoundedCount > 0 ? 'active' : ''}`}
              >
                {state.hardware.lastFoghornEchoBearingDeg !== null
                  ? `Echo 0${state.hardware.lastFoghornEchoBearingDeg}°`
                  : 'Silent'}
              </span>
            </div>
            <p className="telegraph-desc">
              Check acoustic hull echo bearing against Order 418-B and warn SS Halcyon to port.
            </p>
          </button>

          <button
            type="button"
            className={`telegraph-btn ${state.hardware.smugglerSignalLocked ? 'engaged' : ''}`}
            disabled={state.ended}
            onClick={() => onSendDtmf('3')}
            data-testid="dtmf-3"
          >
            <div className="telegraph-top">
              <div className="telegraph-key-group">
                <span className="keycap">3</span>
                <ShieldAlert size={16} strokeWidth={1.5} color="#A9B7C7" />
                <span className="telegraph-name">Challenge Order 418-B</span>
              </div>
              <span
                className={`telegraph-status mono ${state.hardware.smugglerSignalLocked ? 'active' : verifiedCount > 0 ? 'amber' : ''}`}
              >
                {state.hardware.smugglerSignalLocked ? 'Locked' : `${verifiedCount}/3 verified`}
              </span>
            </div>
            <p className="telegraph-desc">
              Audit forged logbook contradictions and lock out the Marrow Cove smuggler channel.
            </p>
          </button>

          <button
            type="button"
            className="telegraph-btn handoff-key"
            disabled={state.ended}
            onClick={() => onSendDtmf('9')}
            data-testid="dtmf-9"
          >
            <div className="telegraph-top">
              <div className="telegraph-key-group">
                <span className="keycap">9</span>
                <Radio size={16} strokeWidth={1.5} color="#A9B7C7" />
                <span className="telegraph-name">Coast Guard handoff</span>
              </div>
              <span className={`telegraph-status mono ${state.ended ? 'active' : 'amber'}`}>
                {state.ended ? 'Transmitted' : 'End + log'}
              </span>
            </div>
            <p className="telegraph-desc">
              Close ConversationRelay and emit PII-redacted incident report with SHA-256 hash.
            </p>
          </button>
        </div>
      </div>
    </section>
  );
};
