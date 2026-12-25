import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AIRCRAFT_SPECS, createAircraftModel, type AircraftModel } from './aircraft';
import { FlightAudioEngine } from './audio';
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
import { isOnSecondRunway, RUNWAY_END_PRESETS, surfaceHeightAt } from './terrain';
import type {
  AircraftType,
  CameraMode,
  ControlInputs,
  FlightPhysicsState,
  LaunchMode,
  RunwayEndId,
  RunwaySpawnAction,
  TelemetrySnapshot,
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
  private sunLight: THREE.DirectionalLight;
  private world: WorldHandles;
  private aircraft: AircraftModel;
  private effects: FlightEffectsManager;
  private weapons: FlightWeaponsManager;
  private state: FlightPhysicsState;
  private audio: FlightAudioEngine;
  private hotas: HotasController;
  private lastHotas: HotasPollResult;
  private hotasSettingsOpen = false;
  private callbacks: FlightEngineCallbacks;

  private isSoftwareGl: boolean;
  private aircraftType: AircraftType = 'prop';
  private cameraMode: CameraMode = 'chase';
  private chaseCamPos = new THREE.Vector3(0, 6, 260);
  private chaseCamVel = new THREE.Vector3();
  private chaseLookAt = new THREE.Vector3(0, 2, 230);
  private cameraShake = 0;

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

  private envRT: THREE.WebGLRenderTarget | null = null;

  constructor(container: HTMLElement, callbacks: FlightEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.audio = new FlightAudioEngine();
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

    // Warm Sunlight + Cool Sky/Ground Hemisphere Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0x98ccf8, 0x4f6845, 0.88);
    this.scene.add(hemiLight);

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
    this.world = createWorld(maxAniso);
    this.scene.add(this.world.group);

    this.aircraft = createAircraftModel(this.aircraftType, this.isSoftwareGl);
    this.scene.add(this.aircraft.root);
    this.scene.add(this.aircraft.contactShadow);

    this.effects = new FlightEffectsManager();
    this.scene.add(this.effects.group);

    this.weapons = new FlightWeaponsManager();
    this.scene.add(this.weapons.group);

    // Initial Flight State on Runway 36
    this.state = createInitialFlightState('runway', this.aircraftType);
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
    this.muzzleFlashTimer = 0;
    this.cameraShake = 0;
    this.effects.reset();
    this.weapons.reset();
    this.world.resetDestruction();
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
    this.muzzleFlashTimer = 0;
    this.cameraShake = 0;
    this.effects.reset();
    this.weapons.reset();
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
    this.audio.playClick();
    this.setEventMessage(this.flapsState ? 'Flaps deployed (20°)' : 'Flaps retracted (UP)', 2.0);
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
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onWebGLContextLost?.();
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.cannonFiringUi = false;
    this.cannonFiringMouse = false;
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
    if (e.button !== 0 || !this.started || this.state.crashed) return;
    if (AIRCRAFT_SPECS[this.aircraftType].hasWeapons) {
      this.cannonFiringMouse = true;
    }
  };

  private handleWindowMouseUp = (): void => {
    this.cannonFiringMouse = false;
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

    if (!this.started) return;

    if (!e.repeat) {
      if (code === 'KeyF') {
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

    // A / ArrowLeft = roll left, D / ArrowRight = roll right
    let kbRoll = 0;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kbRoll += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kbRoll -= 1;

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

    // Keep directional sun shadow camera centered on the aircraft
    _sunOffset.copy(this.world.sunDirection).multiplyScalar(140);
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

    if (!this.started) {
      // Gentle scenic pre-flight orbit around the parked aircraft on Runway 36
      const angle = this.elapsed * 0.16;
      this.camera.position.set(
        this.state.position.x + Math.sin(angle) * spec.orbitRadius,
        this.state.position.y + spec.orbitHeight + Math.sin(this.elapsed * 0.35) * 0.45,
        this.state.position.z + Math.cos(angle) * spec.orbitRadius,
      );
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.state.position.x, this.state.position.y + 0.9, this.state.position.z - 1.2);
      return;
    }

    if (this.state.crashed) {
      const orbitAngle = this.state.crashTimeSec * 0.24 + 0.6;
      const baseDist = this.aircraftType === 'jet737' ? 30 : 20;
      const dist = baseDist + Math.min(10, this.state.crashTimeSec * 1.4);
      _camTargetPos.set(
        this.state.position.x + Math.sin(orbitAngle) * dist,
        this.state.position.y + (this.aircraftType === 'jet737' ? 10.5 : 7.5),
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
      _cockpitLook
        .set(0, spec.cockpitEye[1] - 0.14, -spec.cockpitLookAhead)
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

    // Smooth spring-damped Chase Camera (second-order spring physics)
    const speedLag = THREE.MathUtils.clamp(this.state.airspeedMs * 0.055, 0, 5.2);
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

    const clampedDt = Math.min(dt, 0.05);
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

    const inputs = this.readInputs();

    // Fixed timestep 6-DOF physics accumulator (dt = 1/60)
    if (this.started) {
      this.physicsAccumulator = Math.min(this.physicsAccumulator + rawDt, FIXED_DT * 5);
      while (this.physicsAccumulator >= FIXED_DT) {
        const res = stepFlightPhysics(this.state, inputs, FIXED_DT);

        if (res.justCrashed) {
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

    // Emit rising smoke from crashed aircraft & smoldering destroyed ruins, then update particles/debris
    if (this.state.crashed) {
      this.effects.emitWreckSmoke(this.state.position, rawDt, this.state.crashType === 'water');
    }
    this.effects.emitRuinSmoke(this.world.getSmokingRuins(), rawDt);
    this.effects.update(rawDt);

    // Event banner countdown
    if (this.eventMessageTimer > 0) {
      this.eventMessageTimer -= rawDt;
      if (this.eventMessageTimer <= 0) {
        this.lastEventMessage = null;
      }
    }

    // Update Aircraft & World Visuals
    this.syncAircraftTransform();
    this.aircraft.updateVisuals(
      rawDt,
      this.started ? this.state.engineRpm : 0.14,
      inputs.pitch,
      inputs.roll,
      inputs.yaw,
      this.state.flapsDeployed,
      this.state.crashed,
      this.state.gearDeployed,
    );
    this.world.update(this.elapsed, this.state.position, this.activeRingIndex);

    // Update Camera
    this.updateCamera(rawDt);

    // Update Procedural Web Audio
    this.audio.update(
      rawDt,
      this.started ? this.state.engineRpm : 0.08,
      this.state.airspeedKnots,
      this.started && this.state.isStalling,
      this.state.crashed,
    );

    // Render Frame
    this.renderer.render(this.scene, this.camera);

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
    window.removeEventListener('mouseup', this.handleWindowMouseUp);
    this.renderer.domElement.removeEventListener('mousedown', this.handleCanvasMouseDown);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.audio.dispose();
    this.weapons.dispose();
    this.effects.dispose();
    this.world.dispose();
    this.aircraft.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
