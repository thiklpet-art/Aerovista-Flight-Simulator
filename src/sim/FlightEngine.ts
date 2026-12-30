import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AIRCRAFT_SPECS, createAircraftModel, type AircraftModel } from './aircraft';
import { AtcRadioController } from './atc';
import { FlightAudioEngine } from './audio';
import { AutopilotController } from './autopilot';
import { FlightEffectsManager } from './effects';
import {
  formatDeviceLabel,
  HotasController,
  type HotasConfig,
  type HotasDiagnostics,
  type HotasPollResult,
} from './hotas';
import {
  createInitialFlightState,
  FIXED_DT,
  resetFlightState,
  spawnFlightAtRunway,
  stepFlightPhysics,
} from './physics';
import { createFlightPostProcessor, type FlightPostProcessor } from './postProcessing';
import { isOnSecondRunway, RUNWAY_END_PRESETS, surfaceHeightAt } from './terrain';
import type {
  AircraftType,
  AtcCommandId,
  AutopilotSettings,
  CameraMode,
  ControlInputs,
  FlightPhysicsState,
  LaunchMode,
  PapiTelemetry,
  RunwayEndId,
  RunwaySpawnAction,
  TelemetrySnapshot,
  TimeOfDay,
} from './types';
import { FlightWeaponsManager } from './weapons';
import { createWorld, HORIZON_FOG_COLOR, type WorldHandles } from './world';

// Pre-allocated math objects for zero GC in render loop
const _camTargetPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _camOffset = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _cockpitPos = new THREE.Vector3();
const _cockpitLook = new THREE.Vector3();
const _toRing = new THREE.Vector3();
const _sunOffset = new THREE.Vector3();
const _sunDirBlend = new THREE.Vector3();
const _lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _lookQuat = new THREE.Quaternion();
const _orbitForward = new THREE.Vector3();

// Day / Night lighting & atmosphere transition palettes
const DAY_SUN_COLOR = new THREE.Color(0xfff3d6);
const NIGHT_MOON_COLOR = new THREE.Color(0x9bb8e8);
const DAY_HEMI_SKY = new THREE.Color(0x98ccf8);
const NIGHT_HEMI_SKY = new THREE.Color(0x1e355c);
const DAY_HEMI_GROUND = new THREE.Color(0x4f6845);
const NIGHT_HEMI_GROUND = new THREE.Color(0x0d1522);
const DAY_FOG_COLOR = new THREE.Color(HORIZON_FOG_COLOR);
const NIGHT_FOG_COLOR = new THREE.Color(0x0a1326);
const DAY_CLOUD_FOG_COLOR = new THREE.Color(0xeaf2fa);
const NIGHT_CLOUD_FOG_COLOR = new THREE.Color(0x1d2d47);
const STORM_DAY_FOG_COLOR = new THREE.Color(0x6d7f92);
const STORM_NIGHT_FOG_COLOR = new THREE.Color(0x080f1c);
const STORM_SUN_COLOR = new THREE.Color(0x9fb0c4);
const STORM_HEMI_SKY = new THREE.Color(0x5b6d82);
const LIGHTNING_LIGHT_COLOR = new THREE.Color(0xcce2ff);

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export interface FlightEngineCallbacks {
  onTelemetry: (snapshot: TelemetrySnapshot) => void;
  onWebGLContextLost?: () => void;
}

export class FlightEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private postProcessor: FlightPostProcessor;
  private world: WorldHandles;
  private aircraft: AircraftModel;
  private effects: FlightEffectsManager;
  private weapons: FlightWeaponsManager;
  private state: FlightPhysicsState;
  private audio: FlightAudioEngine;
  private autopilot: AutopilotController;
  private atc: AtcRadioController;
  private hotas: HotasController;
  private lastHotas: HotasPollResult;
  private hotasSettingsOpen = false;
  private callbacks: FlightEngineCallbacks;

  private isSoftwareGl: boolean;
  private aircraftType: AircraftType = 'prop';
  private cameraMode: CameraMode = 'chase';
  private timeOfDay: TimeOfDay = 'day';
  private nightFactor = 0;
  private aircraftLightsOn = true;
  private rainIntensity = 0; // 0..1 live weather / rain slider
  private cloudCoverage = 0.48; // 0..1 live cloud coverage slider
  private lightningFlash = 0;
  private latestPapi: PapiTelemetry = { runwayId: null, whiteCount: 2, glideAngleDeg: 3.0, label: '2W 2R' };
  private chaseCamPos = new THREE.Vector3(0, 6, 260);
  private chaseCamVel = new THREE.Vector3();
  private chaseLookAt = new THREE.Vector3(0, 2, 230);
  private cameraShake = 0;

  // Right-Mouse-Button (RMB) Free-Look Camera State
  private rmbLookActive = false;
  private rmbLastX = 0;
  private rmbLastY = 0;
  private lookYawOffset = 0;
  private lookPitchOffset = 0;

  private activeRingIndex = 0;
  private ringsCleared = 0;
  private lastEventMessage: string | null = null;
  private eventMessageTimer = 0;

  private started = false;
  private keys = new Set<string>();
  private flapsState = false;
  private gearState = true;
  private rocketsRemaining = 0;
  private ammoRemaining = 0;
  private rocketCooldown = 0;
  private cannonCooldown = 0;
  private cannonFiringUi = false;
  private cannonFiringMouse = false;
  private muzzleFlashTimer = 0;
  private nextHardpointIndex = 0;
  private frameId = 0;
  private destroyed = false;
  private lastTimeMs = 0;
  private elapsed = 0;
  private physicsAccumulator = 0;
  private telemetryTimer = 0;
  private cloudImmersion = 0;
  private baseFogColor = new THREE.Color(HORIZON_FOG_COLOR);
  private cloudFogColor = new THREE.Color(0xeaf2fa);

  private envRT: THREE.WebGLRenderTarget | null = null;

  constructor(container: HTMLElement, callbacks: FlightEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.audio = new FlightAudioEngine();
    this.autopilot = new AutopilotController();
    this.atc = new AtcRadioController();
    this.hotas = new HotasController();
    this.lastHotas = this.hotas.poll();

    // Renderer configured per Three.js studio rendering & software-WebGL standards
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.tabIndex = 0;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.outline = 'none';
    container.appendChild(canvas);

    // Scene + Horizon-matched Exponential Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(HORIZON_FOG_COLOR);
    this.scene.fog = new THREE.FogExp2(HORIZON_FOG_COLOR, 0.00052);

    // Studio IBL Environment Map for crisp metallic & glass reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    // Camera
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.15, 4200);

    // Warm Sunlight + Cool Sky/Ground Hemisphere Lighting Rig (interpolated dynamically for Night Mode)
    this.hemiLight = new THREE.HemisphereLight(0x98ccf8, 0x4f6845, 0.88);
    this.scene.add(this.hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff3d6, 2.25);
    sunLight.castShadow = !this.isSoftwareGl;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 360;
    const d = 55;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
    this.scene.add(sunLight);
    this.scene.add(sunLight.target);
    this.sunLight = sunLight;

    // Build World & Aircraft
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.world = createWorld(maxAniso, this.isSoftwareGl);
    this.scene.add(this.world.group);

    this.aircraft = createAircraftModel(this.aircraftType, this.isSoftwareGl);
    this.scene.add(this.aircraft.root);
    this.scene.add(this.aircraft.contactShadow);

    this.effects = new FlightEffectsManager(this.world.sunDirection, HORIZON_FOG_COLOR, this.isSoftwareGl);
    this.scene.add(this.effects.group);

    this.weapons = new FlightWeaponsManager();
    this.scene.add(this.weapons.group);

    // HDR Emissive Bloom + Velocity/Rotation Aviation Motion Blur Composer
    const initW = container.clientWidth || window.innerWidth;
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    this.postProcessor = createFlightPostProcessor(
      this.renderer,
      this.scene,
      this.camera,
      initW,
      initH,
      this.isSoftwareGl,
    );

    // Initial Flight State on Runway 36
    this.state = createInitialFlightState('runway', this.aircraftType);
    this.autopilot.reset(this.state);
    this.audio.setAircraftType(this.aircraftType);
    this.rearmWeapons(true);
    this.syncAircraftTransform();
    this.snapCameraImmediate();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind Listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    canvas.addEventListener('mousedown', this.handleCanvasMouseDown);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('mousemove', this.handleWindowMouseMove);
    window.addEventListener('mouseup', this.handleWindowMouseUp);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);

    // Emit initial telemetry & begin animation loop
    this.emitTelemetry();
    this.lastTimeMs = performance.now();
    this.tick();
  }

  public startFlight(mode: LaunchMode): void {
    this.started = true;
    this.audio.unlock();
    this.resetFlight(mode);
    this.focusCanvas();
  }

  public focusCanvas(): void {
    this.renderer.domElement.focus();
  }

  public resetFlight(mode: LaunchMode = 'runway'): void {
    resetFlightState(this.state, mode);
    this.flapsState = false;
    this.gearState = this.state.gearDeployed;
    this.keys.clear();
    this.cannonFiringUi = false;
    this.cannonFiringMouse = false;
    this.rmbLookActive = false;
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
    this.muzzleFlashTimer = 0;
    this.cameraShake = 0;
    this.cloudImmersion = 0;
    this.effects.reset();
    this.weapons.reset();
    this.world.resetDestruction();
    this.autopilot.reset(this.state);
    this.atc.reset();
    this.hotas.lockThrottleUntilMove();
    this.rearmWeapons(true);
    this.aircraft.setCrashedVisual(false);
    this.aircraft.setMuzzleFlash(false);
    this.aircraft.snapLandingGear(this.gearState);
    this.aircraft.setCockpitViewMode(this.cameraMode === 'cockpit');

    // Reset sky ring course
    this.ringsCleared = 0;
    this.activeRingIndex = 0;
    for (const r of this.world.rings) {
      r.config.cleared = false;
    }

    this.setEventMessage(
      mode === 'cruise'
        ? this.aircraftType === 'f16'
          ? 'Viper F-16 armed — Space launches rockets · V or Click fires 20mm Vulcan'
          : 'Mid-Air Cruise active — fly through the amber sky rings'
        : 'Positioned on Runway 36 — hold Shift or Z for full throttle',
      4.2,
    );

    this.syncAircraftTransform();
    this.snapCameraImmediate();
    this.emitTelemetry();
  }

  public setAircraftType(type: AircraftType): void {
    if (this.aircraftType === type) return;

    const prevSpec = AIRCRAFT_SPECS[this.aircraftType];
    const nextSpec = AIRCRAFT_SPECS[type];
    this.aircraftType = type;

    // Swap 3D aircraft model cleanly with full GPU disposal
    this.scene.remove(this.aircraft.root);
    this.scene.remove(this.aircraft.contactShadow);
    this.aircraft.dispose();

    this.aircraft = createAircraftModel(type, this.isSoftwareGl);
    this.scene.add(this.aircraft.root);
    this.scene.add(this.aircraft.contactShadow);
    this.aircraft.setCockpitViewMode(this.cameraMode === 'cockpit');

    this.state.aircraftType = type;
    this.audio.setAircraftType(type);

    if (!this.started) {
      // Update parked preview aircraft cleanly on Runway 36
      resetFlightState(this.state, 'runway');
      this.gearState = true;
    } else if (this.state.crashed) {
      this.resetFlight('runway');
      return;
    } else if (this.state.onGround) {
      // Adjust vertical height smoothly so tires rest flush on the runway
      this.state.position.y += nextSpec.gearHeight - prevSpec.gearHeight;
      this.gearState = true;
      this.state.gearDeployed = true;
    } else {
      // Mid-air swap: ensure safe minimum cruise airspeed for the newly selected aircraft
      const speed = this.state.velocity.length();
      const minSafeMs = nextSpec.approachSpeedMs * 1.15;
      if (speed < minSafeMs && speed > 1) {
        this.state.velocity.multiplyScalar(minSafeMs / speed);
      } else if (speed <= 1) {
        this.state.velocity.set(0, 0, -nextSpec.cruiseSpeedMs).applyQuaternion(this.state.quaternion);
      }
      this.state.throttle = Math.max(this.state.throttle, nextSpec.cruiseThrottle);
      this.state.engineRpm = this.state.throttle;
      this.gearState = !nextSpec.hasRetractableGear;
      this.state.gearDeployed = this.gearState;
    }

    this.cannonFiringUi = false;
    this.cannonFiringMouse = false;
    this.muzzleFlashTimer = 0;
    this.hotas.lockThrottleUntilMove();
    this.rearmWeapons(true);
    this.aircraft.snapLandingGear(this.gearState);

    this.audio.playClick();
    if (this.started) {
      this.setEventMessage(
        nextSpec.hasWeapons
          ? `Now flying ${nextSpec.name} — Space: Rockets · V/Click: 20mm Cannon · G: Gear`
          : `Now flying ${nextSpec.name} (${nextSpec.subtitle})`,
        3.8,
      );
    }

    this.syncAircraftTransform();
    this.snapCameraImmediate();
    this.emitTelemetry();
    if (this.started) {
      this.focusCanvas();
    }
  }

  public teleportToRunway(runwayId: RunwayEndId, action: RunwaySpawnAction): void {
    this.started = true;
    this.audio.unlock();
    this.audio.playClick();

    spawnFlightAtRunway(this.state, runwayId, action);
    this.flapsState = action === 'approach';
    this.gearState = this.state.gearDeployed;
    this.keys.clear();
    this.cannonFiringUi = false;
    this.cannonFiringMouse = false;
    this.rmbLookActive = false;
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
    this.muzzleFlashTimer = 0;
    this.cameraShake = 0;
    this.effects.reset();
    this.weapons.reset();
    this.autopilot.reset(this.state);
    this.autopilot.setIlsRunway(runwayId);
    this.atc.reset();
    this.hotas.lockThrottleUntilMove();
    this.rearmWeapons(true);
    this.aircraft.setCrashedVisual(false);
    this.aircraft.setMuzzleFlash(false);
    this.aircraft.snapLandingGear(this.gearState);
    this.aircraft.setCockpitViewMode(this.cameraMode === 'cockpit');

    const preset = RUNWAY_END_PRESETS[runwayId];
    const spec = AIRCRAFT_SPECS[this.aircraftType];
    const flybyKt = Math.round(spec.flybySpeedMs * 1.943844);
    if (action === 'takeoff') {
      this.setEventMessage(
        `Takeoff ready — ${preset.airport} (${preset.label}) · hold Shift or Z for throttle`,
        4.0,
      );
    } else if (action === 'approach') {
      this.setEventMessage(
        `Landing approach — ${preset.airport} (${preset.label}) · Flaps 20° · Gear DOWN`,
        4.0,
      );
    } else {
      this.setEventMessage(
        `Low fly-by lined up — ${preset.airport} (${preset.label}) · ${flybyKt} kt`,
        3.6,
      );
    }

    this.syncAircraftTransform();
    this.snapCameraImmediate();
    this.emitTelemetry();
    this.focusCanvas();
  }

  public toggleCamera(): void {
    this.cameraMode = this.cameraMode === 'chase' ? 'cockpit' : 'chase';
    this.aircraft.setCockpitViewMode(this.cameraMode === 'cockpit');
    this.audio.playClick();
    if (this.cameraMode === 'chase') {
      this.snapCameraImmediate();
    }
    this.emitTelemetry();
  }

  public toggleFlaps(): void {
    this.flapsState = !this.flapsState;
    this.audio.playFlapActuation(this.flapsState);
    this.setEventMessage(this.flapsState ? 'Flaps deployed (20°)' : 'Flaps retracted (UP)', 2.0);
    this.emitTelemetry();
  }

  public toggleTimeOfDay(): void {
    this.audio.unlock();
    this.timeOfDay = this.timeOfDay === 'day' ? 'night' : 'day';
    if (this.timeOfDay === 'night') {
      this.aircraftLightsOn = true;
    }
    this.audio.playClick();
    this.setEventMessage(
      this.timeOfDay === 'night'
        ? 'Night Mode active — Aircraft exterior & landing lights ON (L to toggle)'
        : 'Daylight Mode active',
      3.0,
    );
    this.emitTelemetry();
  }

  public toggleAircraftLights(): void {
    this.audio.unlock();
    this.aircraftLightsOn = !this.aircraftLightsOn;
    this.audio.playClick();
    this.setEventMessage(
      this.aircraftLightsOn ? 'Aircraft exterior & landing lights ON' : 'Aircraft exterior lights OFF',
      2.4,
    );
    this.emitTelemetry();
  }

  public toggleAutopilot(): void {
    this.audio.unlock();
    const res = this.autopilot.toggleMaster(this.state);
    this.audio.playAutopilotTone(res.engaged);
    this.setEventMessage(res.message, 3.6);
    this.emitTelemetry();
  }

  public updateAutopilot(patch: Partial<AutopilotSettings>): void {
    this.audio.unlock();
    const wasEngaged = this.autopilot.isEngaged();
    this.autopilot.updateSettings(patch, this.state);
    const nowEngaged = this.autopilot.isEngaged();
    if (wasEngaged !== nowEngaged) {
      this.audio.playAutopilotTone(nowEngaged);
    } else {
      this.audio.playClick();
    }
    if (patch.ilsMode === true) {
      const rwy = RUNWAY_END_PRESETS[this.autopilot.getIlsRunway()];
      this.setEventMessage(`ILS Autoland ARMED — ${rwy.airport} ${rwy.label} (3.0° GS & LOC)`, 3.8);
    }
    this.emitTelemetry();
  }

  public syncAutopilot(): void {
    this.audio.unlock();
    this.autopilot.syncToCurrentFlight(this.state);
    this.audio.playClick();
    this.setEventMessage('Autopilot SPD / HDG / ALT synced to current flight state', 2.4);
    this.emitTelemetry();
  }

  public setRainIntensity(value: number): void {
    this.audio.unlock();
    this.rainIntensity = THREE.MathUtils.clamp(value, 0, 1);
    this.emitTelemetry();
  }

  public setCloudCoverage(value: number): void {
    this.cloudCoverage = THREE.MathUtils.clamp(value, 0, 1);
    this.emitTelemetry();
  }

  public sendAtcCommand(cmd: AtcCommandId, runwayId?: RunwayEndId): void {
    this.audio.unlock();
    const targetRwy = runwayId ?? this.autopilot.getIlsRunway();
    this.audio.playAtcRadioBeep();
    const res = this.atc.executeCommand(
      cmd,
      this.state,
      targetRwy,
      this.timeOfDay,
      this.audio.isMuted(),
      this.rainIntensity,
      this.cloudCoverage,
    );
    if (res.clearedRunway) {
      this.autopilot.setIlsRunway(res.clearedRunway);
    }
    this.setEventMessage(res.eventMessage, 4.6);
    this.emitTelemetry();
  }

  public toggleLandingGear(): void {
    const spec = AIRCRAFT_SPECS[this.aircraftType];
    if (!spec.hasRetractableGear) {
      this.audio.playClick();
      this.setEventMessage(`${spec.name} has fixed landing gear`, 2.2);
      this.emitTelemetry();
      return;
    }

    if (this.state.onGround && this.gearState) {
      this.audio.playClick();
      this.setEventMessage('Cannot retract landing gear while on the ground', 2.4);
      this.emitTelemetry();
      return;
    }

    this.gearState = !this.gearState;
    this.state.gearDeployed = this.gearState;
    this.audio.playGearActuation(this.gearState);
    this.setEventMessage(
      this.gearState ? 'Landing Gear extending (DOWN & LOCKED)' : 'Landing Gear retracting (UP)',
      2.4,
    );
    this.emitTelemetry();
  }

  public fireRocket(): void {
    const spec = AIRCRAFT_SPECS[this.aircraftType];
    if (!this.started || this.state.crashed || !spec.hasWeapons) return;
    if (this.rocketCooldown > 0) return;

    if (this.rocketsRemaining <= 0) {
      this.audio.playClick();
      this.setEventMessage('Rockets depleted — press T or click Rearm to reload ordnance', 2.6);
      this.emitTelemetry();
      return;
    }

    const hardpoint = spec.rocketHardpoints[this.nextHardpointIndex % spec.rocketHardpoints.length];
    this.nextHardpointIndex++;
    this.rocketsRemaining--;
    this.rocketCooldown = 0.28;

    this.weapons.launchRocket(this.state.position, this.state.quaternion, this.state.velocity, hardpoint);
    this.aircraft.setLoadedRockets(this.rocketsRemaining);
    this.audio.playRocketLaunch();
    this.cameraShake = Math.max(this.cameraShake, 0.24);
    this.emitTelemetry();
  }

  public setCannonFiring(active: boolean): void {
    this.cannonFiringUi = active;
  }

  public rearmWeapons(silent = false): void {
    const spec = AIRCRAFT_SPECS[this.aircraftType];
    this.rocketsRemaining = spec.maxRockets;
    this.ammoRemaining = spec.maxAmmo;
    this.nextHardpointIndex = 0;
    this.rocketCooldown = 0;
    this.cannonCooldown = 0;
    this.aircraft.setLoadedRockets(this.rocketsRemaining);
    if (!silent && spec.hasWeapons) {
      this.audio.playReload();
      this.setEventMessage(`Ordnance rearmed — ${spec.maxRockets} Rockets · ${spec.maxAmmo}x 20mm Vulcan`, 2.8);
      this.emitTelemetry();
    }
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    this.atc.setVoiceEnabled(!next);
    return next;
  }

  public setThrottle(value: number): void {
    this.state.throttle = THREE.MathUtils.clamp(value, 0, 1);
    this.hotas.lockThrottleUntilMove();
    this.emitTelemetry();
  }

  public getHotasConfig(): HotasConfig {
    return this.hotas.getConfig();
  }

  public updateHotasConfig(config: HotasConfig): void {
    this.hotas.updateConfig(config);
    this.emitTelemetry();
  }

  public applyLogitechX56Preset(): HotasConfig {
    const preset = this.hotas.applyLogitechX56Preset();
    this.setEventMessage('Logitech X56 H.O.T.A.S. preset applied', 2.8);
    this.emitTelemetry();
    return preset;
  }

  public getHotasDiagnostics(): HotasDiagnostics {
    return this.hotas.getDiagnostics();
  }

  public setHotasSettingsOpen(open: boolean): void {
    this.hotasSettingsOpen = open;
    if (open) {
      this.cannonFiringUi = false;
      this.cannonFiringMouse = false;
    }
  }

  public isMuted(): boolean {
    return this.audio.isMuted();
  }

  private setEventMessage(msg: string, durationSec: number): void {
    this.lastEventMessage = msg;
    this.eventMessageTimer = durationSec;
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postProcessor.setSize(w, h);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onWebGLContextLost?.();
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.cannonFiringUi = false;
    this.cannonFiringMouse = false;
    this.rmbLookActive = false;
    this.renderer.domElement.style.cursor = '';
  };

  private handleGamepadConnected = (e: GamepadEvent): void => {
    this.lastHotas = this.hotas.poll();
    this.hotas.lockThrottleUntilMove();
    const label = formatDeviceLabel(e.gamepad.id);
    if (this.started) {
      this.setEventMessage(`Controller connected: ${label}`, 3.5);
    }
    this.emitTelemetry();
  };

  private handleGamepadDisconnected = (e: GamepadEvent): void => {
    this.lastHotas = this.hotas.poll();
    const label = formatDeviceLabel(e.gamepad.id);
    if (this.started) {
      this.setEventMessage(`Controller disconnected: ${label}`, 3.0);
    }
    this.emitTelemetry();
  };

  private handleCanvasMouseDown = (e: MouseEvent): void => {
    if (e.button === 2) {
      e.preventDefault();
      this.rmbLookActive = true;
      this.rmbLastX = e.clientX;
      this.rmbLastY = e.clientY;
      this.renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0 || !this.started || this.state.crashed) return;
    if (AIRCRAFT_SPECS[this.aircraftType].hasWeapons) {
      this.cannonFiringMouse = true;
    }
  };

  private handleWindowMouseMove = (e: MouseEvent): void => {
    if (!this.rmbLookActive) return;
    // If right mouse button was released outside viewport, stop looking cleanly
    if ((e.buttons & 2) === 0) {
      this.rmbLookActive = false;
      this.renderer.domElement.style.cursor = '';
      return;
    }
    const dx = e.clientX - this.rmbLastX;
    const dy = e.clientY - this.rmbLastY;
    this.rmbLastX = e.clientX;
    this.rmbLastY = e.clientY;

    const sensitivity = 0.0052;
    this.lookYawOffset -= dx * sensitivity;
    this.lookPitchOffset -= dy * sensitivity;

    if (this.cameraMode === 'cockpit') {
      this.lookYawOffset = THREE.MathUtils.clamp(this.lookYawOffset, -2.15, 2.15);
      this.lookPitchOffset = THREE.MathUtils.clamp(this.lookPitchOffset, -0.62, 1.02);
    } else {
      // Full 360-degree yaw orbit around aircraft in Chase / Preview view
      if (this.lookYawOffset > Math.PI) this.lookYawOffset -= Math.PI * 2;
      if (this.lookYawOffset < -Math.PI) this.lookYawOffset += Math.PI * 2;
      this.lookPitchOffset = THREE.MathUtils.clamp(this.lookPitchOffset, -0.58, 1.08);
    }
  };

  private handleWindowMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) {
      this.rmbLookActive = false;
      this.renderer.domElement.style.cursor = '';
    }
    if (e.button === 0) {
      this.cannonFiringMouse = false;
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    // Prevent browser/iframe scroll or unwanted defaults on flight keys
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (code === 'KeyN') {
        this.toggleTimeOfDay();
        return;
      }
      if (code === 'KeyL') {
        this.toggleAircraftLights();
        return;
      }
    }

    if (!this.started) return;

    if (!e.repeat) {
      if (code === 'KeyA') {
        this.toggleAutopilot();
      } else if (code === 'KeyF') {
        this.toggleFlaps();
      } else if (code === 'KeyG') {
        this.toggleLandingGear();
      } else if (code === 'Space' || code === 'KeyJ') {
        if (AIRCRAFT_SPECS[this.aircraftType].hasWeapons) {
          this.fireRocket();
        }
      } else if (code === 'KeyT') {
        if (AIRCRAFT_SPECS[this.aircraftType].hasWeapons) {
          this.rearmWeapons(false);
        }
      } else if (code === 'KeyC') {
        this.toggleCamera();
      } else if (code === 'KeyR') {
        this.resetFlight('runway');
      }
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readInputs(): ControlInputs {
    if (!this.started) {
      return {
        pitch: 0,
        roll: 0,
        yaw: 0,
        throttleDelta: 0,
        throttleTarget: null,
        brakes: false,
        flaps: false,
        gearDeployed: true,
      };
    }

    // W / ArrowUp = pitch nose down (push stick forward), S / ArrowDown = pitch nose up (pull stick back)
    let kbPitch = 0;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) kbPitch += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) kbPitch -= 1;

    // ArrowLeft = roll left, ArrowRight / D = roll right (A is bound to Autopilot toggle)
    let kbRoll = 0;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) kbRoll += 1;
    if (this.keys.has('ArrowLeft')) kbRoll -= 1;

    // Q = yaw left, E = yaw right
    let kbYaw = 0;
    if (this.keys.has('KeyE')) kbYaw += 1;
    if (this.keys.has('KeyQ')) kbYaw -= 1;

    // Shift / Z / + = throttle up, Ctrl / X / - = throttle down
    let throttleDelta = 0;
    if (
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.keys.has('KeyZ') ||
      this.keys.has('Equal') ||
      this.keys.has('NumpadAdd')
    ) {
      throttleDelta += 1;
    }
    if (
      this.keys.has('ControlLeft') ||
      this.keys.has('ControlRight') ||
      this.keys.has('KeyX') ||
      this.keys.has('Minus') ||
      this.keys.has('NumpadSubtract')
    ) {
      throttleDelta -= 1;
    }

    if (throttleDelta !== 0) {
      this.hotas.lockThrottleUntilMove();
    }

    const useHotas = !this.hotasSettingsOpen && this.lastHotas.connected;
    const pitch = THREE.MathUtils.clamp(kbPitch + (useHotas ? this.lastHotas.pitch : 0), -1, 1);
    const roll = THREE.MathUtils.clamp(kbRoll + (useHotas ? this.lastHotas.roll : 0), -1, 1);
    const yaw = THREE.MathUtils.clamp(kbYaw + (useHotas ? this.lastHotas.yaw : 0), -1, 1);
    const throttleTarget = throttleDelta === 0 && useHotas ? this.lastHotas.throttleTarget : null;
    const brakes = this.keys.has('KeyB') || (useHotas && this.lastHotas.brakesHeld);

    return {
      pitch,
      roll,
      yaw,
      throttleDelta,
      throttleTarget,
      brakes,
      flaps: this.flapsState,
      gearDeployed: this.gearState,
    };
  }

  private checkSkyRings(): void {
    const rings = this.world.rings;
    if (this.ringsCleared >= rings.length) return;

    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (r.config.cleared) continue;

      const dist = this.state.position.distanceTo(r.config.position);
      const capturePad = this.aircraftType === 'jet737' ? 6.5 : 3.5;
      if (dist <= r.config.radius + capturePad) {
        r.config.cleared = true;
        this.ringsCleared++;
        this.audio.playRingChime();

        // Advance active ring pointer to next uncleared ring
        let nextIdx = -1;
        for (let j = 0; j < rings.length; j++) {
          const probe = (i + 1 + j) % rings.length;
          if (!rings[probe].config.cleared) {
            nextIdx = probe;
            break;
          }
        }
        this.activeRingIndex = nextIdx === -1 ? 0 : nextIdx;

        if (this.ringsCleared === rings.length) {
          this.setEventMessage('All 12 Sky Rings cleared — smooth circuit! Press R to fly again', 5.0);
        } else {
          this.setEventMessage(`Sky Ring ${r.config.id} cleared (${this.ringsCleared}/${rings.length})`, 2.4);
        }
        break;
      }
    }
  }

  private syncAircraftTransform(): void {
    const spec = AIRCRAFT_SPECS[this.aircraftType];
    this.aircraft.root.position.copy(this.state.position);
    this.aircraft.root.quaternion.copy(this.state.quaternion);

    // Update contact shadow directly beneath aircraft on ground/runway
    const groundY = surfaceHeightAt(this.state.position.x, this.state.position.z);
    const agl = Math.max(0, this.state.position.y - (groundY + spec.gearHeight));
    this.aircraft.contactShadow.position.set(this.state.position.x, groundY + 0.09, this.state.position.z);
    this.aircraft.contactShadow.rotation.z = -THREE.MathUtils.degToRad(this.state.headingDeg);
    const shadowFade = Math.max(0, 1 - agl / (this.aircraftType === 'jet737' ? 44 : 28));
    this.aircraft.contactShadowMat.opacity = 0.45 * shadowFade * shadowFade;
    const shadowScale = 1 + agl * 0.035;
    this.aircraft.contactShadow.scale.setScalar(shadowScale);

    // Keep directional sun/moon shadow camera centered on the aircraft
    _sunDirBlend.copy(this.world.sunDirection).lerp(this.world.moonDirection, this.nightFactor).normalize();
    _sunOffset.copy(_sunDirBlend).multiplyScalar(140);
    this.sunLight.position.copy(this.state.position).add(_sunOffset);
    this.sunLight.target.position.copy(this.state.position);
    this.sunLight.target.updateMatrixWorld();
  }

  private snapCameraImmediate(): void {
    const spec = AIRCRAFT_SPECS[this.aircraftType];
    _camOffset
      .set(spec.chaseOffset[0], spec.chaseOffset[1] + 0.25, spec.chaseOffset[2] + 0.7)
      .applyQuaternion(this.state.quaternion);
    this.chaseCamPos.copy(this.state.position).add(_camOffset);
    this.chaseCamVel.set(0, 0, 0);
    _camLookTarget
      .set(0, 1.0, -spec.chaseLookAhead)
      .applyQuaternion(this.state.quaternion)
      .add(this.state.position);
    this.chaseLookAt.copy(_camLookTarget);
    this.camera.position.copy(this.chaseCamPos);
    this.camera.lookAt(this.chaseLookAt);
  }

  private updateCamera(dt: number): void {
    const spec = AIRCRAFT_SPECS[this.aircraftType];
    // Subtle dynamic FOV widening with airspeed for immersive speed sensation
    const targetFov =
      this.cameraMode === 'cockpit'
        ? 68 + THREE.MathUtils.clamp((this.state.airspeedKnots - 40) * 0.045, 0, 7)
        : 58 + THREE.MathUtils.clamp((this.state.airspeedKnots - 30) * 0.08, 0, 13);

    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4.5, dt);
      this.camera.updateProjectionMatrix();
    }

    // Smoothly return free-look camera to aligned forward view when Right Mouse Button is released
    if (!this.rmbLookActive) {
      this.lookYawOffset = THREE.MathUtils.damp(this.lookYawOffset, 0, 7.5, dt);
      this.lookPitchOffset = THREE.MathUtils.damp(this.lookPitchOffset, 0, 7.5, dt);
      if (Math.abs(this.lookYawOffset) < 0.0005) this.lookYawOffset = 0;
      if (Math.abs(this.lookPitchOffset) < 0.0005) this.lookPitchOffset = 0;
    }

    if (!this.started) {
      // Scenic pre-flight orbit (with live RMB drag override)
      const angle = this.elapsed * 0.16 + this.lookYawOffset;
      const pitchBoost = this.lookPitchOffset * spec.orbitRadius * 0.45;
      this.camera.position.set(
        this.state.position.x + Math.sin(angle) * spec.orbitRadius,
        Math.max(1.5, this.state.position.y + spec.orbitHeight + Math.sin(this.elapsed * 0.35) * 0.45 + pitchBoost),
        this.state.position.z + Math.cos(angle) * spec.orbitRadius,
      );
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.state.position.x, this.state.position.y + 0.9, this.state.position.z - 1.2);
      return;
    }

    if (this.state.crashed) {
      const orbitAngle = this.state.crashTimeSec * 0.24 + 0.6 + this.lookYawOffset;
      const baseDist = this.aircraftType === 'jet737' ? 30 : 20;
      const dist = baseDist + Math.min(10, this.state.crashTimeSec * 1.4);
      _camTargetPos.set(
        this.state.position.x + Math.sin(orbitAngle) * dist,
        this.state.position.y + (this.aircraftType === 'jet737' ? 10.5 : 7.5) + this.lookPitchOffset * 10,
        this.state.position.z + Math.cos(orbitAngle) * dist,
      );
      const minY = surfaceHeightAt(_camTargetPos.x, _camTargetPos.z) + 2.5;
      if (_camTargetPos.y < minY) _camTargetPos.y = minY;

      const clampedDt = Math.min(dt, 0.05);
      this.chaseCamPos.x = THREE.MathUtils.damp(this.chaseCamPos.x, _camTargetPos.x, 3.2, clampedDt);
      this.chaseCamPos.y = THREE.MathUtils.damp(this.chaseCamPos.y, _camTargetPos.y, 3.2, clampedDt);
      this.chaseCamPos.z = THREE.MathUtils.damp(this.chaseCamPos.z, _camTargetPos.z, 3.2, clampedDt);

      this.camera.up.set(0, 1, 0);
      this.camera.position.copy(this.chaseCamPos);
      if (this.cameraShake > 0.01) {
        this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
        this.camera.position.y += (Math.random() - 0.5) * this.cameraShake;
        this.camera.position.z += (Math.random() - 0.5) * this.cameraShake;
      }
      this.camera.lookAt(this.state.position.x, this.state.position.y + 0.8, this.state.position.z);
      return;
    }

    if (this.cameraMode === 'cockpit') {
      _cockpitPos
        .set(spec.cockpitEye[0], spec.cockpitEye[1], spec.cockpitEye[2])
        .applyQuaternion(this.state.quaternion)
        .add(this.state.position);

      // Rotate local pilot head look direction when holding Right Mouse Button
      _lookEuler.set(this.lookPitchOffset, this.lookYawOffset, 0, 'YXZ');
      _lookQuat.setFromEuler(_lookEuler);
      _camOffset.set(spec.cockpitEye[0], spec.cockpitEye[1], spec.cockpitEye[2]);
      _cockpitLook
        .set(0, -0.14, -spec.cockpitLookAhead)
        .applyQuaternion(_lookQuat)
        .add(_camOffset)
        .applyQuaternion(this.state.quaternion)
        .add(this.state.position);
      _camUp.set(0, 1, 0).applyQuaternion(this.state.quaternion);

      this.camera.position.copy(_cockpitPos);
      if (this.cameraShake > 0.01) {
        this.camera.position.x += (Math.random() - 0.5) * this.cameraShake * 0.28;
        this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.28;
      }
      this.camera.up.copy(_camUp);
      this.camera.lookAt(_cockpitLook);
      return;
    }

    // Smooth Chase Camera with Right-Mouse-Button 360-degree Free-Look Orbit
    const speedLag = THREE.MathUtils.clamp(this.state.airspeedMs * 0.055, 0, 5.2);
    const hasFreeLook = Math.abs(this.lookYawOffset) > 0.002 || Math.abs(this.lookPitchOffset) > 0.002;
    const clampedDt = Math.min(dt, 0.05);

    if (hasFreeLook) {
      const orbitDist = Math.hypot(spec.chaseOffset[1], spec.chaseOffset[2] + speedLag);
      const basePitch = Math.atan2(spec.chaseOffset[1], spec.chaseOffset[2] + speedLag);
      const orbitPitch = THREE.MathUtils.clamp(basePitch + this.lookPitchOffset, -0.42, 1.28);
      _orbitForward.set(0, 0, -1).applyQuaternion(this.state.quaternion);
      const baseYaw = Math.atan2(-_orbitForward.x, -_orbitForward.z);
      const orbitYaw = baseYaw + this.lookYawOffset;

      const cosP = Math.cos(orbitPitch);
      _camTargetPos.set(
        this.state.position.x + Math.sin(orbitYaw) * cosP * orbitDist,
        this.state.position.y + Math.sin(orbitPitch) * orbitDist + 0.6,
        this.state.position.z + Math.cos(orbitYaw) * cosP * orbitDist,
      );
      const terrainFloor = surfaceHeightAt(_camTargetPos.x, _camTargetPos.z) + 1.5;
      if (_camTargetPos.y < terrainFloor) _camTargetPos.y = terrainFloor;

      this.chaseCamPos.x = THREE.MathUtils.damp(this.chaseCamPos.x, _camTargetPos.x, 18, clampedDt);
      this.chaseCamPos.y = THREE.MathUtils.damp(this.chaseCamPos.y, _camTargetPos.y, 18, clampedDt);
      this.chaseCamPos.z = THREE.MathUtils.damp(this.chaseCamPos.z, _camTargetPos.z, 18, clampedDt);
      this.chaseCamVel.set(0, 0, 0);

      this.chaseLookAt.x = THREE.MathUtils.damp(this.chaseLookAt.x, this.state.position.x, 16, clampedDt);
      this.chaseLookAt.y = THREE.MathUtils.damp(this.chaseLookAt.y, this.state.position.y + 0.8, 16, clampedDt);
      this.chaseLookAt.z = THREE.MathUtils.damp(this.chaseLookAt.z, this.state.position.z, 16, clampedDt);

      this.camera.up.set(0, 1, 0);
      this.camera.position.copy(this.chaseCamPos);
      this.camera.lookAt(this.chaseLookAt);
      return;
    }

    // Standard second-order spring-damped Chase Camera
    _camOffset
      .set(spec.chaseOffset[0], spec.chaseOffset[1], spec.chaseOffset[2] + speedLag)
      .applyQuaternion(this.state.quaternion);
    _camTargetPos.copy(this.state.position).add(_camOffset);

    const terrainFloor = surfaceHeightAt(_camTargetPos.x, _camTargetPos.z) + 1.6;
    if (_camTargetPos.y < terrainFloor) {
      _camTargetPos.y = terrainFloor;
    }

    const stiffness = 34;
    const damping = 11.5;
    const ax = (_camTargetPos.x - this.chaseCamPos.x) * stiffness - this.chaseCamVel.x * damping;
    const ay = (_camTargetPos.y - this.chaseCamPos.y) * stiffness - this.chaseCamVel.y * damping;
    const az = (_camTargetPos.z - this.chaseCamPos.z) * stiffness - this.chaseCamVel.z * damping;

    this.chaseCamVel.x += ax * clampedDt;
    this.chaseCamVel.y += ay * clampedDt;
    this.chaseCamVel.z += az * clampedDt;
    this.chaseCamPos.addScaledVector(this.chaseCamVel, clampedDt);

    const camFloor = surfaceHeightAt(this.chaseCamPos.x, this.chaseCamPos.z) + 1.2;
    if (this.chaseCamPos.y < camFloor) {
      this.chaseCamPos.y = camFloor;
      if (this.chaseCamVel.y < 0) this.chaseCamVel.y = 0;
    }

    _camLookTarget
      .set(0, 1.0, -spec.chaseLookAhead)
      .applyQuaternion(this.state.quaternion)
      .add(this.state.position);
    this.chaseLookAt.x = THREE.MathUtils.damp(this.chaseLookAt.x, _camLookTarget.x, 12, clampedDt);
    this.chaseLookAt.y = THREE.MathUtils.damp(this.chaseLookAt.y, _camLookTarget.y, 12, clampedDt);
    this.chaseLookAt.z = THREE.MathUtils.damp(this.chaseLookAt.z, _camLookTarget.z, 12, clampedDt);

    _camUp.set(0, 1, 0).applyQuaternion(this.state.quaternion);
    this.camera.up.set(
      THREE.MathUtils.damp(this.camera.up.x, _camUp.x * 0.35, 6, clampedDt),
      THREE.MathUtils.damp(this.camera.up.y, 0.65 + _camUp.y * 0.35, 6, clampedDt),
      THREE.MathUtils.damp(this.camera.up.z, _camUp.z * 0.35, 6, clampedDt),
    ).normalize();

    this.camera.position.copy(this.chaseCamPos);
    if (this.cameraShake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.z += (Math.random() - 0.5) * this.cameraShake;
    }
    this.camera.lookAt(this.chaseLookAt);
  }

  private emitTelemetry(): void {
    const activeRing = this.world.rings[this.activeRingIndex];
    let nextRingDistanceM = 0;
    let nextRingBearingDeg = 0;

    if (activeRing && this.ringsCleared < this.world.rings.length) {
      _toRing.copy(activeRing.config.position).sub(this.state.position);
      nextRingDistanceM = _toRing.length();
      let bearing = THREE.MathUtils.radToDeg(Math.atan2(_toRing.x, -_toRing.z));
      if (bearing <= 0) bearing += 360;
      nextRingBearingDeg = bearing;
    }

    const spec = AIRCRAFT_SPECS[this.aircraftType];
    const destruction = this.world.getDestructionStats();

    this.callbacks.onTelemetry({
      aircraftType: this.aircraftType,
      airspeedKnots: this.state.airspeedKnots,
      altitudeFt: this.state.altitudeFt,
      aglFt: this.state.aglFt,
      verticalSpeedFpm: this.state.verticalSpeedFpm,
      headingDeg: this.state.headingDeg,
      pitchDeg: this.state.pitchDeg,
      rollDeg: this.state.rollDeg,
      aoaDeg: this.state.aoaDeg,
      gForce: this.state.gForce,
      throttlePct: Math.round(this.state.throttle * 100),
      flapsDeployed: this.state.flapsDeployed,
      gearDeployed: this.state.gearDeployed,
      brakesActive: this.state.brakesActive,
      onGround: this.state.onGround,
      isStalling: this.state.isStalling,
      hardLanding: this.state.hardLanding,
      crashed: this.state.crashed,
      crashType: this.state.crashType,
      crashReason: this.state.crashReason,
      impactSpeedKnots: this.state.impactSpeedKnots,
      impactSinkFpm: this.state.impactSinkFpm,
      airframeDamage: this.state.airframeDamage,
      cameraMode: this.cameraMode,
      timeOfDay: this.timeOfDay,
      aircraftLightsOn: this.aircraftLightsOn,
      rainIntensity: this.rainIntensity,
      cloudCoverage: this.cloudCoverage,
      ringsCleared: this.ringsCleared,
      totalRings: this.world.rings.length,
      activeRingIndex: this.activeRingIndex,
      nextRingDistanceM,
      nextRingBearingDeg,
      positionX: this.state.position.x,
      positionZ: this.state.position.z,
      radarRings: this.world.rings.map((r) => ({
        id: r.config.id,
        x: r.config.position.x,
        z: r.config.position.z,
        cleared: r.config.cleared,
      })),
      lastEventMessage: this.lastEventMessage,
      rocketsRemaining: this.rocketsRemaining,
      maxRockets: spec.maxRockets,
      ammoRemaining: this.ammoRemaining,
      maxAmmo: spec.maxAmmo,
      afterburnerActive: spec.hasWeapons && !this.state.crashed && this.state.engineRpm > 0.78,
      destroyedBuildings: destruction.destroyedBuildings,
      totalBuildings: destruction.totalBuildings,
      destroyedTrees: destruction.destroyedTrees,
      hotasConnected: this.lastHotas.connected,
      hotasLabel: this.lastHotas.connected
        ? this.lastHotas.isX56Detected
          ? this.lastHotas.stickConnected && this.lastHotas.throttleConnected
            ? 'X56 HOTAS'
            : this.lastHotas.stickConnected
              ? 'X56 Stick'
              : 'X56 Throttle'
          : 'HOTAS'
        : null,
      autopilot: this.autopilot.getSnapshot(),
      atc: this.atc.getSnapshot(),
      papi: this.latestPapi,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.destroyed) return;

    const now = performance.now();
    const rawDt = Math.min(0.1, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;
    this.elapsed += rawDt;

    // Poll Logitech X56 H.O.T.A.S. / Gamepad API every frame
    this.lastHotas = this.hotas.poll();

    if (this.started && !this.hotasSettingsOpen && this.lastHotas.connected) {
      if (this.lastHotas.gearPressed) this.toggleLandingGear();
      if (this.lastHotas.flapsPressed) this.toggleFlaps();
      if (this.lastHotas.cameraPressed) this.toggleCamera();
      const specNow = AIRCRAFT_SPECS[this.aircraftType];
      if (specNow.hasWeapons) {
        if (this.lastHotas.rocketPressed) this.fireRocket();
        if (this.lastHotas.rearmPressed) this.rearmWeapons(false);
      }
    }

    const manualInputs = this.readInputs();
    let effectiveInputs = manualInputs;

    // Fixed timestep 6-DOF physics accumulator (dt = 1/60) with Autopilot / ILS Flight Director
    if (this.started) {
      this.physicsAccumulator = Math.min(this.physicsAccumulator + rawDt, FIXED_DT * 5);
      while (this.physicsAccumulator >= FIXED_DT) {
        const apStep = this.autopilot.computeInputs(this.state, manualInputs, FIXED_DT);
        effectiveInputs = apStep.inputs;

        if (apStep.requestFlaps && !this.flapsState) {
          this.flapsState = true;
          effectiveInputs.flaps = true;
          this.audio.playFlapActuation(true);
          this.setEventMessage('ILS Autoland: Flaps deployed (20°)', 2.4);
        }
        if (apStep.requestGear && !this.gearState && AIRCRAFT_SPECS[this.aircraftType].hasRetractableGear) {
          this.gearState = true;
          this.state.gearDeployed = true;
          effectiveInputs.gearDeployed = true;
          this.audio.playGearActuation(true);
          this.setEventMessage('ILS Autoland: Landing Gear extending (DOWN & LOCKED)', 2.6);
        }
        if (apStep.eventMessage) {
          this.audio.playAutopilotTone(false);
          this.setEventMessage(apStep.eventMessage, 4.5);
        }

        const res = stepFlightPhysics(this.state, effectiveInputs, FIXED_DT);

        if (res.justCrashed) {
          this.autopilot.disengage();
          this.aircraft.setCrashedVisual(true);
          this.aircraft.setCockpitViewMode(false);
          this.effects.spawnCrashBurst(
            this.state.position,
            this.state.velocity,
            res.impactNormal,
            res.isWaterCrash,
          );
          this.audio.playCrashImpact(res.isWaterCrash, THREE.MathUtils.clamp(res.impactSpeedMs / 25, 0.5, 1.2));
          this.cameraShake = res.isWaterCrash ? 1.15 : 1.9;
          this.emitTelemetry();
        } else if (res.crashBounceStrength > 0) {
          this.effects.spawnTouchdownDust(this.state.position, res.impactSpeedMs, true);
          this.audio.playCrashImpact(false, res.crashBounceStrength * 0.55);
          this.cameraShake = Math.max(this.cameraShake, res.crashBounceStrength * 0.95);
        } else if (res.justBouncedHard) {
          this.effects.spawnTouchdownDust(this.state.position, res.impactSpeedMs, true);
          this.audio.playTouchdownThump(res.impactSpeedMs * 1.4);
          this.cameraShake = Math.max(this.cameraShake, 0.85);
          this.setEventMessage(
            `Hard landing bounce (${Math.round(res.impactSpeedMs * 196.85)} fpm) — airframe ${this.state.airframeDamage}% damaged`,
            3.5,
          );
        } else if (res.justTouchedDown) {
          this.effects.spawnTouchdownDust(this.state.position, res.impactSpeedMs, false);
          this.audio.playTouchdownThump(res.impactSpeedMs);
          this.cameraShake = Math.max(this.cameraShake, 0.22);
          if (this.state.onRunway && res.impactSpeedMs > 0.6) {
            const onMountainStrip = isOnSecondRunway(this.state.position.x, this.state.position.z);
            this.setEventMessage(
              onMountainStrip
                ? 'Touchdown at Mountain Outpost (Runway 09/27) — hold B for wheel brakes'
                : 'Smooth touchdown on Runway 36 — hold B for wheel brakes',
              3.5,
            );
          }
        }

        if (!this.state.crashed) {
          this.checkSkyRings();
        }
        this.physicsAccumulator -= FIXED_DT;
      }

      // Passive ATC Tower callouts on short final & landing rollout
      const autoAtcMsg = this.atc.checkAutoCallouts(this.state, this.audio.isMuted());
      if (autoAtcMsg) {
        this.audio.playAtcRadioBeep();
        this.setEventMessage(autoAtcMsg, 4.4);
      }
    } else {
      this.autopilot.updateIlsReceiver(this.state);
    }

    // Decay impact camera shake smoothly
    if (this.cameraShake > 0.001) {
      this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 4.8, rawDt);
    }

    // Weapons cooldowns, 20mm Vulcan rotary cannon fire, and live rocket/bullet blast simulation
    if (this.rocketCooldown > 0) this.rocketCooldown = Math.max(0, this.rocketCooldown - rawDt);
    if (this.cannonCooldown > 0) this.cannonCooldown = Math.max(0, this.cannonCooldown - rawDt);
    if (this.muzzleFlashTimer > 0) this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - rawDt);

    const activeSpec = AIRCRAFT_SPECS[this.aircraftType];
    if (this.started && !this.state.crashed && activeSpec.hasWeapons) {
      const wantCannon =
        this.keys.has('KeyV') ||
        this.keys.has('KeyK') ||
        this.cannonFiringUi ||
        this.cannonFiringMouse ||
        (!this.hotasSettingsOpen && this.lastHotas.cannonHeld);
      if (wantCannon && this.cannonCooldown <= 0) {
        if (this.ammoRemaining > 0) {
          this.ammoRemaining--;
          this.cannonCooldown = 0.068;
          this.muzzleFlashTimer = 0.06;
          this.weapons.fireCannonRound(
            this.state.position,
            this.state.quaternion,
            this.state.velocity,
            activeSpec.cannonMuzzle,
          );
          this.audio.playCannonShot();
          this.cameraShake = Math.max(this.cameraShake, 0.055);
        } else {
          this.cannonCooldown = 0.6;
          this.audio.playClick();
          this.setEventMessage('20mm Vulcan ammo empty — press T or click Rearm', 2.4);
        }
      }
    }
    this.aircraft.setMuzzleFlash(this.muzzleFlashTimer > 0 && !this.state.crashed);

    const weaponEvents = this.weapons.update(rawDt, this.effects, this.world);
    for (let i = 0; i < weaponEvents.rocketImpacts.length; i++) {
      const imp = weaponEvents.rocketImpacts[i];
      const dist = this.state.position.distanceTo(imp.pos);
      const atten = THREE.MathUtils.clamp(1.15 - dist / 1400, 0.25, 1.0);
      this.audio.playExplosion(imp.isWater, imp.intensity * atten);
      if (dist < 420) {
        const shake = THREE.MathUtils.clamp((1 - dist / 420) * 0.95 * imp.intensity, 0.08, 1.15);
        this.cameraShake = Math.max(this.cameraShake, shake);
      }
    }

    if (weaponEvents.destroyedBuildings.length > 0) {
      const first = weaponEvents.destroyedBuildings[0];
      const extraCount = weaponEvents.destroyedBuildings.length - 1;
      const treeSuffix =
        weaponEvents.destroyedTrees > 0 ? ` · +${weaponEvents.destroyedTrees} trees flattened` : '';
      if (extraCount === 0) {
        this.setEventMessage(
          `${first.name} ${first.isFuel ? 'detonated!' : 'destroyed!'}${treeSuffix}`,
          3.4,
        );
      } else {
        this.setEventMessage(
          `${weaponEvents.destroyedBuildings.length} targets obliterated (${first.name} +${extraCount})${treeSuffix}`,
          3.6,
        );
      }
    } else if (weaponEvents.destroyedTrees >= 3) {
      this.setEventMessage(`Rocket blast cleared ${weaponEvents.destroyedTrees} trees`, 2.4);
    }

    // Emit rising smoke from crashed aircraft, smoldering ruins, plus live GPU wingtip contrails & jet exhaust
    if (this.state.crashed) {
      this.effects.emitWreckSmoke(this.state.position, rawDt, this.state.crashType === 'water');
    }
    this.effects.emitRuinSmoke(this.world.getSmokingRuins(), rawDt);
    if (this.started) {
      this.effects.emitAircraftTrails(
        this.aircraftType,
        this.state.position,
        this.state.quaternion,
        this.state.velocity,
        this.state.airspeedKnots,
        this.state.gForce,
        this.state.engineRpm,
        this.state.onGround,
        this.state.crashed,
        rawDt,
      );
    }

    // Event banner countdown
    if (this.eventMessageTimer > 0) {
      this.eventMessageTimer -= rawDt;
      if (this.eventMessageTimer <= 0) {
        this.lastEventMessage = null;
      }
    }

    // Smooth Day / Night + Rain / Overcast + Storm Lightning lighting & horizon fog transition
    const targetNight = this.timeOfDay === 'night' ? 1 : 0;
    this.nightFactor = THREE.MathUtils.damp(this.nightFactor, targetNight, 2.8, rawDt);
    const stormOvercast = THREE.MathUtils.clamp(
      this.rainIntensity * 0.78 + Math.max(0, this.cloudCoverage - 0.5) * 0.44,
      0,
      1,
    );
    const flash = this.lightningFlash;

    this.sunLight.color
      .copy(DAY_SUN_COLOR)
      .lerp(STORM_SUN_COLOR, stormOvercast * 0.72)
      .lerp(NIGHT_MOON_COLOR, this.nightFactor)
      .lerp(LIGHTNING_LIGHT_COLOR, flash * 0.85);
    const baseSunIntensity =
      THREE.MathUtils.lerp(2.25, 0.62, this.nightFactor) * (1 - stormOvercast * 0.52);
    this.sunLight.intensity = baseSunIntensity + flash * 2.15;

    this.hemiLight.color
      .copy(DAY_HEMI_SKY)
      .lerp(STORM_HEMI_SKY, stormOvercast * 0.68)
      .lerp(NIGHT_HEMI_SKY, this.nightFactor)
      .lerp(LIGHTNING_LIGHT_COLOR, flash * 0.55);
    this.hemiLight.groundColor.copy(DAY_HEMI_GROUND).lerp(NIGHT_HEMI_GROUND, this.nightFactor);
    const baseHemiIntensity =
      THREE.MathUtils.lerp(0.88, 0.34, this.nightFactor) * (1 - stormOvercast * 0.25);
    this.hemiLight.intensity = baseHemiIntensity + flash * 0.85;

    this.scene.environmentIntensity =
      THREE.MathUtils.lerp(1.0, 0.25, this.nightFactor) * (1 - stormOvercast * 0.38) + flash * 0.45;

    this.baseFogColor
      .copy(DAY_FOG_COLOR)
      .lerp(STORM_DAY_FOG_COLOR, stormOvercast * 0.84)
      .lerp(NIGHT_FOG_COLOR, this.nightFactor);
    if (this.nightFactor > 0.1 && stormOvercast > 0.05) {
      this.baseFogColor.lerp(STORM_NIGHT_FOG_COLOR, this.nightFactor * stormOvercast * 0.55);
    }
    this.cloudFogColor
      .copy(DAY_CLOUD_FOG_COLOR)
      .lerp(STORM_DAY_FOG_COLOR, stormOvercast * 0.58)
      .lerp(NIGHT_CLOUD_FOG_COLOR, this.nightFactor);
    (this.scene.background as THREE.Color).copy(this.baseFogColor);

    // Subtle airborne storm turbulence buffet during heavy rain & thunderstorms
    if (this.started && !this.state.onGround && !this.state.crashed && this.rainIntensity > 0.35) {
      const turb = (this.rainIntensity - 0.35) / 0.65;
      this.cameraShake = Math.max(this.cameraShake, turb * 0.055 * (0.4 + 0.6 * Math.abs(Math.sin(this.elapsed * 5.7))));
    }

    // Update Aircraft & Camera first so sky dome, volumetric clouds, rain, and GPU particles track live camera with zero lag
    this.syncAircraftTransform();
    this.aircraft.updateVisuals(
      rawDt,
      this.started ? this.state.engineRpm : 0.14,
      effectiveInputs.pitch,
      effectiveInputs.roll,
      effectiveInputs.yaw,
      this.state.flapsDeployed,
      this.state.crashed,
      this.state.gearDeployed,
      this.aircraftLightsOn,
      Math.max(this.nightFactor, this.rainIntensity * 0.55),
      this.elapsed,
    );
    this.updateCamera(rawDt);

    // Smooth volumetric cloud-entry vapor immersion + weather rain visibility mist
    const targetImmersion = this.world.sampleCloudImmersion(
      this.camera.position,
      this.elapsed,
      this.cloudCoverage,
    );
    this.cloudImmersion = THREE.MathUtils.damp(this.cloudImmersion, targetImmersion, 3.8, rawDt);
    const fog = this.scene.fog as THREE.FogExp2;
    const weatherBaseFog = THREE.MathUtils.lerp(0.00052, 0.00148, this.rainIntensity * this.rainIntensity);
    fog.density = THREE.MathUtils.lerp(weatherBaseFog, 0.0036, this.cloudImmersion * this.cloudImmersion);
    fog.color.copy(this.baseFogColor).lerp(this.cloudFogColor, this.cloudImmersion * 0.85);

    // Update World Shaders (Atmospheric Scattering, Volumetric Clouds, 3D Rain, Gerstner Lake, Wildlife, PAPI Lights)
    const worldRes = this.world.update(
      this.elapsed,
      rawDt,
      this.camera.position,
      this.state.position,
      this.state.velocity,
      this.activeRingIndex,
      fog.density,
      fog.color,
      this.nightFactor,
      this.rainIntensity,
      this.cloudCoverage,
    );
    this.latestPapi = worldRes.papi;
    this.lightningFlash = worldRes.lightningFlash;
    if (worldRes.justStruckLightning) {
      this.audio.playThunder(0.55 + this.rainIntensity * 0.45);
    }

    const viewportHeightPx = this.renderer.domElement.height || window.innerHeight;
    this.effects.update(rawDt, this.camera.position, viewportHeightPx, this.camera.fov, fog.density, fog.color);

    // Update Procedural Web Audio (CFM56-7B 737, F-16, Prop, Tarmac Roll, Rain Patter & Cockpit Acoustics)
    this.audio.update(
      rawDt,
      this.started ? this.state.engineRpm : 0.08,
      this.state.airspeedKnots,
      this.started && this.state.isStalling,
      this.state.crashed,
      this.state.onGround,
      this.state.brakesActive,
      this.cameraMode,
      this.rainIntensity,
    );

    // Update HDR Emissive Bloom + Velocity/Rotation Aviation Motion Blur & Render Frame
    this.postProcessor.update({
      dt: rawDt,
      airspeedKnots: this.state.airspeedKnots,
      maxHudSpeedKt: activeSpec.hudMaxSpeedKt,
      pitchRate: this.state.angularVelocity.x,
      rollRate: this.state.angularVelocity.z,
      yawRate: this.state.angularVelocity.y,
      afterburnerActive: activeSpec.hasWeapons && !this.state.crashed && this.state.engineRpm > 0.78,
      nightFactor: this.nightFactor,
      crashed: this.state.crashed,
      started: this.started,
    });
    this.postProcessor.render();

    // Throttle HUD telemetry state pushes to React (~25 Hz)
    this.telemetryTimer += rawDt;
    if (this.telemetryTimer >= 0.04) {
      this.telemetryTimer = 0;
      this.emitTelemetry();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    window.removeEventListener('mousemove', this.handleWindowMouseMove);
    window.removeEventListener('mouseup', this.handleWindowMouseUp);
    this.renderer.domElement.removeEventListener('mousedown', this.handleCanvasMouseDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.atc.dispose();
    this.audio.dispose();
    this.weapons.dispose();
    this.effects.dispose();
    this.world.dispose();
    this.aircraft.dispose();
    this.postProcessor.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
