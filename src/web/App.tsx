import React, { useEffect } from 'react';
import { Compass, RotateCcw } from 'lucide-react';
import { getVerifiedClueIds } from '../shared/lighthouseEngine.js';
import { CoastalChartSvg } from './components/CoastalChartSvg';
import { LogbookLedger } from './components/LogbookLedger';
import { ProtocolInspector } from './components/ProtocolInspector';
import { TelegraphKeypad } from './components/TelegraphKeypad';
import { VoiceConsole } from './components/VoiceConsole';
import { useLighthouseClient } from './hooks/useLighthouseClient';

function formatEndingHeading(ending: string): { title: string; tone: 'safe' | 'partial' | 'grounded' } {
  if (ending === 'SAFE_PASSAGE_SMUGGLERS_EXPOSED') {
    return { title: 'Safe passage confirmed — Black Gull plot exposed', tone: 'safe' };
  }
  if (ending === 'SAFE_PASSAGE_UNSOLVED') {
    return { title: 'Safe passage confirmed — forged order unsolved', tone: 'partial' };
  }
  return { title: 'Emergency dispatch — SS Halcyon grounded on Devil\'s Reef', tone: 'grounded' };
}

export const App: React.FC = () => {
  const {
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
  } = useLighthouseClient();

  // Global keyboard shortcuts: ESC triggers real barge-in; 1/2/3/9 trigger DTMF relays outside inputs
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && streaming.active && !state.ended) {
        ev.preventDefault();
        triggerBargeIn();
        return;
      }

      const target = ev.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isEditable || state.ended) return;

      if (ev.key === '1' || ev.key === '2' || ev.key === '3' || ev.key === '9') {
        ev.preventDefault();
        sendDtmf(ev.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sendDtmf, state.ended, streaming.active, triggerBargeIn]);

  const verifiedClues = getVerifiedClueIds(state).length;
  const riskClass =
    state.reefRisk === 'CLEARED'
      ? 'safe'
      : state.reefRisk === 'ELEVATED'
        ? 'amber'
        : 'reef';

  const endingMeta = state.ending ? formatEndingHeading(state.ending) : null;

  return (
    <div className="app-shell">
      <header className="watch-bar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M6.5 14L7.2 5.5H8.8L9.5 14H6.5Z" fill="#F3E7CE" />
              <rect x="6.6" y="3.2" width="2.8" height="2" rx="0.4" fill="#EAB308" />
              <path d="M10.2 3.8L14.8 2.4V5.6L10.2 4.6V3.8Z" fill="#EAB308" fillOpacity="0.85" />
              <path d="M5.8 3.8L1.2 2.4V5.6L5.8 4.6V3.8Z" fill="#EAB308" fillOpacity="0.4" />
            </svg>
          </div>
          <div>
            <h1 className="brand-title">Lighthouse 1912</h1>
            <div className="brand-meta mono">
              <span>Cape Marrow Station</span>
              <span>·</span>
              <span>43°41&apos;N 69°52&apos;W</span>
            </div>
          </div>
        </div>

        <div className="watch-bar-right">
          <div className="watch-meta-pill mono" data-testid="storm-clock">
            <span>{state.storm.timestampUtc}</span>
            <span>·</span>
            <span>{state.storm.barometerHpa.toFixed(1)} hPa</span>
          </div>
          <div className="watch-meta-pill mono" data-testid="relay-mode">
            <span className={`status-dot ${mode === 'live' && connected ? 'live' : 'offline'}`} />
            <span>{mode === 'live' ? 'Live ConversationRelay' : 'Offline simulator'}</span>
          </div>
          <button type="button" className="btn btn-primary" onClick={startNewCall} data-testid="reset-call-btn">
            <RotateCcw size={16} strokeWidth={1.5} />
            <span>New watch call</span>
          </button>
        </div>
      </header>

      <main className="workspace-container">
        {endingMeta && handoff && (
          <section
            className={`ending-banner ${endingMeta.tone}`}
            role="status"
            data-testid="ending-banner"
          >
            <div>
              <h2 className="ending-title">{endingMeta.title}</h2>
              <p className="ending-desc">{handoff.endingSummary}</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span className="watch-meta-pill mono" data-testid="redaction-hash">
                Hash {handoff.redactionHash}
              </span>
              <span className="watch-meta-pill mono">
                Souls saved {handoff.soulsSaved}/{handoff.soulsAboard}
              </span>
            </div>
          </section>
        )}

        <div className="desk-grid">
          <div className="desk-column">
            <section className="panel" aria-label="Coastal bearing chart and telemetry">
              <div className="panel-header">
                <div className="panel-title-group">
                  <Compass size={16} strokeWidth={1.5} color="#A9B7C7" />
                  <h2 className="panel-title">Cape Marrow coastal bearing chart</h2>
                </div>
                <span className="panel-subtitle mono">
                  {state.vessel.name} · {state.vessel.soulsAboard} souls aboard
                </span>
              </div>

              <div className="chart-wrap">
                <CoastalChartSvg state={state} foghornPulseId={foghornPulseId} />
              </div>

              <div className="stat-strip">
                <div className="stat-cell">
                  <p className="stat-label">SS Halcyon range</p>
                  <p className="stat-value mono">{state.vessel.distanceToReefNm.toFixed(2)} nm</p>
                  <p className="stat-delta mono">
                    Bearing {String(state.vessel.bearingDeg).padStart(3, '0')}° true
                  </p>
                </div>
                <div className="stat-cell">
                  <p className="stat-label">Fresnel lantern</p>
                  <p className={`stat-value mono ${state.hardware.mantlePrimed ? 'safe' : 'amber'}`}>
                    {state.hardware.luminancePct}%
                  </p>
                  <p className="stat-delta mono">
                    {state.hardware.fresnelRpm.toFixed(1)} RPM · {state.hardware.beamRangeNm.toFixed(1)} nm
                  </p>
                </div>
                <div className="stat-cell">
                  <p className="stat-label">Reef hazard</p>
                  <p className={`stat-value ${riskClass}`} data-testid="reef-risk-value">
                    {state.reefRisk === 'CRITICAL'
                      ? 'Critical'
                      : state.reefRisk === 'ELEVATED'
                        ? 'Elevated'
                        : state.reefRisk === 'CLEARED'
                          ? 'Cleared'
                          : 'Grounded'}
                  </p>
                  <p className="stat-delta mono">
                    {state.vessel.cpaMinutes > 0 ? `CPA T-${state.vessel.cpaMinutes} min` : 'Port channel clear'}
                  </p>
                </div>
                <div className="stat-cell">
                  <p className="stat-label">Order 418-B audit</p>
                  <p className={`stat-value mono ${verifiedClues === 3 ? 'safe' : ''}`}>
                    {verifiedClues} / 3
                  </p>
                  <p className="stat-delta">
                    {verifiedClues === 3 ? 'Smugglers exposed' : 'Contradictions logged'}
                  </p>
                </div>
              </div>
            </section>

            <TelegraphKeypad state={state} onSendDtmf={sendDtmf} />
          </div>

          <div className="desk-column">
            <VoiceConsole
              state={state}
              streaming={streaming}
              voiceAudioEnabled={voiceAudioEnabled}
              onToggleVoiceAudio={() => setVoiceAudioEnabled(!voiceAudioEnabled)}
              onSendPrompt={sendPrompt}
              onBargeIn={triggerBargeIn}
            />

            <LogbookLedger state={state} />
          </div>
        </div>

        <ProtocolInspector
          wireFrames={wireFrames}
          twimlXml={twimlXml}
          handoff={handoff}
          callSid={state.callSid}
        />
      </main>
    </div>
  );
};
