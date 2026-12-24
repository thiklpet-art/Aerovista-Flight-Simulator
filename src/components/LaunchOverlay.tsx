import { Plane, Play } from 'lucide-react';
import { AIRCRAFT_SPECS } from '../sim/aircraft';
import type { AircraftType, LaunchMode } from '../sim/types';

interface LaunchOverlayProps {
  aircraftType: AircraftType;
  onSelectAircraft: (type: AircraftType) => void;
  onStart: (mode: LaunchMode) => void;
}

const AIRCRAFT_OPTIONS: AircraftType[] = ['prop', 'jet737', 'f16'];

export function LaunchOverlay({ aircraftType, onSelectAircraft, onStart }: LaunchOverlayProps) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/42">
      <div className="hud-panel w-full max-w-xl rounded-xl p-6 sm:p-7 text-slate-100">
        <div className="text-xs font-telemetry tracking-wider text-amber-400">
          Runway 36 · Alpine Valley Airfield
        </div>
        <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
          AeroVista Flight Simulator
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          6-DOF fixed-wing aerodynamics, two alpine runways, destructible valleys &amp; compounds, and three distinct aircraft.
        </p>

        {/* Aircraft Selector */}
        <div className="mt-5">
          <div className="text-[11px] font-telemetry uppercase tracking-wider text-slate-400 mb-2">
            Select Aircraft
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {AIRCRAFT_OPTIONS.map((type) => {
              const spec = AIRCRAFT_SPECS[type];
              const active = aircraftType === type;
              const speedTag = type === 'f16' ? '285 kt' : type === 'jet737' ? '160 kt' : '95 kt';
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => onSelectAircraft(type)}
                  className={`rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-amber-400/80 bg-amber-500/18 text-white'
                      : 'border-white/12 bg-slate-900/65 text-slate-300 hover:border-white/25 hover:bg-slate-800/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold leading-tight">{spec.name}</span>
                    <span
                      className={`font-telemetry text-[10px] font-semibold shrink-0 ${
                        active ? 'text-amber-300' : 'text-slate-400'
                      }`}
                    >
                      {speedTag}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 leading-tight">{spec.subtitle}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Primary & Secondary Launch Actions */}
        <div className="mt-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <button
            type="button"
            onClick={() => onStart('runway')}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 px-5 py-3 text-sm font-semibold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Start Flight</span>
          </button>

          <button
            type="button"
            onClick={() => onStart('cruise')}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-sky-400/45 bg-sky-500/18 hover:bg-sky-500/28 px-5 py-3 text-sm font-semibold text-sky-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plane className="w-4 h-4 text-sky-300" />
            <span>Quick Launch: Mid-Air Cruise</span>
          </button>
        </div>

        {/* Concise Flight Controls Overview */}
        <div className="mt-5 pt-4 border-t border-white/12 grid grid-cols-2 gap-x-6 gap-y-2 text-xs text-slate-300">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Pitch Down / Up</span>
            <span className="font-telemetry text-slate-100">W/S · ↑/↓</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Roll Left / Right</span>
            <span className="font-telemetry text-slate-100">A/D · ←/→</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Yaw / Rudder</span>
            <span className="font-telemetry text-slate-100">Q / E</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Throttle Up / Down</span>
            <span className="font-telemetry text-slate-100">Shift/Ctrl · Z/X</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Flaps / Gear / Brakes</span>
            <span className="font-telemetry text-slate-100">F / G / B</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">F-16 Rocket / 20mm / Rearm</span>
            <span className="font-telemetry text-emerald-300">Space / V / T</span>
          </div>
        </div>
      </div>
    </div>
  );
}
