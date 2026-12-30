import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  CloudLightning,
  CloudRain,
  CloudSun,
  Crosshair,
  Flame,
  Gamepad2,
  Gauge,
  Lightbulb,
  Moon,
  Plane,
  Radio,
  RefreshCw,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AIRCRAFT_SPECS } from '../sim/aircraft';
import { RUNWAY_END_PRESETS } from '../sim/terrain';
import type {
  AircraftType,
  AtcCommandId,
  AutopilotSettings,
  RunwayEndId,
  RunwaySpawnAction,
  TelemetrySnapshot,
} from '../sim/types';
import { ArtificialHorizon } from './ArtificialHorizon';
import { AtcPanel } from './AtcPanel';
import { AutopilotPanel } from './AutopilotPanel';
import { RadarMiniMap } from './RadarMiniMap';
import { WeatherPanel } from './WeatherPanel';

interface FlightHUDProps {
  telemetry: TelemetrySnapshot;
  muted: boolean;
  showKeybinds: boolean;
  showAutopilotPanel: boolean;
  showAtcPanel: boolean;
  showWeatherPanel: boolean;
  onSelectAircraft: (type: AircraftType) => void;
  onToggleCamera: () => void;
  onToggleTimeOfDay: () => void;
  onToggleAircraftLights: () => void;
  onToggleAutopilotPanel: () => void;
  onToggleAtcPanel: () => void;
  onToggleWeatherPanel: () => void;
  onChangeRainIntensity: (value: number) => void;
  onChangeCloudCoverage: (value: number) => void;
  onToggleAutopilotMaster: () => void;
  onUpdateAutopilot: (patch: Partial<AutopilotSettings>) => void;
  onSyncAutopilot: () => void;
  onSendAtcCommand: (cmd: AtcCommandId, runwayId: RunwayEndId) => void;
  onToggleFlaps: () => void;
  onToggleGear: () => void;
  onFireRocket: () => void;
  onCannonFireChange: (active: boolean) => void;
  onRearmWeapons: () => void;
  onOpenHotasSettings: () => void;
  onToggleMute: () => void;
  onToggleKeybinds: () => void;
  onResetRunway: () => void;
  onLaunchCruise: () => void;
  onTeleportRunway: (runwayId: RunwayEndId, action: RunwaySpawnAction) => void;
  onSetThrottle: (value: number) => void;
  onFocusCanvas: () => void;
}

function formatHeading(deg: number): string {
  const rounded = Math.round(deg) % 360;
  const val = rounded <= 0 ? 360 : rounded;
  return String(val).padStart(3, '0');
}

function normalizeDeltaDeg(target: number, current: number): number {
  let d = ((target - current + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

function cardinalLabel(deg: number): string | null {
  const norm = ((deg % 360) + 360) % 360;
  if (norm === 0) return 'N';
  if (norm === 90) return 'E';
  if (norm === 180) return 'S';
  if (norm === 270) return 'W';
  return null;
}

export function FlightHUD({
  telemetry,
  muted,
  showKeybinds,
  showAutopilotPanel,
  showAtcPanel,
  showWeatherPanel,
  onSelectAircraft,
  onToggleCamera,
  onToggleTimeOfDay,
  onToggleAircraftLights,
  onToggleAutopilotPanel,
  onToggleAtcPanel,
  onToggleWeatherPanel,
  onChangeRainIntensity,
  onChangeCloudCoverage,
  onToggleAutopilotMaster,
  onUpdateAutopilot,
  onSyncAutopilot,
  onSendAtcCommand,
  onToggleFlaps,
  onToggleGear,
  onFireRocket,
  onCannonFireChange,
  onRearmWeapons,
  onOpenHotasSettings,
  onToggleMute,
  onToggleKeybinds,
  onResetRunway,
  onLaunchCruise,
  onTeleportRunway,
  onSetThrottle,
  onFocusCanvas,
}: FlightHUDProps) {
  const spec = AIRCRAFT_SPECS[telemetry.aircraftType];
  const heading = telemetry.headingDeg;
  const baseTick = Math.floor(heading / 10) * 10;
  const compassTicks: number[] = [];
  for (let offset = -50; offset <= 50; offset += 10) {
    compassTicks.push(baseTick + offset);
  }

  // Relative bearing to active sky ring for heading bug
  const ringDeltaDeg = normalizeDeltaDeg(telemetry.nextRingBearingDeg, heading);
  const clampedBugDeg = Math.max(-44, Math.min(44, ringDeltaDeg));

  const speedPct = Math.min(100, (telemetry.airspeedKnots / spec.hudMaxSpeedKt) * 100);
  const highSpeedThreshold = spec.hudMaxSpeedKt * 0.88;
  const vsiClamped = Math.max(-2000, Math.min(2000, telemetry.verticalSpeedFpm));
  const vsiBarPct = (Math.abs(vsiClamped) / 2000) * 50;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-4">
      {/* F-16 Fighter HUD Aiming Pipper Reticle (unobtrusive center gunsite) */}
      {spec.hasWeapons && !telemetry.crashed && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <svg
            width="132"
            height="132"
            viewBox="0 0 132 132"
            className="opacity-80"
            aria-hidden="true"
          >
            {/* Outer fighter reticle arcs */}
            <path
              d="M 42 22 A 48 48 0 0 1 90 22"
              fill="none"
              stroke="#34d399"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <path
              d="M 90 110 A 48 48 0 0 1 42 110"
              fill="none"
              stroke="#34d399"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            {/* Horizontal & vertical gunsite ticks */}
            <line x1="20" y1="66" x2="48" y2="66" stroke="#34d399" strokeWidth="1.4" />
            <line x1="84" y1="66" x2="112" y2="66" stroke="#34d399" strokeWidth="1.4" />
            <line x1="66" y1="24" x2="66" y2="48" stroke="#34d399" strokeWidth="1.4" />
            <line x1="66" y1="84" x2="66" y2="108" stroke="#34d399" strokeWidth="1.4" />
            {/* Center pipper ring & dot */}
            <circle cx="66" cy="66" r="10" fill="none" stroke="#34d399" strokeWidth="1.2" strokeOpacity="0.85" />
            <circle cx="66" cy="66" r="2.2" fill={telemetry.rocketsRemaining > 0 ? '#fbbf24' : '#34d399'} />
          </svg>
        </div>
      )}

      {/* TOP BAR: Compass Tape (Center) + Compact Action Controls (Right) */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Minimal Identifier + Ring Course Progress + Top-Down Radar Mini-Map */}
        <div className="flex flex-col items-start gap-2">
          <div className="hud-panel pointer-events-auto rounded-lg px-3.5 py-2">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="font-display text-sm font-semibold tracking-wide text-slate-100">AeroVista</span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="font-telemetry text-[11px] font-medium text-sky-300">{spec.name}</span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-300 font-telemetry whitespace-nowrap">
              <span>
                Rings <strong className="text-amber-400">{telemetry.ringsCleared}</strong>/{telemetry.totalRings}
              </span>
              {telemetry.ringsCleared < telemetry.totalRings && (
                <>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span>Next {Math.round(telemetry.nextRingDistanceM)} m</span>
                </>
              )}
            </div>
          </div>

          <RadarMiniMap
            aircraftType={telemetry.aircraftType}
            positionX={telemetry.positionX}
            positionZ={telemetry.positionZ}
            headingDeg={telemetry.headingDeg}
            rings={telemetry.radarRings}
            activeRingIndex={telemetry.activeRingIndex}
            ringsCleared={telemetry.ringsCleared}
            totalRings={telemetry.totalRings}
            crashed={telemetry.crashed}
            onTeleportRunway={onTeleportRunway}
            onFocusCanvas={onFocusCanvas}
          />

          {showAtcPanel && (
            <AtcPanel
              atc={telemetry.atc}
              defaultRunway={telemetry.autopilot.ilsRunway}
              onSendCommand={onSendAtcCommand}
              onClose={onToggleAtcPanel}
            />
          )}
        </div>

        {/* Top-Center Scrolling Aviation Heading Tape + Live PAPI Approach Strip */}
        <div className="hidden md:flex flex-col items-center gap-1.5">
          <div className="hud-panel flex flex-col items-center rounded-lg px-4 py-1.5 w-[310px] overflow-hidden">
            <div className="relative w-full h-7 overflow-hidden">
              {/* Center lubber line */}
              <div className="absolute left-1/2 top-0 bottom-0 w-[1.5px] -translate-x-1/2 bg-amber-400 z-10" />

              {/* Next Sky Ring Bearing Bug */}
              {telemetry.ringsCleared < telemetry.totalRings && (
                <div
                  className="absolute top-0.5 z-10 -translate-x-1/2 text-[10px] leading-none text-amber-400"
                  style={{ left: `${50 + (clampedBugDeg / 45) * 46}%` }}
                  title="Bearing to next sky ring"
                >
                  ◆
                </div>
              )}

              {/* Degree Ticks */}
              {compassTicks.map((tickDeg) => {
                const delta = tickDeg - heading;
                const leftPct = 50 + (delta / 45) * 46;
                const norm = ((tickDeg % 360) + 360) % 360;
                const card = cardinalLabel(norm);
                const isMajor = norm % 30 === 0;

                return (
                  <div
                    key={tickDeg}
                    className="absolute bottom-0 -translate-x-1/2 flex flex-col items-center"
                    style={{ left: `${leftPct}%` }}
                  >
                    {(card || isMajor) && (
                      <span
                        className={`font-telemetry text-[10px] leading-none mb-0.5 ${
                          card ? 'text-sky-300 font-semibold' : 'text-slate-300'
                        }`}
                      >
                        {card ?? String(norm / 10).padStart(2, '0')}
                      </span>
                    )}
                    <div className={`w-[1px] ${isMajor ? 'h-2.5 bg-slate-200' : 'h-1.5 bg-slate-400/70'}`} />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-xs font-telemetry text-slate-200 border-t border-white/10 pt-1 mt-0.5 w-full justify-center">
              <span className="text-slate-400">HDG</span>
              <span className="text-amber-400 font-semibold text-sm">{formatHeading(heading)}°</span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span className="text-slate-300">{telemetry.onGround ? 'GND' : 'AIR'}</span>
              {telemetry.autopilot.engaged && (
                <>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="text-emerald-300 font-bold">
                    {telemetry.autopilot.ilsMode ? `ILS ${telemetry.autopilot.ilsPhase}` : 'AP'}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Live Optical PAPI Approach Glideslope Strip when approaching any runway */}
          {telemetry.papi.runwayId && !telemetry.onGround && !telemetry.crashed && (
            <div className="hud-panel flex items-center gap-2.5 rounded-lg px-3 py-1 text-[11px] font-telemetry">
              <span className="text-slate-400">
                PAPI {RUNWAY_END_PRESETS[telemetry.papi.runwayId].shortLabel}
              </span>
              <div className="flex items-center gap-1">
                {[0, 1, 2, 3].map((idx) => {
                  const isWhite = idx < telemetry.papi.whiteCount;
                  return (
                    <span
                      key={idx}
                      className={`inline-block w-2.5 h-2.5 rounded-full border ${
                        isWhite ? 'bg-slate-50 border-white' : 'bg-red-500 border-red-300'
                      }`}
                    />
                  );
                })}
              </div>
              <span
                className={
                  telemetry.papi.whiteCount === 2
                    ? 'text-emerald-300 font-semibold'
                    : telemetry.papi.whiteCount > 2
                      ? 'text-sky-200 font-semibold'
                      : 'text-red-300 font-semibold'
                }
              >
                {telemetry.papi.label} ({telemetry.papi.glideAngleDeg.toFixed(1)}°)
              </span>
            </div>
          )}
        </div>

        {/* Top-Right Compact Controls Strip + Autopilot MCP Drawer */}
        <div className="flex flex-col items-end gap-2">
          <div className="hud-panel pointer-events-auto flex flex-wrap items-center justify-end gap-1 rounded-lg p-1">
            {/* Compact Aircraft Switcher: Prop vs 737 Jet vs F-16 Fighter */}
            <div className="flex items-center rounded-md bg-slate-900/75 p-0.5 border border-white/10">
              <button
                type="button"
                onClick={() => onSelectAircraft('prop')}
                className={`rounded px-2 py-1 text-[11px] font-telemetry font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  telemetry.aircraftType === 'prop'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
                title="Switch to SkyTourer Prop"
              >
                Prop
              </button>
              <button
                type="button"
                onClick={() => onSelectAircraft('jet737')}
                className={`rounded px-2 py-1 text-[11px] font-telemetry font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  telemetry.aircraftType === 'jet737'
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
                title="Switch to AeroJet 737 Twin-Turbofan Airliner"
              >
                737
              </button>
              <button
                type="button"
                onClick={() => onSelectAircraft('f16')}
                className={`rounded px-2 py-1 text-[11px] font-telemetry font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  telemetry.aircraftType === 'f16'
                    ? 'bg-emerald-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
                title="Switch to Viper F-16 Fighter Jet (Rockets, 20mm Cannon & Retractable Gear)"
              >
                F-16
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleAutopilotPanel}
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-telemetry font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                telemetry.autopilot.engaged
                  ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/60 hover:bg-emerald-500/35'
                  : showAutopilotPanel
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                    : 'border-transparent text-slate-200 hover:bg-white/10'
              }`}
              title="Open Autopilot & ILS Panel (Key A toggles AP)"
            >
              <Gauge className="w-3.5 h-3.5" />
              <span>AP</span>
            </button>

            <button
              type="button"
              onClick={onToggleAtcPanel}
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-telemetry font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                showAtcPanel
                  ? 'bg-sky-500/25 text-sky-200 border-sky-400/60'
                  : 'border-transparent text-slate-200 hover:bg-white/10'
              }`}
              title="Open ATC Radio Comms (U)"
            >
              <Radio className="w-3.5 h-3.5 text-sky-300" />
              <span>ATC</span>
            </button>

            <button
              type="button"
              onClick={onToggleWeatherPanel}
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-telemetry font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                showWeatherPanel || telemetry.rainIntensity > 0.04
                  ? 'bg-sky-500/25 text-sky-200 border-sky-400/60 hover:bg-sky-500/35'
                  : 'border-transparent text-slate-200 hover:bg-white/10'
              }`}
              title="Wetter & Wolken Schieberegler öffnen (M)"
            >
              {telemetry.rainIntensity >= 0.72 ? (
                <CloudLightning className="w-3.5 h-3.5 text-amber-300" />
              ) : telemetry.rainIntensity >= 0.04 ? (
                <CloudRain className="w-3.5 h-3.5 text-sky-300" />
              ) : (
                <CloudSun className="w-3.5 h-3.5 text-sky-300" />
              )}
              <span className="hidden lg:inline">Wetter</span>
            </button>

            <button
              type="button"
              onClick={onToggleTimeOfDay}
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                telemetry.timeOfDay === 'night'
                  ? 'bg-indigo-500/25 text-indigo-200 border-indigo-400/55 hover:bg-indigo-500/35'
                  : 'border-transparent text-slate-200 hover:bg-white/10'
              }`}
              title="Switch Day / Night Mode (N)"
            >
              {telemetry.timeOfDay === 'night' ? (
                <Moon className="w-3.5 h-3.5 text-indigo-300" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-amber-300" />
              )}
              <span className="hidden lg:inline">{telemetry.timeOfDay === 'night' ? 'Night' : 'Day'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleAircraftLights}
              className={`flex items-center justify-center rounded-md p-1.5 transition-colors shrink-0 cursor-pointer border ${
                telemetry.aircraftLightsOn
                  ? 'bg-amber-500/20 text-amber-300 border-amber-400/50 hover:bg-amber-500/30'
                  : 'border-transparent text-slate-400 hover:bg-white/10 hover:text-slate-200'
              }`}
              title={telemetry.aircraftLightsOn ? 'Aircraft Lights ON (L)' : 'Aircraft Lights OFF (L)'}
              aria-label="Toggle Aircraft Exterior Lights"
            >
              <Lightbulb className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleCamera}
              className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Switch Camera (C) · Hold Right-Click to Look Around"
            >
              <Camera className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden xl:inline">{telemetry.cameraMode === 'chase' ? 'Chase' : 'Cockpit'}</span>
            </button>

            <button
              type="button"
              onClick={onLaunchCruise}
              className="hidden sm:flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Start Mid-Air Cruise"
            >
              <Plane className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden xl:inline">Mid-Air</span>
            </button>

            <button
              type="button"
              onClick={onResetRunway}
              className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Reset to Runway 36 (R)"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-300" />
            </button>

            <button
              type="button"
              onClick={onOpenHotasSettings}
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                telemetry.hotasConnected
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50 hover:bg-emerald-500/30'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
              title="Logitech X56 H.O.T.A.S. & Joystick Settings"
            >
              <Gamepad2 className={`w-3.5 h-3.5 ${telemetry.hotasConnected ? 'text-emerald-300' : 'text-slate-300'}`} />
              <span className="hidden 2xl:inline">{telemetry.hotasLabel ?? 'HOTAS'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              className="flex items-center justify-center rounded-md p-1.5 text-slate-200 hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
              aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
            </button>
          </div>

          {showWeatherPanel && (
            <WeatherPanel
              rainIntensity={telemetry.rainIntensity}
              cloudCoverage={telemetry.cloudCoverage}
              onChangeRain={onChangeRainIntensity}
              onChangeClouds={onChangeCloudCoverage}
              onClose={onToggleWeatherPanel}
            />
          )}

          {showAutopilotPanel && (
            <AutopilotPanel
              autopilot={telemetry.autopilot}
              papi={telemetry.papi}
              crashed={telemetry.crashed}
              onToggleMaster={onToggleAutopilotMaster}
              onUpdate={onUpdateAutopilot}
              onSync={onSyncAutopilot}
              onClose={onToggleAutopilotPanel}
            />
          )}
        </div>
      </div>

      {/* UPPER-CENTER ALERT SLOT (Crash / Stall Banner / Flight Event Notice) */}
      <div className="flex flex-col items-center gap-2 my-auto pointer-events-none">
        {telemetry.crashed && (
          <div
            role="alert"
            className="pointer-events-auto hud-panel rounded-xl border-red-400/70 bg-slate-950/88 px-6 py-4 text-center max-w-md shadow-2xl"
          >
            <div className="flex items-center justify-center gap-2 text-red-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span className="font-display text-base font-bold tracking-wider uppercase">
                {telemetry.crashType === 'water' ? 'Water Ditching' : 'Aircraft Crashed'}
              </span>
            </div>
            <div className="mt-1 text-sm font-medium text-slate-100">
              {telemetry.crashReason ?? 'Airframe Impact'}
            </div>
            <div className="mt-1.5 flex items-center justify-center gap-2 text-xs font-telemetry text-slate-300">
              <span>Impact {telemetry.impactSpeedKnots} kt</span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span>Sink {telemetry.impactSinkFpm.toLocaleString()} fpm</span>
              <span className="text-slate-500" aria-hidden="true">·</span>
              <span>Damage {telemetry.airframeDamage}%</span>
            </div>
            <div className="mt-4 flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onResetRunway}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Runway (R)</span>
              </button>
              <button
                type="button"
                onClick={onLaunchCruise}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/20 hover:bg-sky-500/30 px-4 py-2 text-xs font-semibold text-sky-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plane className="w-3.5 h-3.5" />
                <span>Mid-Air Cruise</span>
              </button>
            </div>
          </div>
        )}

        {!telemetry.crashed && telemetry.isStalling && (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-lg border border-red-400/70 bg-red-950/88 px-5 py-2.5 text-red-100 shadow-lg"
          >
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2.5">
              <span className="font-display text-sm font-bold tracking-wider text-red-200">STALL WARNING</span>
              <span className="text-xs text-red-100/90">
                Lower nose (W / ↑) and add throttle (Shift / Z)
              </span>
            </div>
          </div>
        )}

        {!telemetry.crashed &&
          !telemetry.isStalling &&
          spec.hasRetractableGear &&
          !telemetry.onGround &&
          !telemetry.gearDeployed &&
          telemetry.aglFt < 260 &&
          telemetry.verticalSpeedFpm < -120 && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-amber-400/70 bg-amber-950/88 px-4 py-2 text-xs font-semibold text-amber-100 shadow-lg"
            >
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>LANDING GEAR UP — press G to lower gear before touchdown</span>
            </div>
          )}

        {!telemetry.crashed &&
          !telemetry.isStalling &&
          telemetry.onGround &&
          telemetry.airspeedKnots >= spec.rotateSpeedKnots && (
            <div className="hud-panel rounded-lg border-amber-400/50 px-4 py-1.5 text-xs font-semibold text-amber-300">
              Rotate speed reached — hold S or ↓ to pull up and lift off
            </div>
          )}

        {!telemetry.crashed &&
          !telemetry.isStalling &&
          !(telemetry.onGround && telemetry.airspeedKnots >= spec.rotateSpeedKnots) &&
          telemetry.lastEventMessage && (
            <div className="hud-panel rounded-lg px-4 py-1.5 text-xs font-medium text-sky-100">
              {telemetry.lastEventMessage}
            </div>
          )}
      </div>

      {/* BOTTOM UNIFIED AVIATION INSTRUMENT DOCK */}
      <div className="flex flex-col items-center gap-1.5 w-full">
        {/* Collapse / Expand Keybind Guide Tab */}
        <button
          type="button"
          onClick={onToggleKeybinds}
          className="hud-panel pointer-events-auto flex items-center gap-1.5 rounded-t-md px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          {showKeybinds ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span>{showKeybinds ? 'Hide Keybinds (H)' : 'Show Keybinds (H)'}</span>
        </button>

        <div className="hud-panel pointer-events-auto w-full max-w-[920px] rounded-xl px-4 py-3">
          <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto_1fr_1fr] items-center gap-3 sm:gap-4">
            {/* 1. Airspeed & AoA */}
            <div className="hud-subpanel rounded-lg px-3 py-2.5 flex flex-col justify-between h-full">
              <div className="flex items-baseline justify-between text-[11px] text-slate-400">
                <span>Airspeed</span>
                <span className="font-telemetry">IAS</span>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span
                  className={`font-telemetry text-2xl sm:text-3xl font-bold leading-none ${
                    telemetry.isStalling ? 'text-red-400' : 'text-slate-50'
                  }`}
                >
                  {Math.round(telemetry.airspeedKnots)}
                </span>
                <span className="text-xs text-slate-400 font-telemetry">kt</span>
              </div>
              {/* Airspeed Tape Bar */}
              <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    telemetry.isStalling
                      ? 'bg-red-500'
                      : telemetry.airspeedKnots > highSpeedThreshold
                        ? 'bg-amber-400'
                        : 'bg-sky-400'
                  }`}
                  style={{ width: `${speedPct}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] font-telemetry text-slate-400">
                <span>AoA {telemetry.aoaDeg.toFixed(1)}°</span>
                <span>{telemetry.gForce.toFixed(1)} G</span>
              </div>
            </div>

            {/* 2. Throttle, Flaps, Gear & Brakes */}
            <div className="hud-subpanel rounded-lg px-3 py-2.5 flex flex-col justify-between h-full">
              <div className="flex items-baseline justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span>Throttle</span>
                  {telemetry.afterburnerActive && (
                    <span className="rounded bg-orange-500/25 border border-orange-400/60 px-1 py-0.2 text-[9px] font-telemetry font-bold text-orange-300">
                      AB
                    </span>
                  )}
                </span>
                <span className="font-telemetry text-slate-100 font-semibold">{telemetry.throttlePct}%</span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={telemetry.throttlePct}
                  onChange={(e) => onSetThrottle(Number(e.target.value) / 100)}
                  aria-label="Throttle percentage"
                  className="w-full h-1.5 accent-amber-400 cursor-pointer"
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={onToggleFlaps}
                  className={`flex-1 rounded px-1.5 py-1 text-[11px] font-telemetry font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    telemetry.flapsDeployed
                      ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                      : 'bg-slate-800/80 text-slate-300 border border-white/10 hover:bg-slate-700/80'
                  }`}
                >
                  FLP {telemetry.flapsDeployed ? '20°' : 'UP'}
                </button>
                {spec.hasRetractableGear && (
                  <button
                    type="button"
                    onClick={onToggleGear}
                    title="Toggle Landing Gear (G)"
                    className={`flex-1 rounded px-1.5 py-1 text-[11px] font-telemetry font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      telemetry.gearDeployed
                        ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                        : 'bg-amber-500/20 text-amber-200 border border-amber-400/50 hover:bg-amber-500/30'
                    }`}
                  >
                    GEAR {telemetry.gearDeployed ? 'DN' : 'UP'}
                  </button>
                )}
                <span
                  className={`px-1.5 py-1 rounded text-[11px] font-telemetry font-semibold border whitespace-nowrap ${
                    telemetry.brakesActive
                      ? 'bg-rose-500/25 text-rose-200 border-rose-400/60'
                      : 'bg-slate-900/60 text-slate-400 border-white/10'
                  }`}
                >
                  BRK {telemetry.brakesActive ? 'ON' : 'OFF'}
                </span>
              </div>
            </div>

            {/* 3. Live SVG Artificial Horizon */}
            <div className="col-span-2 sm:col-span-1 flex justify-center">
              <ArtificialHorizon
                pitchDeg={telemetry.pitchDeg}
                rollDeg={telemetry.rollDeg}
                isStalling={telemetry.isStalling}
              />
            </div>

            {/* 4. Altitude */}
            <div className="hud-subpanel rounded-lg px-3 py-2.5 flex flex-col justify-between h-full">
              <div className="flex items-baseline justify-between text-[11px] text-slate-400">
                <span>Altitude</span>
                <span className="font-telemetry">MSL</span>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-telemetry text-2xl sm:text-3xl font-bold leading-none text-slate-50">
                  {Math.round(telemetry.altitudeFt).toLocaleString()}
                </span>
                <span className="text-xs text-slate-400 font-telemetry">ft</span>
              </div>
              <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-between text-[11px] font-telemetry text-slate-300">
                <span>AGL {Math.round(telemetry.aglFt)} ft</span>
                <span className="md:hidden">HDG {formatHeading(heading)}°</span>
              </div>
            </div>

            {/* 5. Vertical Speed (VSI) */}
            <div className="hud-subpanel rounded-lg px-3 py-2.5 flex flex-col justify-between h-full">
              <div className="flex items-baseline justify-between text-[11px] text-slate-400">
                <span>Vertical Speed</span>
                <span className="font-telemetry">VSI</span>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span
                  className={`font-telemetry text-xl sm:text-2xl font-bold leading-none ${
                    telemetry.verticalSpeedFpm > 80
                      ? 'text-emerald-300'
                      : telemetry.verticalSpeedFpm < -80
                        ? 'text-amber-300'
                        : 'text-slate-100'
                  }`}
                >
                  {telemetry.verticalSpeedFpm >= 0
                    ? `+${Math.round(telemetry.verticalSpeedFpm)}`
                    : Math.round(telemetry.verticalSpeedFpm)}
                </span>
                <span className="text-[11px] text-slate-400 font-telemetry">fpm</span>
              </div>
              {/* Centered VSI bar */}
              <div className="mt-2 relative h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div className="absolute left-1/2 top-0 bottom-0 w-[1px] bg-slate-400/60" />
                <div
                  className={`absolute top-0 bottom-0 ${
                    vsiClamped >= 0 ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                  style={{
                    left: vsiClamped >= 0 ? '50%' : `${50 - vsiBarPct}%`,
                    width: `${vsiBarPct}%`,
                  }}
                />
              </div>
              <div className="mt-1.5 text-[11px] font-telemetry text-slate-400">
                {telemetry.onGround
                  ? 'On Ground'
                  : telemetry.verticalSpeedFpm > 120
                    ? 'Climbing'
                    : telemetry.verticalSpeedFpm < -120
                      ? 'Descending'
                      : 'Level Flight'}
              </div>
            </div>
          </div>

          {/* F-16 Fighter Ordnance & Destruction Control Strip */}
          {spec.hasWeapons && (
            <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-telemetry">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">RKTS</span>
                  <div className="flex items-center gap-0.5" aria-label={`${telemetry.rocketsRemaining} of ${telemetry.maxRockets} rockets remaining`}>
                    {Array.from({ length: telemetry.maxRockets }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`inline-block w-1.5 h-3.5 rounded-[1px] ${
                          idx < telemetry.rocketsRemaining ? 'bg-amber-400' : 'bg-slate-700/80'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-semibold text-amber-300">
                    {telemetry.rocketsRemaining}/{telemetry.maxRockets}
                  </span>
                </div>

                <span className="text-slate-600" aria-hidden="true">·</span>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">20MM</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      telemetry.ammoRemaining > 80 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {telemetry.ammoRemaining}/{telemetry.maxAmmo}
                  </span>
                </div>

                <span className="text-slate-600" aria-hidden="true">·</span>

                <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  <span className="text-slate-400">TARGETS</span>
                  <span className="font-semibold text-orange-300">
                    {telemetry.destroyedBuildings}/{telemetry.totalBuildings}
                  </span>
                  {telemetry.destroyedTrees > 0 && (
                    <span className="text-slate-400">({telemetry.destroyedTrees} trees)</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onFireRocket}
                  disabled={telemetry.crashed}
                  className="inline-flex items-center gap-1 rounded bg-amber-500/25 hover:bg-amber-500/40 disabled:opacity-40 border border-amber-400/60 px-2.5 py-1 text-[11px] font-telemetry font-semibold text-amber-200 transition-colors cursor-pointer whitespace-nowrap"
                  title="Launch Rocket (Space)"
                >
                  <Flame className="w-3 h-3 text-amber-300" />
                  <span>Rocket (Space)</span>
                </button>
                <button
                  type="button"
                  onMouseDown={() => onCannonFireChange(true)}
                  onMouseUp={() => onCannonFireChange(false)}
                  onMouseLeave={() => onCannonFireChange(false)}
                  onTouchStart={() => onCannonFireChange(true)}
                  onTouchEnd={() => onCannonFireChange(false)}
                  disabled={telemetry.crashed}
                  className="inline-flex items-center gap-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 disabled:opacity-40 border border-emerald-400/55 px-2.5 py-1 text-[11px] font-telemetry font-semibold text-emerald-200 transition-colors cursor-pointer whitespace-nowrap"
                  title="Hold to fire 20mm Vulcan Cannon (V or Left-Click)"
                >
                  <Crosshair className="w-3 h-3 text-emerald-300" />
                  <span>20mm (V)</span>
                </button>
                <button
                  type="button"
                  onClick={onRearmWeapons}
                  disabled={telemetry.crashed}
                  className="inline-flex items-center gap-1 rounded bg-slate-800/80 hover:bg-slate-700/80 disabled:opacity-40 border border-white/15 px-2 py-1 text-[11px] font-telemetry font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                  title="Reload Rockets & 20mm Ammo (T)"
                >
                  <RefreshCw className="w-3 h-3 text-sky-300" />
                  <span>Rearm (T)</span>
                </button>
              </div>
            </div>
          )}

          {/* Compact Collapsible Keybind Guide */}
          {showKeybinds && (
            <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 text-[11px] text-slate-300">
              <span>
                <kbd className="font-telemetry text-slate-100 font-semibold">W/S</kbd> or{' '}
                <kbd className="font-telemetry text-slate-100 font-semibold">↑/↓</kbd> Pitch
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-slate-100 font-semibold">←/→</kbd> Roll
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-slate-100 font-semibold">Q/E</kbd> Yaw
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-slate-100 font-semibold">Shift/Ctrl</kbd> Throttle
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-emerald-300 font-semibold">A</kbd> Autopilot/ILS
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-sky-300 font-semibold">U</kbd> ATC
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-sky-300 font-semibold">M</kbd> Wetter
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-indigo-300 font-semibold">N</kbd> Night
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-amber-300 font-semibold">L</kbd> Lights
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-slate-100 font-semibold">RMB</kbd> Look
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-slate-100 font-semibold">F/G/B</kbd> Flaps/Gear/Brk
              </span>
              {spec.hasWeapons && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span>
                    <kbd className="font-telemetry text-amber-300 font-semibold">Space/V/T</kbd> Weapons
                  </span>
                </>
              )}
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                <kbd className="font-telemetry text-slate-100 font-semibold">C/R</kbd> Cam/Reset
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
