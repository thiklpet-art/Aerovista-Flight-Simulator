import { Cloud, CloudRain, Gamepad2, Moon, Plane, Play, Sun } from 'lucide-react';
import { AIRCRAFT_SPECS } from '../sim/aircraft';
import type { AircraftType, LaunchMode, TimeOfDay } from '../sim/types';
import { getCloudLabel, getRainLabel } from './WeatherPanel';

interface LaunchOverlayProps {
  aircraftType: AircraftType;
  timeOfDay: TimeOfDay;
  rainIntensity: number;
  cloudCoverage: number;
  hotasConnected: boolean;
  hotasLabel: string | null;
  onSelectAircraft: (type: AircraftType) => void;
  onToggleTimeOfDay: () => void;
  onChangeRainIntensity: (value: number) => void;
  onChangeCloudCoverage: (value: number) => void;
  onOpenHotasSettings: () => void;
  onStart: (mode: LaunchMode) => void;
}

const AIRCRAFT_OPTIONS: AircraftType[] = ['prop', 'jet737', 'f16'];

export function LaunchOverlay({
  aircraftType,
  timeOfDay,
  rainIntensity,
  cloudCoverage,
  hotasConnected,
  hotasLabel,
  onSelectAircraft,
  onToggleTimeOfDay,
  onChangeRainIntensity,
  onChangeCloudCoverage,
  onOpenHotasSettings,
  onStart,
}: LaunchOverlayProps) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/42">
      <div className="hud-panel w-full max-w-xl rounded-xl p-6 sm:p-7 text-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-telemetry tracking-wider text-amber-400">
            Runway 36 · Alpine Valley Airfield
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleTimeOfDay}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-telemetry font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                timeOfDay === 'night'
                  ? 'border-indigo-400/60 bg-indigo-500/25 text-indigo-200 hover:bg-indigo-500/35'
                  : 'border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              }`}
              title="Switch Day / Night Mode (N)"
            >
              {timeOfDay === 'night' ? <Moon className="w-3.5 h-3.5 text-indigo-300" /> : <Sun className="w-3.5 h-3.5 text-amber-300" />}
              <span>{timeOfDay === 'night' ? 'Night' : 'Day'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenHotasSettings}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-telemetry font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                hotasConnected
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                  : 'border-white/15 bg-slate-900/70 text-slate-200 hover:border-sky-400/50 hover:text-sky-200'
              }`}
            >
              <Gamepad2 className={`w-3.5 h-3.5 ${hotasConnected ? 'text-emerald-300' : 'text-sky-300'}`} />
              <span>{hotasConnected ? `${hotasLabel ?? 'HOTAS'} Ready` : 'X56 / HOTAS'}</span>
            </button>
          </div>
        </div>

        <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
          AeroVista Flight Simulator
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          6-DOF fixed-wing aerodynamics, Autopilot &amp; CAT-III ILS Autoland, optical PAPI lights, ATC radio, and Day/Night alpine flying.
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

        {/* Live Weather & Cloud Sliders */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-white/12 bg-slate-900/65 px-3 py-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 font-medium text-slate-200">
                <CloudRain className="w-3.5 h-3.5 text-sky-300" />
                <span>Wetter / Regen</span>
              </span>
              <span className="font-telemetry font-semibold text-sky-200">
                {getRainLabel(rainIntensity)} ({Math.round(rainIntensity * 100)}%)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(rainIntensity * 100)}
              onChange={(e) => onChangeRainIntensity(Number(e.target.value) / 100)}
              aria-label="Wetter und Regen Intensität"
              className="mt-1.5 w-full h-1.5 accent-sky-400 cursor-pointer"
            />
          </div>

          <div className="rounded-lg border border-white/12 bg-slate-900/65 px-3 py-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 font-medium text-slate-200">
                <Cloud className="w-3.5 h-3.5 text-slate-200" />
                <span>Wolken</span>
              </span>
              <span className="font-telemetry font-semibold text-slate-100">
                {getCloudLabel(cloudCoverage)} ({Math.round(cloudCoverage * 100)}%)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(cloudCoverage * 100)}
              onChange={(e) => onChangeCloudCoverage(Number(e.target.value) / 100)}
              aria-label="Wolkenbedeckung"
              className="mt-1.5 w-full h-1.5 accent-amber-400 cursor-pointer"
            />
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
            <span className="text-slate-400">Pitch / Roll</span>
            <span className="font-telemetry text-slate-100">W/S · ↑/↓ · ←/→</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Yaw / Throttle</span>
            <span className="font-telemetry text-slate-100">Q/E · Shift/Ctrl</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Autopilot &amp; ILS</span>
            <span className="font-telemetry text-emerald-300">A · MCP Panel</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Free-Look Camera</span>
            <span className="font-telemetry text-sky-300">Hold Right-Click</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Night / Lights / ATC</span>
            <span className="font-telemetry text-amber-300">N / L / U</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">F-16 Rocket / 20mm</span>
            <span className="font-telemetry text-emerald-300">Space / V / T</span>
          </div>
        </div>
      </div>
    </div>
  );
}
