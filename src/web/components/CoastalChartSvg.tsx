import React, { useEffect, useState } from 'react';
import type { LighthouseState } from '../../shared/types.js';

interface CoastalChartSvgProps {
  state: LighthouseState;
  foghornPulseId: number;
}

const ORIGIN_X = 148;
const ORIGIN_Y = 204;
const PX_PER_NM = 68;

function polarToChart(distanceNm: number, bearingDeg: number): { x: number; y: number } {
  const rad = ((bearingDeg - 90) * Math.PI) / 180;
  const clampedDist = Math.min(3.15, Math.max(0.12, distanceNm));
  const rawX = ORIGIN_X + Math.cos(rad) * clampedDist * PX_PER_NM;
  const rawY = ORIGIN_Y + Math.sin(rad) * clampedDist * PX_PER_NM;
  return {
    x: Math.max(40, Math.min(600, rawX)),
    y: Math.max(30, Math.min(254, rawY)),
  };
}

function describeSectorPath(
  cx: number,
  cy: number,
  radius: number,
  centerAngleDeg: number,
  halfSpreadDeg: number
): string {
  const startRad = ((centerAngleDeg - halfSpreadDeg - 90) * Math.PI) / 180;
  const endRad = ((centerAngleDeg + halfSpreadDeg - 90) * Math.PI) / 180;
  const x1 = cx + Math.cos(startRad) * radius;
  const y1 = cy + Math.sin(startRad) * radius;
  const x2 = cx + Math.cos(endRad) * radius;
  const y2 = cy + Math.sin(endRad) * radius;
  const largeArc = halfSpreadDeg * 2 > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
}

export const CoastalChartSvg: React.FC<CoastalChartSvgProps> = ({ state, foghornPulseId }) => {
  const [beamAngle, setBeamAngle] = useState<number>(state.hardware.beamAngleDeg);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      if (state.hardware.fresnelRpm > 0 && state.hardware.lampMode !== 'EXTINGUISHED') {
        const degPerSec = state.hardware.fresnelRpm * 14.5;
        setBeamAngle((prev) => (prev + degPerSec * dtSec) % 360);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [state.hardware.fresnelRpm, state.hardware.lampMode]);

  const vesselPos = polarToChart(state.vessel.distanceToReefNm, state.vessel.bearingDeg);
  const trackPoints = state.vessel.trackHistory
    .map((pt) => {
      const p = polarToChart(pt.distanceNm, pt.bearingDeg);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  const beamRadius =
    state.hardware.lampMode === 'BACKUP_ACTIVE'
      ? 268
      : state.hardware.lampMode === 'SPUTTERING'
        ? 112
        : 0;
  const beamSpread = state.hardware.lampMode === 'BACKUP_ACTIVE' ? 14 : 9;
  const beamOpacity =
    state.hardware.lampMode === 'BACKUP_ACTIVE'
      ? 0.3
      : state.hardware.lampMode === 'SPUTTERING'
        ? 0.16
        : 0;

  const vesselColor =
    state.reefRisk === 'CLEARED'
      ? '#14B8A6'
      : state.reefRisk === 'ELEVATED'
        ? '#EAB308'
        : '#EF4444';

  const smugglerExposed = state.clues.smuggler_cove.verified;
  const labelOnLeft = vesselPos.x > 446;
  const calloutX = labelOnLeft ? vesselPos.x - 170 : vesselPos.x + 14;
  const calloutY = Math.max(14, Math.min(208, vesselPos.y - 24));

  return (
    <svg
      viewBox="0 0 640 276"
      className="coastal-svg"
      role="img"
      aria-label="Cape Marrow nautical bearing chart showing Fresnel lighthouse beam, Devil's Reef hazard zone, and SS Halcyon track"
    >
      <defs>
        <clipPath id="chart-bounds">
          <rect x="0" y="0" width="640" height="276" rx="8" />
        </clipPath>
        <radialGradient
          id="fresnel-beam-fill"
          cx={ORIGIN_X}
          cy={ORIGIN_Y}
          r={Math.max(beamRadius, 1)}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#EAB308" stopOpacity={beamOpacity * 1.4} />
          <stop offset="65%" stopColor="#EAB308" stopOpacity={beamOpacity * 0.52} />
          <stop offset="100%" stopColor="#EAB308" stopOpacity="0" />
        </radialGradient>
        <pattern
          id="reef-hatch"
          width="8"
          height="8"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2="8" stroke="#EF4444" strokeOpacity="0.34" strokeWidth="1.2" />
        </pattern>
      </defs>

      <g clipPath="url(#chart-bounds)">
        <rect x="0" y="0" width="640" height="276" fill="#0B131E" />

        {[80, 160, 240, 320, 400, 480, 560].map((x) => (
          <line
            key={`gx-${x}`}
            x1={x}
            y1="0"
            x2={x}
            y2="276"
            stroke="#F3E7CE"
            strokeOpacity="0.045"
            strokeWidth="1"
          />
        ))}
        {[56, 112, 168, 224].map((y) => (
          <line
            key={`gy-${y}`}
            x1="0"
            y1={y}
            x2="640"
            y2={y}
            stroke="#F3E7CE"
            strokeOpacity="0.045"
            strokeWidth="1"
          />
        ))}

        {/* Safe deep-water channel corridor (NNE 012-040 deg) */}
        <path
          d={describeSectorPath(ORIGIN_X, ORIGIN_Y, 340, 26, 13)}
          fill="#14B8A6"
          fillOpacity="0.075"
        />
        <line
          x1={ORIGIN_X}
          y1={ORIGIN_Y}
          x2={polarToChart(3.1, 26).x}
          y2={polarToChart(3.1, 26).y}
          stroke="#14B8A6"
          strokeOpacity="0.34"
          strokeWidth="1"
          strokeDasharray="5 5"
        />
        <text
          x="456"
          y="24"
          fill="#14B8A6"
          fillOpacity="0.9"
          fontSize="11"
          fontFamily="IBM Plex Mono, monospace"
        >
          Safe channel 026° true
        </text>

        {/* Range rings around Cape Marrow */}
        {[1.0, 2.0, 3.0].map((nm) => (
          <g key={`ring-${nm}`}>
            <circle
              cx={ORIGIN_X}
              cy={ORIGIN_Y}
              r={nm * PX_PER_NM}
              fill="none"
              stroke="#F3E7CE"
              strokeOpacity="0.11"
              strokeWidth="1"
              strokeDasharray={nm === 1.0 ? undefined : '3 5'}
            />
            <text
              x={ORIGIN_X + nm * PX_PER_NM - 12}
              y={ORIGIN_Y + 14}
              fill="#76889E"
              fontSize="10"
              fontFamily="IBM Plex Mono, monospace"
            >
              {nm.toFixed(0)} nm
            </text>
          </g>
        ))}

        {/* Compass bearing spokes */}
        {[0, 30, 60, 90].map((deg) => {
          const end = polarToChart(3.15, deg);
          const lbl = polarToChart(1.52, deg);
          return (
            <g key={`spoke-${deg}`}>
              <line
                x1={ORIGIN_X}
                y1={ORIGIN_Y}
                x2={end.x}
                y2={end.y}
                stroke="#F3E7CE"
                strokeOpacity="0.06"
                strokeWidth="1"
              />
              <text
                x={lbl.x}
                y={lbl.y}
                fill="#76889E"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
                textAnchor="middle"
              >
                {String(deg).padStart(3, '0')}°
              </text>
            </g>
          );
        })}

        {/* Devil's Reef shoal hazard polygon */}
        <path
          d="M 192 174 Q 222 158 250 172 Q 262 194 246 214 Q 218 220 194 204 Z"
          fill="url(#reef-hatch)"
          stroke="#EF4444"
          strokeOpacity="0.64"
          strokeWidth="1.5"
        />
        <text
          x="194"
          y="234"
          fill="#EF4444"
          fontSize="11"
          fontWeight="500"
          fontFamily="IBM Plex Sans, sans-serif"
        >
          Devil&apos;s Reef shoal
        </text>

        {/* Cape Marrow headland & Marrow Cove shoreline */}
        <path
          d="M 0 156 L 56 164 L 106 180 L 154 196 L 164 214 L 132 232 L 104 228 L 88 248 L 122 264 L 142 276 L 0 276 Z"
          fill="#162233"
          stroke="#F3E7CE"
          strokeOpacity="0.2"
          strokeWidth="1.2"
        />
        <text
          x="14"
          y="186"
          fill="#A9B7C7"
          fontSize="11"
          fontFamily="IBM Plex Sans, sans-serif"
        >
          Cape Marrow
        </text>

        {/* Active Rotating Fresnel Lantern Beam */}
        {beamRadius > 0 && (
          <path
            d={describeSectorPath(ORIGIN_X, ORIGIN_Y, beamRadius, beamAngle, beamSpread)}
            fill="url(#fresnel-beam-fill)"
          />
        )}

        {/* Diaphone Foghorn Acoustic Pulse Ring */}
        {foghornPulseId > 0 && (
          <g key={`horn-${foghornPulseId}`}>
            <circle
              cx={ORIGIN_X}
              cy={ORIGIN_Y}
              r="14"
              fill="none"
              stroke="#EAB308"
              strokeWidth="1.6"
              className="foghorn-ring"
            />
          </g>
        )}

        {/* Marrow Cove decoy marker rendered cleanly over beam */}
        {smugglerExposed && (
          <g>
            <circle cx="96" cy="242" r="6" fill="#14B8A6" fillOpacity="0.22" stroke="#14B8A6" strokeWidth="1.4" />
            <circle cx="96" cy="242" r="2.2" fill="#14B8A6" />
          </g>
        )}
        <rect
          x="10"
          y="250"
          width={smugglerExposed ? '194' : '84'}
          height="19"
          rx="4"
          fill="#0B131E"
          fillOpacity="0.86"
        />
        <text
          x="16"
          y="263"
          fill={smugglerExposed ? '#14B8A6' : '#76889E'}
          fontSize="10.5"
          fontFamily="IBM Plex Mono, monospace"
        >
          {smugglerExposed ? 'Marrow Cove · Black Gull decoy' : 'Marrow Cove'}
        </text>

        {/* Cape Marrow Lighthouse tower marker */}
        <circle
          cx={ORIGIN_X}
          cy={ORIGIN_Y}
          r="8.5"
          fill="#121D2D"
          stroke={state.hardware.lampMode === 'EXTINGUISHED' ? '#EF4444' : '#EAB308'}
          strokeWidth="2"
        />
        <circle
          cx={ORIGIN_X}
          cy={ORIGIN_Y}
          r="3.2"
          fill={state.hardware.lampMode === 'EXTINGUISHED' ? '#76889E' : '#EAB308'}
        />

        {/* Bearing sightline from Cape Marrow to SS Halcyon */}
        <line
          x1={ORIGIN_X}
          y1={ORIGIN_Y}
          x2={vesselPos.x}
          y2={vesselPos.y}
          stroke={vesselColor}
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeDasharray="4 4"
        />

        {/* SS Halcyon historical track polyline */}
        {state.vessel.trackHistory.length > 1 && (
          <polyline
            points={trackPoints}
            fill="none"
            stroke={vesselColor}
            strokeOpacity="0.86"
            strokeWidth="2"
          />
        )}

        {/* SS Halcyon live vessel diamond marker */}
        <g transform={`translate(${vesselPos.x.toFixed(1)}, ${vesselPos.y.toFixed(1)})`}>
          <polygon
            points="0,-7 6,0 0,7 -6,0"
            fill="#0B131E"
            stroke={vesselColor}
            strokeWidth="2"
          />
          <circle cx="0" cy="0" r="2.2" fill={vesselColor} />
        </g>

        {/* SS Halcyon callout tag */}
        <g transform={`translate(${calloutX.toFixed(1)}, ${calloutY.toFixed(1)})`}>
          <rect
            x="0"
            y="0"
            width="174"
            height="52"
            rx="6"
            fill="#121D2D"
            fillOpacity="0.95"
            stroke={vesselColor}
            strokeOpacity="0.6"
            strokeWidth="1"
          />
          <text x="10" y="16" fill="#F3E7CE" fontSize="12" fontWeight="600" fontFamily="IBM Plex Sans, sans-serif">
            {state.vessel.name}
          </text>
          <text x="10" y="31" fill="#A9B7C7" fontSize="11" fontFamily="IBM Plex Mono, monospace">
            {state.vessel.distanceToReefNm.toFixed(2)} nm · {String(state.vessel.bearingDeg).padStart(3, '0')}°
          </text>
          <text x="10" y="45" fill={vesselColor} fontSize="10.5" fontFamily="IBM Plex Mono, monospace">
            {state.vessel.cpaMinutes > 0
              ? `CPA T-${state.vessel.cpaMinutes}m · ${state.vessel.soulsAboard} souls`
              : `Cleared port · ${state.vessel.soulsAboard} souls`}
          </text>
        </g>

        {/* Storm legend stamp top-left */}
        <g transform="translate(12, 12)">
          <rect
            x="0"
            y="0"
            width="184"
            height="44"
            rx="6"
            fill="#121D2D"
            fillOpacity="0.92"
            stroke="#F3E7CE"
            strokeOpacity="0.1"
          />
          <text x="10" y="17" fill="#F3E7CE" fontSize="11" fontWeight="500" fontFamily="IBM Plex Mono, monospace">
            Wind {state.storm.windKnots} kt {state.storm.windDirection} · Force {state.storm.galeForce}
          </text>
          <text x="10" y="33" fill="#A9B7C7" fontSize="11" fontFamily="IBM Plex Mono, monospace">
            Vis {state.storm.visibilityNm.toFixed(1)} nm · Beam {state.hardware.beamRangeNm.toFixed(1)} nm
          </text>
        </g>
      </g>
    </svg>
  );
};
