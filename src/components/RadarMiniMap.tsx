import { Plane, PlaneLanding, PlaneTakeoff, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AIRCRAFT_SPECS } from '../sim/aircraft';
import {
  RUNWAY_END_PRESETS,
  RUNWAY_LENGTH,
  RUNWAY_WIDTH,
  SECOND_RUNWAY_LENGTH,
  SECOND_RUNWAY_WIDTH,
  SECOND_RUNWAY_X,
  SECOND_RUNWAY_Z,
} from '../sim/terrain';
import type { AircraftType, RadarRingBlip, RunwayEndId, RunwaySpawnAction } from '../sim/types';

interface RadarMiniMapProps {
  aircraftType: AircraftType;
  positionX: number;
  positionZ: number;
  headingDeg: number;
  rings: RadarRingBlip[];
  activeRingIndex: number;
  ringsCleared: number;
  totalRings: number;
  crashed: boolean;
  onTeleportRunway: (runwayId: RunwayEndId, action: RunwaySpawnAction) => void;
  onFocusCanvas: () => void;
}

interface TrailPoint {
  x: number;
  z: number;
}

const SIZE = 184;
const CENTER = SIZE / 2;
const RADIUS = 82;

// Clickable marker coordinates placed cleanly at both ends of each runway
const RUNWAY_END_MARKERS: Array<{ id: RunwayEndId; x: number; z: number; isMountain: boolean }> = [
  { id: 'rwy36', x: 0, z: RUNWAY_LENGTH * 0.5 + 36, isMountain: false },
  { id: 'rwy18', x: 0, z: -(RUNWAY_LENGTH * 0.5 + 36), isMountain: false },
  { id: 'rwy09', x: SECOND_RUNWAY_X - (SECOND_RUNWAY_LENGTH * 0.5 + 36), z: SECOND_RUNWAY_Z, isMountain: true },
  { id: 'rwy27', x: SECOND_RUNWAY_X + (SECOND_RUNWAY_LENGTH * 0.5 + 36), z: SECOND_RUNWAY_Z, isMountain: true },
];

export function RadarMiniMap({
  aircraftType,
  positionX,
  positionZ,
  headingDeg,
  rings,
  activeRingIndex,
  ringsCleared,
  totalRings,
  crashed,
  onTeleportRunway,
  onFocusCanvas,
}: RadarMiniMapProps) {
  const flybyKt = Math.round(AIRCRAFT_SPECS[aircraftType].flybySpeedMs * 1.943844);
  // Default 2.8 km shows both Valley Runway (36/18) and Mountain Outpost (09/27) with all 4 clickable ends
  const [rangeMeters, setRangeMeters] = useState<1400 | 2800>(2800);
  const [headingUp, setHeadingUp] = useState(true);
  const [selectedRunway, setSelectedRunway] = useState<RunwayEndId | null>(null);
  const [hoveredRunway, setHoveredRunway] = useState<RunwayEndId | null>(null);
  const trailRef = useRef<TrailPoint[]>([]);

  // Close spawn menu on Escape key
  useEffect(() => {
    if (!selectedRunway) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setSelectedRunway(null);
        onFocusCanvas();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedRunway, onFocusCanvas]);

  // Record breadcrumb trail points every ~32 meters of travel (resets cleanly on teleport/reset)
  useEffect(() => {
    const trail = trailRef.current;
    const last = trail[trail.length - 1];
    if (!last) {
      trail.push({ x: positionX, z: positionZ });
      return;
    }
    const dist = Math.hypot(positionX - last.x, positionZ - last.z);
    if (dist > 180) {
      trailRef.current = [{ x: positionX, z: positionZ }];
    } else if (dist >= 32) {
      trail.push({ x: positionX, z: positionZ });
      if (trail.length > 26) trail.shift();
    }
  }, [positionX, positionZ]);

  const handleSelectPoint = (id: RunwayEndId) => {
    setSelectedRunway((prev) => (prev === id ? null : id));
  };

  const handleChooseAction = (action: RunwaySpawnAction) => {
    if (!selectedRunway) return;
    onTeleportRunway(selectedRunway, action);
    setSelectedRunway(null);
  };

  const scale = RADIUS / rangeMeters;

  // Convert world (x, z) to radar SVG (sx, sy) centered on aircraft
  const rotRad = headingUp ? (-headingDeg * Math.PI) / 180 : 0;
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);

  const worldToRadar = (wx: number, wz: number): { x: number; y: number } => {
    const dx = wx - positionX;
    const dz = wz - positionZ;
    const rx = dx * cosR - dz * sinR;
    const ry = dx * sinR + dz * cosR;
    return {
      x: CENTER + rx * scale,
      y: CENTER + ry * scale,
    };
  };

  const clampToRim = (pt: { x: number; y: number }): { x: number; y: number; angleDeg: number } | null => {
    const vx = pt.x - CENTER;
    const vy = pt.y - CENTER;
    const distPx = Math.hypot(vx, vy);
    if (distPx <= RADIUS - 6) return null;
    const ratio = (RADIUS - 6) / distPx;
    return {
      x: CENTER + vx * ratio,
      y: CENTER + vy * ratio,
      angleDeg: (Math.atan2(vy, vx) * 180) / Math.PI + 90,
    };
  };

  // Main Runway 36/18 center & orientation in radar SVG
  const runwayCenter = worldToRadar(0, 0);
  const runwayLenPx = RUNWAY_LENGTH * scale;
  const runwayWidPx = Math.max(3.8, RUNWAY_WIDTH * scale);
  const worldRotationDeg = headingUp ? -headingDeg : 0;
  const rwy1Clamped = clampToRim(runwayCenter);

  // Second Mountain Runway 09/27 behind the northern mountains
  const rwy2Center = worldToRadar(SECOND_RUNWAY_X, SECOND_RUNWAY_Z);
  const rwy2LenPx = SECOND_RUNWAY_LENGTH * scale;
  const rwy2WidPx = Math.max(3.6, SECOND_RUNWAY_WIDTH * scale);
  const rwy2Clamped = clampToRim(rwy2Center);

  // Alpine Lake silhouette center (matches world.ts: x=620, z=-280)
  const lakeCenter = worldToRadar(620, -280);
  const lakeRx = 395 * scale;
  const lakeRy = 540 * scale;

  // Active navigation ring
  const activeRing = ringsCleared < totalRings ? rings[activeRingIndex] : undefined;
  const activePt = activeRing ? worldToRadar(activeRing.x, activeRing.z) : null;
  const activeClamped = activePt ? clampToRim(activePt) : null;

  // Course polyline connecting navigation rings
  const ringPoints = rings.map((r) => ({ ring: r, pt: worldToRadar(r.x, r.z) }));
  const coursePath =
    ringPoints.length > 1
      ? ringPoints
          .map((item, idx) => `${idx === 0 ? 'M' : 'L'} ${item.pt.x.toFixed(1)} ${item.pt.y.toFixed(1)}`)
          .join(' ') + ' Z'
      : '';

  // Trail polyline
  const trailPoints = trailRef.current.map((t) => worldToRadar(t.x, t.z));
  const trailPath =
    trailPoints.length > 1
      ? trailPoints
          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
          .join(' ')
      : '';

  // Compute screen coordinates for clickable points at both sides of both runways
  const runwayPoints = RUNWAY_END_MARKERS.map((m) => {
    const preset = RUNWAY_END_PRESETS[m.id];
    const pt = worldToRadar(m.x, m.z);
    const inScope = Math.hypot(pt.x - CENTER, pt.y - CENTER) <= RADIUS - 3;
    return { ...m, preset, pt, inScope };
  });

  // Cardinal label positions around perimeter
  const cardinals = [
    { label: 'N', deg: 0 },
    { label: 'E', deg: 90 },
    { label: 'S', deg: 180 },
    { label: 'W', deg: 270 },
  ];

  const selectedPreset = selectedRunway ? RUNWAY_END_PRESETS[selectedRunway] : null;

  return (
    <div className="relative flex items-start">
      <div className="hud-panel pointer-events-auto rounded-xl p-2 flex flex-col items-center">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="w-[158px] h-[158px] sm:w-[184px] sm:h-[184px] shrink-0"
          role="img"
          aria-label="Top-down radar mini-map showing runways with clickable end points, aircraft position, and navigation rings"
        >
          <defs>
            <clipPath id="radar-scope-clip">
              <circle cx={CENTER} cy={CENTER} r={RADIUS} />
            </clipPath>
            <radialGradient id="radar-bg" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#0f1c2e" />
              <stop offset="100%" stopColor="#070e18" />
            </radialGradient>
          </defs>

          {/* Scope Background */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="url(#radar-bg)"
            stroke="rgba(148, 163, 184, 0.28)"
            strokeWidth="1.5"
          />

          {/* Clipped Tactical Map Contents */}
          <g clipPath="url(#radar-scope-clip)">
            {/* Subtle Range Rings & Crosshair */}
            <circle cx={CENTER} cy={CENTER} r={RADIUS * 0.35} fill="none" stroke="rgba(148, 163, 184, 0.14)" strokeWidth="0.8" />
            <circle cx={CENTER} cy={CENTER} r={RADIUS * 0.7} fill="none" stroke="rgba(148, 163, 184, 0.14)" strokeWidth="0.8" />
            <line x1={CENTER - RADIUS} y1={CENTER} x2={CENTER + RADIUS} y2={CENTER} stroke="rgba(148, 163, 184, 0.1)" strokeWidth="0.8" />
            <line x1={CENTER} y1={CENTER - RADIUS} x2={CENTER} y2={CENTER + RADIUS} stroke="rgba(148, 163, 184, 0.1)" strokeWidth="0.8" />

            {/* Alpine Lake Contour */}
            <ellipse
              cx={lakeCenter.x}
              cy={lakeCenter.y}
              rx={lakeRx}
              ry={lakeRy}
              transform={`rotate(${worldRotationDeg} ${lakeCenter.x} ${lakeCenter.y})`}
              fill="rgba(30, 114, 168, 0.28)"
              stroke="rgba(56, 189, 248, 0.35)"
              strokeWidth="0.9"
            />

            {/* Main Runway 36/18 + Extended Approach Centerline */}
            <g transform={`translate(${runwayCenter.x}, ${runwayCenter.y}) rotate(${worldRotationDeg})`}>
              <line
                x1={0}
                y1={-runwayLenPx * 0.5 - 28}
                x2={0}
                y2={runwayLenPx * 0.5 + 28}
                stroke="rgba(226, 232, 240, 0.26)"
                strokeWidth="0.9"
                strokeDasharray="3 3"
              />
              <rect
                x={-runwayWidPx * 0.5}
                y={-runwayLenPx * 0.5}
                width={runwayWidPx}
                height={runwayLenPx}
                rx={0.8}
                fill="#cbd5e1"
                stroke="#0f172a"
                strokeWidth="0.6"
              />
            </g>

            {/* Mountain Outpost Runway 09/27 (East-West) + Extended Approach Centerline */}
            <g transform={`translate(${rwy2Center.x}, ${rwy2Center.y}) rotate(${worldRotationDeg})`}>
              <line
                x1={-rwy2LenPx * 0.5 - 24}
                y1={0}
                x2={rwy2LenPx * 0.5 + 24}
                y2={0}
                stroke="rgba(125, 211, 252, 0.34)"
                strokeWidth="0.9"
                strokeDasharray="3 3"
              />
              <rect
                x={-rwy2LenPx * 0.5}
                y={-rwy2WidPx * 0.5}
                width={rwy2LenPx}
                height={rwy2WidPx}
                rx={0.8}
                fill="#e2e8f0"
                stroke="#0f172a"
                strokeWidth="0.6"
              />
            </g>

            {/* Navigation Ring Course Path */}
            {coursePath && (
              <path
                d={coursePath}
                fill="none"
                stroke="rgba(56, 189, 248, 0.26)"
                strokeWidth="1"
                strokeDasharray="2.5 3"
              />
            )}

            {/* Direct Vector Line to Active Navigation Ring */}
            {activePt && (
              <line
                x1={CENTER}
                y1={CENTER}
                x2={activePt.x}
                y2={activePt.y}
                stroke="rgba(245, 158, 11, 0.52)"
                strokeWidth="1.1"
                strokeDasharray="3 2"
              />
            )}

            {/* Breadcrumb Flight Trail */}
            {trailPath && (
              <path
                d={trailPath}
                fill="none"
                stroke="rgba(226, 232, 240, 0.42)"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            )}

            {/* Navigation Rings */}
            {ringPoints.map(({ ring, pt }, idx) => {
              const isActive = !ring.cleared && idx === activeRingIndex;
              if (ring.cleared) {
                return (
                  <circle
                    key={ring.id}
                    cx={pt.x}
                    cy={pt.y}
                    r={2.4}
                    fill="#10b981"
                    fillOpacity={0.75}
                  />
                );
              }
              if (isActive) {
                return (
                  <g key={ring.id} className="pointer-events-none">
                    <circle cx={pt.x} cy={pt.y} r={5.2} fill="rgba(245, 158, 11, 0.22)" stroke="#fbbf24" strokeWidth="1.4" />
                    <circle cx={pt.x} cy={pt.y} r={1.8} fill="#fef3c7" />
                  </g>
                );
              }
              return (
                <circle
                  key={ring.id}
                  cx={pt.x}
                  cy={pt.y}
                  r={3.0}
                  fill="rgba(14, 165, 233, 0.2)"
                  stroke="#38bdf8"
                  strokeWidth="1.0"
                  className="pointer-events-none"
                />
              );
            })}

            {/* Aircraft Position & Heading Symbol (Centered) */}
            <g
              transform={`translate(${CENTER}, ${CENTER}) rotate(${headingUp ? 0 : headingDeg})`}
              className="pointer-events-none"
            >
              <path
                d="M 0 -7.2 L 1.5 -1.9 L 7.2 1.1 L 7.2 2.8 L 1.5 1.4 L 1.1 5.0 L 3.2 6.5 L 3.2 7.6 L 0 6.7 L -3.2 7.6 L -3.2 6.5 L -1.1 5.0 L -1.5 1.4 L -7.2 2.8 L -7.2 1.1 L -1.5 -1.9 Z"
                fill={crashed ? '#ef4444' : '#f8fafc'}
                stroke="#090f1a"
                strokeWidth="0.7"
              />
            </g>

            {/* Clickable Waypoint Points at BOTH Sides (Ends) of BOTH Runways */}
            {runwayPoints.map(({ id, preset, pt, inScope, isMountain }) => {
              if (!inScope) return null;
              const isSelected = selectedRunway === id;
              const isHovered = hoveredRunway === id;
              const accent = isMountain ? '#38bdf8' : '#34d399';
              const haloR = isSelected ? 7.2 : isHovered ? 6.4 : 5.4;
              const coreR = isSelected ? 3.2 : isHovered ? 2.8 : 2.5;
              return (
                <g
                  key={id}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelectPoint(id);
                  }}
                  onMouseEnter={() => setHoveredRunway(id)}
                  onMouseLeave={() => setHoveredRunway((prev) => (prev === id ? null : prev))}
                  className="cursor-pointer"
                >
                  <title>{`${preset.airport} ${preset.label} — Click for Takeoff, Landing Approach, or Fly-By`}</title>
                  {/* Generous transparent click target */}
                  <circle cx={pt.x} cy={pt.y} r={10.5} fill="transparent" />
                  {/* High-contrast waypoint circle */}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={haloR}
                    fill={isSelected ? accent : 'rgba(9, 15, 26, 0.85)'}
                    stroke={isSelected ? '#ffffff' : accent}
                    strokeWidth={isSelected ? 1.6 : 1.3}
                  />
                  <circle cx={pt.x} cy={pt.y} r={coreR} fill={isSelected ? '#090f1a' : accent} />
                  {/* Compact runway end number next to point */}
                  <text
                    x={pt.x}
                    y={pt.y - 7.5}
                    textAnchor="middle"
                    fill={isSelected ? '#ffffff' : accent}
                    stroke="#070e18"
                    strokeWidth="2.2"
                    paintOrder="stroke"
                    fontSize="6.8"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                    className="pointer-events-none"
                  >
                    {preset.shortLabel}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Off-Scope Valley Airport Clickable Rim Marker */}
          {rwy1Clamped && (
            <g
              transform={`translate(${rwy1Clamped.x}, ${rwy1Clamped.y}) rotate(${rwy1Clamped.angleDeg})`}
              onClick={(e) => {
                e.stopPropagation();
                handleSelectPoint('rwy36');
              }}
              className="cursor-pointer"
            >
              <title>Valley Airport (RWY 36/18) — Click for Takeoff, Approach, or Fly-By</title>
              <circle cx={0} cy={0} r={10} fill="transparent" />
              <polygon points="0,-4.6 3.6,3.2 -3.6,3.2" fill="#34d399" stroke="#0f172a" strokeWidth="0.7" />
            </g>
          )}

          {/* Off-Scope Mountain Outpost Clickable Rim Marker */}
          {rwy2Clamped && (
            <g
              transform={`translate(${rwy2Clamped.x}, ${rwy2Clamped.y}) rotate(${rwy2Clamped.angleDeg})`}
              onClick={(e) => {
                e.stopPropagation();
                handleSelectPoint('rwy09');
              }}
              className="cursor-pointer"
            >
              <title>Mountain Outpost (RWY 09/27) — Click for Takeoff, Approach, or Fly-By</title>
              <circle cx={0} cy={0} r={10} fill="transparent" />
              <polygon points="0,-4.6 3.6,3.2 -3.6,3.2" fill="#38bdf8" stroke="#0f172a" strokeWidth="0.7" />
            </g>
          )}

          {/* Off-Scope Active Ring Directional Chevron */}
          {activeClamped && (
            <g
              transform={`translate(${activeClamped.x}, ${activeClamped.y}) rotate(${activeClamped.angleDeg})`}
              className="pointer-events-none"
            >
              <polygon points="0,-4.5 3.6,3.2 -3.6,3.2" fill="#fbbf24" stroke="#0f172a" strokeWidth="0.7" />
            </g>
          )}

          {/* Cardinal Compass Letters Around Perimeter */}
          {cardinals.map(({ label, deg }) => {
            const rad = ((deg + worldRotationDeg - 90) * Math.PI) / 180;
            const x = CENTER + Math.cos(rad) * (RADIUS - 8);
            const y = CENTER + Math.sin(rad) * (RADIUS - 8);
            return (
              <text
                key={label}
                x={x}
                y={y + 2.8}
                textAnchor="middle"
                fill={label === 'N' ? '#fbbf24' : 'rgba(203, 213, 225, 0.72)'}
                fontSize="7.5"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="700"
                className="pointer-events-none"
              >
                {label}
              </text>
            );
          })}
        </svg>

        {/* Minimal Radar Range & Orientation Controls */}
        <div className="mt-1.5 w-full flex items-center justify-between gap-1.5 border-t border-white/10 pt-1.5 px-0.5 text-[10px] font-telemetry">
          <button
            type="button"
            onClick={() => {
              setRangeMeters((prev) => (prev === 1400 ? 2800 : 1400));
              onFocusCanvas();
            }}
            className="rounded px-1.5 py-0.5 bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            title="Toggle Radar Range (1.4 km / 2.8 km)"
          >
            {rangeMeters === 1400 ? '1.4 km' : '2.8 km'}
          </button>

          <span className="text-[9px] text-slate-400">Click runway end</span>

          <button
            type="button"
            onClick={() => {
              setHeadingUp((prev) => !prev);
              onFocusCanvas();
            }}
            className="rounded px-1.5 py-0.5 bg-slate-800/80 hover:bg-slate-700/80 text-sky-300 transition-colors cursor-pointer whitespace-nowrap"
            title="Toggle Heading-Up vs North-Up"
          >
            {headingUp ? 'HDG-UP' : 'NORTH-UP'}
          </button>
        </div>
      </div>

      {/* Location Action Popover: Takeoff / Landing Approach / Fly-By */}
      {selectedPreset && (
        <div className="hud-panel pointer-events-auto ml-2 w-[212px] rounded-xl p-2.5 shadow-xl">
          <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2">
            <div>
              <div className="font-display text-xs font-semibold text-slate-100 leading-tight">
                {selectedPreset.airport}
              </div>
              <div className="mt-0.5 font-telemetry text-[10px] text-slate-300">
                {selectedPreset.label} · HDG {String(selectedPreset.headingDeg).padStart(3, '0')}°
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedRunway(null);
                onFocusCanvas();
              }}
              aria-label="Close location menu"
              className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Switch between both ends of this runway */}
          <div className="mt-2 grid grid-cols-2 gap-1">
            {[selectedPreset.id, selectedPreset.oppositeId]
              .sort()
              .map((endId) => {
                const p = RUNWAY_END_PRESETS[endId];
                const active = selectedPreset.id === endId;
                return (
                  <button
                    key={endId}
                    type="button"
                    onClick={() => setSelectedRunway(endId)}
                    className={`rounded px-2 py-1 font-telemetry text-[10px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500/30 text-sky-100 border border-sky-400/60'
                        : 'bg-slate-800/70 text-slate-400 border border-white/10 hover:text-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
          </div>

          {/* 3 Flight Launch Actions */}
          <div className="mt-2 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => handleChooseAction('takeoff')}
              className="flex items-center gap-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 px-2.5 py-1.5 text-left transition-colors cursor-pointer"
            >
              <PlaneTakeoff className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-emerald-100 leading-tight">Takeoff</div>
                <div className="text-[10px] text-slate-300 leading-tight">Lined up on runway</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleChooseAction('approach')}
              className="flex items-center gap-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 px-2.5 py-1.5 text-left transition-colors cursor-pointer"
            >
              <PlaneLanding className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-amber-100 leading-tight">Landing Approach</div>
                <div className="text-[10px] text-slate-300 leading-tight">Final glide · Flaps 20°</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleChooseAction('flyby')}
              className="flex items-center gap-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 px-2.5 py-1.5 text-left transition-colors cursor-pointer"
            >
              <Plane className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-sky-100 leading-tight">Fly-By</div>
                <div className="text-[10px] text-slate-300 leading-tight">Low centerline pass · {flybyKt} kt</div>
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
