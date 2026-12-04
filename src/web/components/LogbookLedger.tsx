import React from 'react';
import { BookOpen, CheckCircle2, Circle } from 'lucide-react';
import { getVerifiedClueIds } from '../../shared/lighthouseEngine.js';
import type { ClueId, LighthouseState } from '../../shared/types.js';

interface LogbookLedgerProps {
  state: LighthouseState;
}

const CLUE_ORDER: ClueId[] = ['barometer_mismatch', 'cipher_mismatch', 'smuggler_cove'];

export const LogbookLedger: React.FC<LogbookLedgerProps> = ({ state }) => {
  const verifiedCount = getVerifiedClueIds(state).length;

  return (
    <section className="panel" aria-label="Admiralty signal logbook contradiction ledger">
      <div className="panel-header">
        <div className="panel-title-group">
          <BookOpen size={16} strokeWidth={1.5} color="#A9B7C7" />
          <h2 className="panel-title">Admiralty Order 418-B ledger</h2>
        </div>
        <span className="panel-subtitle mono" data-testid="clue-counter">
          {verifiedCount} / 3 contradictions verified
        </span>
      </div>

      <div className="panel-body">
        <div className="clue-list">
          {CLUE_ORDER.map((id) => {
            const clue = state.clues[id];
            return (
              <div
                key={clue.id}
                className={`clue-card ${clue.verified ? 'verified' : ''}`}
                data-testid={`clue-${clue.id}`}
              >
                <div className="clue-header">
                  <div className="clue-title-row">
                    {clue.verified ? (
                      <CheckCircle2 size={16} strokeWidth={1.5} color="#14B8A6" />
                    ) : (
                      <Circle size={16} strokeWidth={1.5} color="#76889E" />
                    )}
                    <span className="clue-code mono">{clue.code}</span>
                    <span className="clue-title">{clue.title}</span>
                  </div>
                  <span className={`clue-state mono ${clue.verified ? 'verified' : ''}`}>
                    {clue.verified ? `Turn ${clue.discoveredAtTurn}` : 'Unchecked'}
                  </span>
                </div>
                <p className="clue-line">Forged claim: {clue.forgedClaim}</p>
                {clue.verified && <p className="clue-line">Verified fact: {clue.verifiedFact}</p>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
