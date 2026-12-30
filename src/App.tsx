import { useCallback, useEffect, useRef, useState } from 'react';
import { FlightHUD } from './components/FlightHUD';
import { HotasSettingsModal } from './components/HotasSettingsModal';
import { LaunchOverlay } from './components/LaunchOverlay';
import { FlightEngine } from './sim/FlightEngine';
import { createLogitechX56Preset, type HotasConfig, type HotasDiagnostics } from './sim/hotas';
import type {
  AircraftType,
  AtcCommandId,
  AutopilotSettings,
  LaunchMode,
  RunwayEndId,
  RunwaySpawnAction,
  TelemetrySnapshot,
} from './sim/types';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  aircraftType: 'prop',
  airspeedKnots: 0,
  altitudeFt: 0,
  aglFt: 0,
  verticalSpeedFpm: 0,
  headingDeg: 360,
  pitchDeg: 0,
  rollDeg: 0,
  aoaDeg: 0,
  gForce: 1,
  throttlePct: 0,
  flapsDeployed: false,
  gearDeployed: true,
  brakesActive: false,
  onGround: true,
  isStalling: false,
  hardLanding: false,
  crashed: false,
  crashType: 'none',
  crashReason: null,
  impactSpeedKnots: 0,
  impactSinkFpm: 0,
  airframeDamage: 0,
  cameraMode: 'chase',
  timeOfDay: 'day',
  aircraftLightsOn: true,
  rainIntensity: 0,
  cloudCoverage: 0.48,
  ringsCleared: 0,
  totalRings: 12,
  activeRingIndex: 0,
  nextRingDistanceM: 765,
  nextRingBearingDeg: 360,
  positionX: 0,
  positionZ: 245,
  radarRings: [],
  lastEventMessage: null,
  rocketsRemaining: 0,
  maxRockets: 0,
  ammoRemaining: 0,
  maxAmmo: 0,
  afterburnerActive: false,
  destroyedBuildings: 0,
  totalBuildings: 0,
  destroyedTrees: 0,
  hotasConnected: false,
  hotasLabel: null,
  autopilot: {
    engaged: false,
    autoThrottle: true,
    hdgHold: true,
    altHold: true,
    vsHold: false,
    ilsMode: false,
    ilsRunway: 'rwy36',
    targetSpeedKt: 95,
    targetHeadingDeg: 360,
    targetAltitudeFt: 1500,
    targetVsFpm: 700,
    ilsPhase: 'OFF',
    locDeviationDots: 0,
    gsDeviationDots: 0,
    ilsDistanceNm: 0,
    ilsSignalValid: false,
  },
  atc: {
    activeFrequency: '118.40 TWR',
    clearanceStatus: 'Standing by on Valley Tower 118.40',
    clearedRunway: null,
    messages: [],
  },
  papi: {
    runwayId: null,
    whiteCount: 2,
    glideAngleDeg: 3.0,
    label: '2W 2R',
  },
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FlightEngine | null>(null);

  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showKeybinds, setShowKeybinds] = useState(true);
  const [showAutopilotPanel, setShowAutopilotPanel] = useState(false);
  const [showAtcPanel, setShowAtcPanel] = useState(false);
  const [showWeatherPanel, setShowWeatherPanel] = useState(false);
  const [hotasModalOpen, setHotasModalOpen] = useState(false);
  const [hotasConfig, setHotasConfig] = useState<HotasConfig>(() => createLogitechX56Preset());
  const [webglError, setWebglError] = useState(false);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    let engine: FlightEngine | null = null;
    try {
      engine = new FlightEngine(mountEl, {
        onTelemetry: (snapshot) => setTelemetry(snapshot),
        onWebGLContextLost: () => setWebglError(true),
      });
      engineRef.current = engine;
      setHotasConfig(engine.getHotasConfig());
    } catch {
      setWebglError(true);
    }

    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keyboard shortcuts: 'H' keybind strip, 'U' ATC Radio drawer, 'M' Weather panel, 'A' auto-reveals Autopilot MCP panel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || !started) return;
      if (e.code === 'KeyH') {
        setShowKeybinds((prev) => !prev);
      } else if (e.code === 'KeyU') {
        setShowAtcPanel((prev) => !prev);
      } else if (e.code === 'KeyM') {
        setShowWeatherPanel((prev) => !prev);
      } else if (e.code === 'KeyA') {
        setShowAutopilotPanel(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [started]);

  const handleStart = useCallback((mode: LaunchMode) => {
    setStarted(true);
    engineRef.current?.startFlight(mode);
  }, []);

  const handleToggleCamera = useCallback(() => {
    engineRef.current?.toggleCamera();
    engineRef.current?.focusCanvas();
  }, []);

  const handleToggleTimeOfDay = useCallback(() => {
    engineRef.current?.toggleTimeOfDay();
    if (started) {
      engineRef.current?.focusCanvas();
    }
  }, [started]);

  const handleToggleAircraftLights = useCallback(() => {
    engineRef.current?.toggleAircraftLights();
    engineRef.current?.focusCanvas();
  }, []);

  const handleToggleAutopilotPanel = useCallback(() => {
    setShowAutopilotPanel((prev) => !prev);
    engineRef.current?.focusCanvas();
  }, []);

  const handleToggleAtcPanel = useCallback(() => {
    setShowAtcPanel((prev) => !prev);
    engineRef.current?.focusCanvas();
  }, []);

  const handleToggleWeatherPanel = useCallback(() => {
    setShowWeatherPanel((prev) => !prev);
    engineRef.current?.focusCanvas();
  }, []);

  const handleChangeRainIntensity = useCallback((value: number) => {
    engineRef.current?.setRainIntensity(value);
  }, []);

  const handleChangeCloudCoverage = useCallback((value: number) => {
    engineRef.current?.setCloudCoverage(value);
  }, []);

  const handleToggleAutopilotMaster = useCallback(() => {
    engineRef.current?.toggleAutopilot();
    engineRef.current?.focusCanvas();
  }, []);

  const handleUpdateAutopilot = useCallback((patch: Partial<AutopilotSettings>) => {
    engineRef.current?.updateAutopilot(patch);
    engineRef.current?.focusCanvas();
  }, []);

  const handleSyncAutopilot = useCallback(() => {
    engineRef.current?.syncAutopilot();
    engineRef.current?.focusCanvas();
  }, []);

  const handleSendAtcCommand = useCallback((cmd: AtcCommandId, runwayId: RunwayEndId) => {
    engineRef.current?.sendAtcCommand(cmd, runwayId);
    engineRef.current?.focusCanvas();
  }, []);

  const handleToggleFlaps = useCallback(() => {
    engineRef.current?.toggleFlaps();
    engineRef.current?.focusCanvas();
  }, []);

  const handleToggleGear = useCallback(() => {
    engineRef.current?.toggleLandingGear();
    engineRef.current?.focusCanvas();
  }, []);

  const handleFireRocket = useCallback(() => {
    engineRef.current?.fireRocket();
    engineRef.current?.focusCanvas();
  }, []);

  const handleCannonFireChange = useCallback((active: boolean) => {
    engineRef.current?.setCannonFiring(active);
    if (!active) {
      engineRef.current?.focusCanvas();
    }
  }, []);

  const handleRearmWeapons = useCallback(() => {
    engineRef.current?.rearmWeapons(false);
    engineRef.current?.focusCanvas();
  }, []);

  const handleOpenHotasSettings = useCallback(() => {
    const engine = engineRef.current;
    if (engine) {
      setHotasConfig(engine.getHotasConfig());
      engine.setHotasSettingsOpen(true);
    }
    setHotasModalOpen(true);
  }, []);

  const handleCloseHotasSettings = useCallback(() => {
    setHotasModalOpen(false);
    engineRef.current?.setHotasSettingsOpen(false);
    if (started) {
      engineRef.current?.focusCanvas();
    }
  }, [started]);

  const handleChangeHotasConfig = useCallback((next: HotasConfig) => {
    setHotasConfig(next);
    engineRef.current?.updateHotasConfig(next);
  }, []);

  const handleApplyX56Preset = useCallback(() => {
    const engine = engineRef.current;
    if (engine) {
      setHotasConfig(engine.applyLogitechX56Preset());
    } else {
      setHotasConfig(createLogitechX56Preset());
    }
  }, []);

  const handleGetHotasDiagnostics = useCallback((): HotasDiagnostics => {
    if (engineRef.current) {
      return engineRef.current.getHotasDiagnostics();
    }
    return {
      devices: [],
      stickDevice: null,
      throttleDevice: null,
      stickRawAxes: [],
      throttleRawAxes: [],
      stickPressedButtons: [],
      throttlePressedButtons: [],
      processed: { roll: 0, pitch: 0, yaw: 0, throttlePct: null, throttleLocked: true },
    };
  }, []);

  const handleToggleMute = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setMuted(engine.toggleMute());
    engine.focusCanvas();
  }, []);

  const handleResetRunway = useCallback(() => {
    engineRef.current?.resetFlight('runway');
    engineRef.current?.focusCanvas();
  }, []);

  const handleLaunchCruise = useCallback(() => {
    engineRef.current?.resetFlight('cruise');
    engineRef.current?.focusCanvas();
  }, []);

  const handleTeleportRunway = useCallback((runwayId: RunwayEndId, action: RunwaySpawnAction) => {
    engineRef.current?.teleportToRunway(runwayId, action);
  }, []);

  const handleSelectAircraft = useCallback((type: AircraftType) => {
    engineRef.current?.setAircraftType(type);
  }, []);

  const handleToggleKeybinds = useCallback(() => {
    setShowKeybinds((prev) => !prev);
    engineRef.current?.focusCanvas();
  }, []);

  const handleSetThrottle = useCallback((value: number) => {
    engineRef.current?.setThrottle(value);
    engineRef.current?.focusCanvas();
  }, []);

  const handleCanvasClick = useCallback(() => {
    if (started) {
      engineRef.current?.focusCanvas();
    }
  }, [started]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-slate-950">
      {/* Isolated Full-Viewport WebGL Container */}
      <div
        ref={canvasMountRef}
        onClick={handleCanvasClick}
        className="absolute inset-0 w-full h-full"
      />

      {/* Graceful WebGL Fallback */}
      {webglError && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950 p-6 text-center">
          <div className="hud-panel max-w-md rounded-xl p-6">
            <h2 className="font-display text-xl font-semibold text-white">WebGL Context Unavailable</h2>
            <p className="mt-2 text-sm text-slate-300">
              Hardware or WebGL2 graphics could not be initialized in this browser context. Reload the page or enable
              WebGL to launch the 3D flight simulator.
            </p>
          </div>
        </div>
      )}

      {/* Launch Overlay (shown prior to Start Flight / Quick Launch) */}
      {!started && !webglError && (
        <LaunchOverlay
          aircraftType={telemetry.aircraftType}
          timeOfDay={telemetry.timeOfDay}
          rainIntensity={telemetry.rainIntensity}
          cloudCoverage={telemetry.cloudCoverage}
          hotasConnected={telemetry.hotasConnected}
          hotasLabel={telemetry.hotasLabel}
          onSelectAircraft={handleSelectAircraft}
          onToggleTimeOfDay={handleToggleTimeOfDay}
          onChangeRainIntensity={handleChangeRainIntensity}
          onChangeCloudCoverage={handleChangeCloudCoverage}
          onOpenHotasSettings={handleOpenHotasSettings}
          onStart={handleStart}
        />
      )}

      {/* Active Translucent Aviation HUD */}
      {started && !webglError && (
        <FlightHUD
          telemetry={telemetry}
          muted={muted}
          showKeybinds={showKeybinds}
          showAutopilotPanel={showAutopilotPanel}
          showAtcPanel={showAtcPanel}
          showWeatherPanel={showWeatherPanel}
          onSelectAircraft={handleSelectAircraft}
          onToggleCamera={handleToggleCamera}
          onToggleTimeOfDay={handleToggleTimeOfDay}
          onToggleAircraftLights={handleToggleAircraftLights}
          onToggleAutopilotPanel={handleToggleAutopilotPanel}
          onToggleAtcPanel={handleToggleAtcPanel}
          onToggleWeatherPanel={handleToggleWeatherPanel}
          onChangeRainIntensity={handleChangeRainIntensity}
          onChangeCloudCoverage={handleChangeCloudCoverage}
          onToggleAutopilotMaster={handleToggleAutopilotMaster}
          onUpdateAutopilot={handleUpdateAutopilot}
          onSyncAutopilot={handleSyncAutopilot}
          onSendAtcCommand={handleSendAtcCommand}
          onToggleFlaps={handleToggleFlaps}
          onToggleGear={handleToggleGear}
          onFireRocket={handleFireRocket}
          onCannonFireChange={handleCannonFireChange}
          onRearmWeapons={handleRearmWeapons}
          onOpenHotasSettings={handleOpenHotasSettings}
          onToggleMute={handleToggleMute}
          onToggleKeybinds={handleToggleKeybinds}
          onResetRunway={handleResetRunway}
          onLaunchCruise={handleLaunchCruise}
          onTeleportRunway={handleTeleportRunway}
          onSetThrottle={handleSetThrottle}
          onFocusCanvas={handleCanvasClick}
        />
      )}

      {/* Logitech X56 H.O.T.A.S. & Joystick Calibration Modal */}
      {hotasModalOpen && (
        <HotasSettingsModal
          config={hotasConfig}
          getDiagnostics={handleGetHotasDiagnostics}
          onChangeConfig={handleChangeHotasConfig}
          onApplyX56Preset={handleApplyX56Preset}
          onClose={handleCloseHotasSettings}
        />
      )}
    </main>
  );
}
