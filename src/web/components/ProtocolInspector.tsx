import React, { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';
import type { RedactedHandoffPayload, WireFrameRecord } from '../../shared/types.js';

interface ProtocolInspectorProps {
  wireFrames: WireFrameRecord[];
  twimlXml: string;
  handoff: RedactedHandoffPayload | null;
  callSid: string;
}

type InspectorTab = 'wire' | 'twiml' | 'handoff';

export const ProtocolInspector: React.FC<ProtocolInspectorProps> = ({
  wireFrames,
  twimlXml,
  handoff,
  callSid,
}) => {
  const [tab, setTab] = useState<InspectorTab>('wire');
  const [copied, setCopied] = useState(false);

  const activeTab: InspectorTab = handoff && tab === 'handoff' ? 'handoff' : tab;

  const copyPayload = async () => {
    const text =
      activeTab === 'twiml'
        ? twimlXml
        : activeTab === 'handoff'
          ? JSON.stringify(handoff ?? { status: 'Press DTMF 9 to generate redacted handoff' }, null, 2)
          : JSON.stringify(wireFrames, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <section className="panel" aria-label="Twilio ConversationRelay protocol inspector">
      <div className="panel-header">
        <div className="panel-title-group">
          <Terminal size={16} strokeWidth={1.5} color="#A9B7C7" />
          <h2 className="panel-title">Twilio ConversationRelay inspector</h2>
          <span className="panel-subtitle mono">{callSid}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="tab-bar" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'wire'}
              className={`tab-btn ${activeTab === 'wire' ? 'active' : ''}`}
              onClick={() => setTab('wire')}
              data-testid="tab-wire"
            >
              Wire frames ({wireFrames.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'twiml'}
              className={`tab-btn ${activeTab === 'twiml' ? 'active' : ''}`}
              onClick={() => setTab('twiml')}
              data-testid="tab-twiml"
            >
              TwiML webhook
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'handoff'}
              className={`tab-btn ${activeTab === 'handoff' ? 'active' : ''}`}
              onClick={() => setTab('handoff')}
              data-testid="tab-handoff"
            >
              Redacted handoff{handoff ? ' (ready)' : ''}
            </button>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void copyPayload()}
            style={{ height: 30, padding: '0 10px', fontSize: 12 }}
          >
            {copied ? <Check size={16} strokeWidth={1.5} color="#14B8A6" /> : <Copy size={16} strokeWidth={1.5} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      <div className="panel-body">
        {activeTab === 'wire' && (
          <div className="wire-table-wrap" data-testid="wire-table">
            <table className="wire-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Direction</th>
                  <th>Frame</th>
                  <th>Payload</th>
                </tr>
              </thead>
              <tbody>
                {wireFrames.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ color: '#76889E' }}>
                      Awaiting ConversationRelay frames on /ws/conversation-relay
                    </td>
                  </tr>
                ) : (
                  [...wireFrames].reverse().map((frame) => (
                    <tr key={frame.id}>
                      <td className="mono" style={{ whiteSpace: 'nowrap', color: '#76889E' }}>
                        {frame.timestampIso.slice(11, 19)}
                      </td>
                      <td
                        className={`mono ${frame.direction === 'inbound' ? 'dir-in' : 'dir-out'}`}
                        style={{ whiteSpace: 'nowrap' }}
                      >
                        {frame.direction === 'inbound' ? 'Twilio → App' : 'App → Twilio'}
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap', color: '#F3E7CE' }}>
                        {frame.frameType}
                      </td>
                      <td className="mono" style={{ color: '#A9B7C7', wordBreak: 'break-word' }}>
                        {JSON.stringify(frame.payload)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'twiml' && (
          <pre className="code-viewer" data-testid="twiml-viewer">
            {twimlXml}
          </pre>
        )}

        {activeTab === 'handoff' && (
          <pre className="code-viewer" data-testid="handoff-viewer">
            {handoff
              ? JSON.stringify(handoff, null, 2)
              : 'Press DTMF 9 (Coast Guard handoff) to close the relay and inspect the PII-redacted incident payload with 16-hex SHA-256 redactionHash.'}
          </pre>
        )}
      </div>
    </section>
  );
};
