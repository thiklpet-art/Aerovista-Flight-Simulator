import { Minus, Plus, RefreshCw, X } from 'lucide-react';
import { RUNWAY_END_PRESETS } from '../sim/terrain';
import type { AutopilotSettings, AutopilotSnapshot, PapiTelemetry, RunwayEndId } from '../sim/types';

interface AutopilotPanelProps {
  autopilot: AutopilotSnapshot;
  papi: PapiTelemetry;
  crashed: boolean;
  onToggleMaster: () => void;
  onUpdate: (patch: Partial<AutopilotSettings>) => void;
  onSync: () => void;
  onClose: () => void;
}

const RUNWAY_OPTIONS: RunwayEndId[] = ['rwy36', 'rwy18', 'rwy09', 'rwy27'];

function formatHdg3(deg: number): string {
  let n = Math.round(deg) % 360;
  if (n <= 0) n += 360;
  return String(n).padStart(3, '0');
}

export function AutopilotPanel({
  autopilot,
  papi,
  crashed,
  onToggleMaster,
  onUpdate,
  onSync,
  onClose,
}: AutopilotPanelProps) {
  const locPct = 50 + (autopilot.locDeviationDots / 2.5) * 44;
  const gsPct = 50 + (autopilot.gsDeviationDots / 2.5) * 44;
  const rwyPreset = RUNWAY_END_PRESETS[autopilot.ilsRunway];

  return (
    <div className="hud-panel pointer-events-auto w-[328px] rounded-xl p-3 text-slate-100 shadow-2xl">
      {/* MCP Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex items-center gap-2">
          <span className="font-display text-xs font-semibold tracking-wider text-slate-100 uppercase">
            Autopilot MCP
          </span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span
            className={`font-telemetry text-[11px] font-bold ${
              autopilot.engaged ? 'text-emerald-300' : 'text-slate-400'
            }`}
          >
            {autopilot.engaged ? (autopilot.ilsMode ? `ILS ${autopilot.ilsPhase}` : 'ENGAGED') : 'STANDBY'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSync}
            disabled={crashed}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-telemetry font-semibold text-sky-200 bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 cursor-pointer whitespace-nowrap"
            title="Sync SPD, HDG, and ALT to current aircraft state"
          >
            <RefreshCw className="w-2.5 h-2.5" />
            <span>SYNC</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Hide Autopilot Panel"
            aria-label="Hide Autopilot Panel"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Master AP + Autothrottle + Mode Switches */}
      <div className="mt-2.5 grid grid-cols-5 gap-1">
        <button
          type="button"
          onClick={onToggleMaster}
          disabled={crashed}
          className={`rounded py-1.5 text-[11px] font-telemetry font-bold border transition-colors cursor-pointer whitespace-nowrap ${
            autopilot.engaged
              ? 'bg-emerald-500 text-slate-950 border-emerald-300'
              : 'bg-slate-800/85 text-slate-200 border-white/15 hover:bg-slate-700/85'
          }`}
          title="Engage / Disengage Autopilot Master (Key A)"
        >
          AP (A)
        </button>
        <button
          type="button"
          onClick={() => onUpdate({ autoThrottle: !autopilot.autoThrottle })}
          disabled={crashed}
          className={`rounded py-1.5 text-[11px] font-telemetry font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
            autopilot.autoThrottle
              ? 'bg-amber-500/25 text-amber-200 border-amber-400/60'
              : 'bg-slate-900/75 text-slate-400 border-white/10 hover:text-slate-200'
          }`}
          title="Autothrottle Speed Hold"
        >
          A/T
        </button>
        <button
          type="button"
          onClick={() => onUpdate({ hdgHold: !autopilot.hdgHold })}
          disabled={crashed}
          className={`rounded py-1.5 text-[11px] font-telemetry font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
            autopilot.hdgHold && !autopilot.ilsMode
              ? 'bg-sky-500/25 text-sky-200 border-sky-400/60'
              : 'bg-slate-900/75 text-slate-400 border-white/10 hover:text-slate-200'
          }`}
          title="Heading Select Hold"
        >
          HDG
        </button>
        <button
          type="button"
          onClick={() => onUpdate({ altHold: !autopilot.altHold })}
          disabled={crashed}
          className={`rounded py-1.5 text-[11px] font-telemetry font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
            autopilot.altHold && !autopilot.ilsMode
              ? 'bg-sky-500/25 text-sky-200 border-sky-400/60'
              : 'bg-slate-900/75 text-slate-400 border-white/10 hover:text-slate-200'
          }`}
          title="Altitude Hold / Capture"
        >
          ALT
        </button>
        <button
          type="button"
          onClick={() => onUpdate({ vsHold: !autopilot.vsHold })}
          disabled={crashed}
          className={`rounded py-1.5 text-[11px] font-telemetry font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
            autopilot.vsHold && !autopilot.ilsMode
              ? 'bg-sky-500/25 text-sky-200 border-sky-400/60'
              : 'bg-slate-900/75 text-slate-400 border-white/10 hover:text-slate-200'
          }`}
          title="Vertical Speed Hold"
        >
          V/S
        </button>
      </div>

      {/* Numeric Target Controls: SPD / HDG / ALT / V/S */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {/* Target Speed */}
        <div className="hud-subpanel rounded-lg p-2">
          <div className="flex items-center justify-between text-[10px] font-telemetry text-slate-400">
            <span>IAS SPEED</span>
            <span className="text-amber-300 font-bold">{autopilot.targetSpeedKt} kt</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => onUpdate({ targetSpeedKt: autopilot.targetSpeedKt - 10 })}
              className="flex-1 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 py-1 text-slate-200 cursor-pointer"
              aria-label="Decrease target speed by 10 knots"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ targetSpeedKt: autopilot.targetSpeedKt + 10 })}
              className="flex-1 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 py-1 text-slate-200 cursor-pointer"
              aria-label="Increase target speed by 10 knots"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Target Heading */}
        <div className="hud-subpanel rounded-lg p-2">
          <div className="flex items-center justify-between text-[10px] font-telemetry text-slate-400">
            <span>HEADING</span>
            <span className="text-sky-300 font-bold">{formatHdg3(autopilot.targetHeadingDeg)}°</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => onUpdate({ targetHeadingDeg: autopilot.targetHeadingDeg - 15 })}
              className="rounded bg-slate-800 hover:bg-slate-700 px-1.5 py-1 text-[10px] font-telemetry text-slate-300 cursor-pointer"
            >
              -15
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ targetHeadingDeg: autopilot.targetHeadingDeg - 5 })}
              className="flex-1 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 py-1 text-slate-200 cursor-pointer"
              aria-label="Decrease target heading by 5 degrees"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ targetHeadingDeg: autopilot.targetHeadingDeg + 5 })}
              className="flex-1 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 py-1 text-slate-200 cursor-pointer"
              aria-label="Increase target heading by 5 degrees"
            >
              <Plus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ targetHeadingDeg: autopilot.targetHeadingDeg + 15 })}
              className="rounded bg-slate-800 hover:bg-slate-700 px-1.5 py-1 text-[10px] font-telemetry text-slate-300 cursor-pointer"
            >
              +15
            </button>
          </div>
        </div>

        {/* Target Altitude */}
        <div className="hud-subpanel rounded-lg p-2">
          <div className="flex items-center justify-between text-[10px] font-telemetry text-slate-400">
            <span>ALTITUDE</span>
            <span className="text-emerald-300 font-bold">{autopilot.targetAltitudeFt.toLocaleString()} ft</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => onUpdate({ targetAltitudeFt: autopilot.targetAltitudeFt - 500 })}
              className="flex-1 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 py-1 text-slate-200 cursor-pointer"
              aria-label="Decrease target altitude by 500 feet"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ targetAltitudeFt: autopilot.targetAltitudeFt + 500 })}
              className="flex-1 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 py-1 text-slate-200 cursor-pointer"
              aria-label="Increase target altitude by 500 feet"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Target Vertical Speed */}
        <div className="hud-subpanel rounded-lg p-2">
          <div className="flex items-center justify-between text-[10px] font-telemetry text-slate-400">
            <span>VERT SPEED</span>
            <span className="text-slate-100 font-bold">
              {autopilot.targetVsFpm >= 0 ? `+${autopilot.targetVsFpm}` : autopilot.targetVsFpm}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => onUpdate({ targetVsFpm: autopilot.targetVsFpm - 200 })}
              className="flex-1 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 py-1 text-slate-200 cursor-pointer"
              aria-label="Decrease vertical speed by 200 fpm"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ targetVsFpm: autopilot.targetVsFpm + 200 })}
              className="flex-1 flex items-center justify-center rounded bg-slate-800 hover:bg-slate-700 py-1 text-slate-200 cursor-pointer"
              aria-label="Increase vertical speed by 200 fpm"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* ILS / CAT-III Autoland & Live PAPI Glideslope Section */}
      <div className="mt-2.5 pt-2.5 border-t border-white/10">
        <div className="flex items-center justify-between gap-2">
          <span className="font-telemetry text-[10px] font-semibold tracking-wider text-slate-300 uppercase">
            ILS Autoland · {rwyPreset.airport}
          </span>
          <span className="font-telemetry text-[10px] text-slate-400">
            DME {autopilot.ilsDistanceNm.toFixed(1)} NM
          </span>
        </div>

        {/* Runway Selector + APP ILS Engage */}
        <div className="mt-1.5 flex items-center gap-1">
          <div className="flex-1 grid grid-cols-4 gap-0.5 rounded bg-slate-900/80 p-0.5 border border-white/10">
            {RUNWAY_OPTIONS.map((rwyId) => {
              const p = RUNWAY_END_PRESETS[rwyId];
              const active = autopilot.ilsRunway === rwyId;
              return (
                <button
                  key={rwyId}
                  type="button"
                  onClick={() => onUpdate({ ilsRunway: rwyId })}
                  className={`rounded py-1 text-[10px] font-telemetry font-semibold transition-colors cursor-pointer ${
                    active ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {p.shortLabel}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => onUpdate({ ilsMode: !autopilot.ilsMode })}
            disabled={crashed}
            className={`rounded px-2.5 py-1.5 text-[11px] font-telemetry font-bold border transition-colors cursor-pointer whitespace-nowrap ${
              autopilot.ilsMode
                ? 'bg-fuchsia-500 text-slate-950 border-fuchsia-300'
                : 'bg-fuchsia-500/18 text-fuchsia-200 border-fuchsia-400/50 hover:bg-fuchsia-500/30'
            }`}
            title="Engage ILS Localizer + 3.0° Glideslope Autoland"
          >
            {autopilot.ilsMode ? `ILS ${autopilot.ilsPhase}` : 'ILS APP'}
          </button>
        </div>

        {/* Live Localizer (LOC) & Glideslope (GS) Deviation Scales */}
        <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] font-telemetry">
          <div className="hud-subpanel rounded px-2 py-1.5">
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span>LOC</span>
              <span className="text-fuchsia-300">{rwyPreset.label}</span>
            </div>
            <div className="relative h-2 rounded-full bg-slate-800 border border-white/10">
              <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-slate-400/70" />
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-fuchsia-400"
                style={{ left: `${locPct}%` }}
              />
            </div>
          </div>

          <div className="hud-subpanel rounded px-2 py-1.5">
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span>GS 3.0°</span>
              <span className="text-fuchsia-300">{papi.glideAngleDeg.toFixed(1)}°</span>
            </div>
            <div className="relative h-2 rounded-full bg-slate-800 border border-white/10">
              <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-slate-400/70" />
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-fuchsia-400"
                style={{ left: `${gsPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Live 4-Light Optical PAPI Readout */}
        <div className="mt-2 flex items-center justify-between hud-subpanel rounded px-2.5 py-1.5 text-[10px] font-telemetry">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">PAPI</span>
            <div className="flex items-center gap-1" aria-label={`PAPI lights ${papi.label}`}>
              {[0, 1, 2, 3].map((idx) => {
                // Left-to-right display: white lights on left, red lights on right (matches real PAPI!)
                const isWhite = idx < papi.whiteCount;
                return (
                  <span
                    key={idx}
                    className={`inline-block w-2.5 h-2.5 rounded-full border ${
                      isWhite
                        ? 'bg-slate-50 border-white shadow-[0_0_6px_rgba(255,255,255,0.85)]'
                        : 'bg-red-500 border-red-300 shadow-[0_0_6px_rgba(239,68,68,0.85)]'
                    }`}
                  />
                );
              })}
            </div>
          </div>
          <span
            className={
              papi.whiteCount === 2
                ? 'text-emerald-300 font-semibold'
                : papi.whiteCount > 2
                  ? 'text-sky-200 font-semibold'
                  : 'text-red-300 font-semibold'
            }
          >
            {papi.runwayId ? `${RUNWAY_END_PRESETS[papi.runwayId].shortLabel} · ${papi.label}` : 'STANDBY'}
          </span>
        </div>
      </div>
    </div>
  );
}
