export type HotasDeviceRole = 'stick' | 'throttle';
export type HotasThrottleMode = 'single' | 'dual_avg';

export type HotasButtonAction =
  | 'cannon'
  | 'rocket'
  | 'gear'
  | 'flaps'
  | 'brakes'
  | 'camera'
  | 'rearm';

export interface HotasAxisBinding {
  device: HotasDeviceRole;
  axis: number;
  invert: boolean;
}

export interface HotasButtonBinding {
  device: HotasDeviceRole;
  button: number;
}

export interface HotasConfig {
  enabled: boolean;
  stickDeviceId: string | null; // null = auto-detect X56 Stick / primary stick
  throttleDeviceId: string | null; // null = auto-detect X56 Throttle
  roll: HotasAxisBinding;
  pitch: HotasAxisBinding;
  yaw: HotasAxisBinding;
  yawEnabled: boolean;
  throttle: HotasAxisBinding;
  throttleSecondAxis: number;
  throttleMode: HotasThrottleMode;
  stickDeadzone: number; // 0..0.25
  yawDeadzone: number; // 0..0.30
  expo: number; // 1.0..2.6
  buttons: Record<HotasButtonAction, HotasButtonBinding | null>;
}

export interface GamepadLike {
  id: string;
  index: number;
  connected: boolean;
  axes: ReadonlyArray<number>;
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
}

export interface HotasPollResult {
  connected: boolean;
  stickConnected: boolean;
  throttleConnected: boolean;
  isX56Detected: boolean;
  pitch: number; // -1..+1
  roll: number; // -1..+1
  yaw: number; // -1..+1
  throttleTarget: number | null; // 0..1 when physical lever active, null otherwise
  throttleLeverPct: number | null; // 0..100 raw physical lever position even while catch-locked
  brakesHeld: boolean;
  cannonHeld: boolean;
  rocketPressed: boolean;
  gearPressed: boolean;
  flapsPressed: boolean;
  cameraPressed: boolean;
  rearmPressed: boolean;
}

export interface HotasConnectedDeviceInfo {
  id: string;
  index: number;
  label: string;
  axisCount: number;
  buttonCount: number;
  isX56Stick: boolean;
  isX56Throttle: boolean;
}

export interface HotasDiagnostics {
  devices: HotasConnectedDeviceInfo[];
  stickDevice: HotasConnectedDeviceInfo | null;
  throttleDevice: HotasConnectedDeviceInfo | null;
  stickRawAxes: number[];
  throttleRawAxes: number[];
  stickPressedButtons: number[];
  throttlePressedButtons: number[];
  processed: {
    roll: number;
    pitch: number;
    yaw: number;
    throttlePct: number | null;
    throttleLocked: boolean;
  };
}

const STORAGE_KEY = 'aerovista_hotas_settings_v1';

export function createLogitechX56Preset(): HotasConfig {
  return {
    enabled: true,
    stickDeviceId: null,
    throttleDeviceId: null,
    roll: { device: 'stick', axis: 0, invert: false },
    pitch: { device: 'stick', axis: 1, invert: false },
    yaw: { device: 'stick', axis: 5, invert: false },
    yawEnabled: true,
    throttle: { device: 'throttle', axis: 0, invert: true },
    throttleSecondAxis: 1,
    throttleMode: 'single',
    stickDeadzone: 0.06,
    yawDeadzone: 0.1,
    expo: 1.6,
    buttons: {
      cannon: { device: 'stick', button: 0 }, // Main Trigger
      rocket: { device: 'stick', button: 1 }, // Thumb Button A
      camera: { device: 'stick', button: 2 }, // Top Button B
      gear: { device: 'stick', button: 3 }, // Side Button C
      brakes: { device: 'stick', button: 4 }, // Pinky Lever / D
      flaps: { device: 'stick', button: 5 }, // Pinky Switch
      rearm: { device: 'throttle', button: 0 }, // Throttle Button E
    },
  };
}

export function isX56StickId(id: string): boolean {
  const lower = id.toLowerCase();
  if (/x-?56.*stick/i.test(id)) return true;
  // Saitek / Logitech X56 Rhino Stick USB VID:0738 PID:2221
  if (lower.includes('0738') && lower.includes('2221')) return true;
  return false;
}

export function isX56ThrottleId(id: string): boolean {
  const lower = id.toLowerCase();
  if (/x-?56.*throttle/i.test(id)) return true;
  // Saitek / Logitech X56 Rhino Throttle USB VID:0738 PID:a221
  if (lower.includes('0738') && lower.includes('a221')) return true;
  return false;
}

export function formatDeviceLabel(id: string): string {
  if (isX56StickId(id)) return 'Logitech X56 H.O.T.A.S. Stick';
  if (isX56ThrottleId(id)) return 'Logitech X56 H.O.T.A.S. Throttle';
  // Trim trailing Chrome "(Vendor: xxxx Product: yyyy)" noise for cleaner display
  return id.replace(/\s*\((?:STANDARD GAMEPAD )?Vendor:.*?\)\s*$/i, '').trim() || id;
}

export function applyDeadzoneAndExpo(raw: number, deadzone: number, expo: number): number {
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.max(-1, Math.min(1, raw));
  const dz = Math.max(0, Math.min(0.45, deadzone));
  const abs = Math.abs(clamped);
  if (abs <= dz) return 0;
  const scaled = (abs - dz) / (1 - dz);
  const curved = Math.pow(Math.min(1, scaled), Math.max(1, expo));
  return clamped < 0 ? -curved : curved;
}

export function normalizeThrottleAxis(raw: number, invert: boolean): number {
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.max(-1, Math.min(1, raw));
  const norm = invert ? (1 - clamped) * 0.5 : (clamped + 1) * 0.5;
  // Snap cleanly to idle (0%) and full afterburner (100%) near physical detents
  if (norm <= 0.015) return 0;
  if (norm >= 0.985) return 1;
  return norm;
}

function loadSavedConfig(): HotasConfig {
  const fallback = createLogitechX56Preset();
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HotasConfig>;
    return {
      ...fallback,
      ...parsed,
      roll: { ...fallback.roll, ...(parsed.roll ?? {}) },
      pitch: { ...fallback.pitch, ...(parsed.pitch ?? {}) },
      yaw: { ...fallback.yaw, ...(parsed.yaw ?? {}) },
      throttle: { ...fallback.throttle, ...(parsed.throttle ?? {}) },
      buttons: { ...fallback.buttons, ...(parsed.buttons ?? {}) },
    };
  } catch {
    return fallback;
  }
}

function saveConfig(config: HotasConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export class HotasController {
  private config: HotasConfig;
  private prevButtons: Record<HotasButtonAction, boolean> = {
    cannon: false,
    rocket: false,
    gear: false,
    flaps: false,
    brakes: false,
    camera: false,
    rearm: false,
  };

  // Catch-on-move throttle lock prevents Mid-Air spawn from cutting engines if desk lever is at idle
  private throttleLocked = true;
  private lockedThrottleRaw: number | null = null;
  private lastResult: HotasPollResult = {
    connected: false,
    stickConnected: false,
    throttleConnected: false,
    isX56Detected: false,
    pitch: 0,
    roll: 0,
    yaw: 0,
    throttleTarget: null,
    throttleLeverPct: null,
    brakesHeld: false,
    cannonHeld: false,
    rocketPressed: false,
    gearPressed: false,
    flapsPressed: false,
    cameraPressed: false,
    rearmPressed: false,
  };

  constructor(initialConfig?: HotasConfig) {
    this.config = initialConfig ? structuredClone(initialConfig) : loadSavedConfig();
  }

  public getConfig(): HotasConfig {
    return structuredClone(this.config);
  }

  public updateConfig(next: HotasConfig): void {
    this.config = structuredClone(next);
    saveConfig(this.config);
    // Unlock throttle smoothly on next physical move after remapping
    this.lockThrottleUntilMove();
  }

  public applyLogitechX56Preset(): HotasConfig {
    this.config = createLogitechX56Preset();
    saveConfig(this.config);
    this.lockThrottleUntilMove();
    return this.getConfig();
  }

  public lockThrottleUntilMove(): void {
    this.throttleLocked = true;
    this.lockedThrottleRaw = null;
  }

  private readSystemGamepads(): GamepadLike[] {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    const raw = navigator.getGamepads();
    const list: GamepadLike[] = [];
    for (let i = 0; i < raw.length; i++) {
      const gp = raw[i];
      if (gp && gp.connected) {
        list.push(gp);
      }
    }
    return list;
  }

  public resolveDevices(gamepads?: GamepadLike[]): {
    all: GamepadLike[];
    stick: GamepadLike | null;
    throttle: GamepadLike | null;
    isX56: boolean;
  } {
    const all = gamepads ?? this.readSystemGamepads();
    if (all.length === 0) {
      return { all, stick: null, throttle: null, isX56: false };
    }

    let stick: GamepadLike | null = null;
    let throttle: GamepadLike | null = null;

    // 1. Respect explicit user device selections if connected
    if (this.config.stickDeviceId) {
      stick = all.find((g) => g.id === this.config.stickDeviceId) ?? null;
    }
    if (this.config.throttleDeviceId) {
      throttle = all.find((g) => g.id === this.config.throttleDeviceId) ?? null;
    }

    // 2. Auto-detect Logitech X56 Stick & Throttle by name/USB VID:PID
    if (!stick) {
      stick = all.find((g) => isX56StickId(g.id)) ?? null;
    }
    if (!throttle) {
      throttle = all.find((g) => isX56ThrottleId(g.id) && g !== stick) ?? null;
    }

    // 3. Generic HOTAS / Joystick keyword match
    if (!throttle) {
      throttle = all.find((g) => /throttle|quadrant/i.test(g.id) && g !== stick) ?? null;
    }
    if (!stick) {
      stick = all.find((g) => /stick|hotas|flight|joystick/i.test(g.id) && g !== throttle) ?? null;
    }

    // 4. Fallback assignment by order
    if (!stick) {
      stick = all.find((g) => g !== throttle) ?? all[0] ?? null;
    }
    if (!throttle && all.length >= 2) {
      throttle = all.find((g) => g !== stick) ?? null;
    }

    const isX56 = Boolean(
      (stick && isX56StickId(stick.id)) || (throttle && isX56ThrottleId(throttle.id)),
    );

    return { all, stick, throttle, isX56 };
  }

  private getDeviceForRole(
    role: HotasDeviceRole,
    stick: GamepadLike | null,
    throttle: GamepadLike | null,
  ): GamepadLike | null {
    if (role === 'stick') return stick;
    // If no separate throttle unit is plugged in, allow single-stick throttle slider fallback
    return throttle ?? stick;
  }

  private readAxisRaw(
    binding: HotasAxisBinding,
    stick: GamepadLike | null,
    throttle: GamepadLike | null,
    fallbackAxisIfShort?: number,
  ): number | null {
    const dev = this.getDeviceForRole(binding.device, stick, throttle);
    if (!dev || dev.axes.length === 0) return null;
    let idx = binding.axis;
    if (idx >= dev.axes.length && fallbackAxisIfShort !== undefined && fallbackAxisIfShort < dev.axes.length) {
      idx = fallbackAxisIfShort;
    }
    if (idx < 0 || idx >= dev.axes.length) return null;
    return dev.axes[idx];
  }

  private readButtonPressed(
    binding: HotasButtonBinding | null,
    stick: GamepadLike | null,
    throttle: GamepadLike | null,
  ): boolean {
    if (!binding) return false;
    const dev = binding.device === 'stick' ? stick : throttle;
    if (!dev || binding.button < 0 || binding.button >= dev.buttons.length) return false;
    const b = dev.buttons[binding.button];
    return Boolean(b && (b.pressed || b.value > 0.5));
  }

  public poll(gamepads?: GamepadLike[]): HotasPollResult {
    const { stick, throttle, isX56 } = this.resolveDevices(gamepads);
    const connected = Boolean(stick || throttle);

    if (!this.config.enabled || !connected) {
      this.resetPrevButtons();
      this.lastResult = {
        connected,
        stickConnected: Boolean(stick),
        throttleConnected: Boolean(throttle),
        isX56Detected: isX56,
        pitch: 0,
        roll: 0,
        yaw: 0,
        throttleTarget: null,
        throttleLeverPct: null,
        brakesHeld: false,
        cannonHeld: false,
        rocketPressed: false,
        gearPressed: false,
        flapsPressed: false,
        cameraPressed: false,
        rearmPressed: false,
      };
      return this.lastResult;
    }

    // Roll & Pitch
    const rawRoll = this.readAxisRaw(this.config.roll, stick, throttle);
    const rawPitch = this.readAxisRaw(this.config.pitch, stick, throttle);
    const rollSigned = rawRoll === null ? 0 : this.config.roll.invert ? -rawRoll : rawRoll;
    const pitchSigned = rawPitch === null ? 0 : this.config.pitch.invert ? -rawPitch : rawPitch;

    const roll = applyDeadzoneAndExpo(rollSigned, this.config.stickDeadzone, this.config.expo);
    const pitch = applyDeadzoneAndExpo(pitchSigned, this.config.stickDeadzone, this.config.expo);

    // Yaw (X56 Stick twist is typically Axis 5 on Windows/Chromium, or Axis 2 on some drivers/sticks)
    let yaw = 0;
    if (this.config.yawEnabled) {
      const rawYaw = this.readAxisRaw(this.config.yaw, stick, throttle, 2);
      if (rawYaw !== null) {
        const yawSigned = this.config.yaw.invert ? -rawYaw : rawYaw;
        yaw = applyDeadzoneAndExpo(yawSigned, this.config.yawDeadzone, this.config.expo);
      }
    }

    // Throttle Lever (supports X56 separate USB throttle quadrant in single-lever or dual-lever average mode)
    let throttleTarget: number | null = null;
    let throttleLeverPct: number | null = null;

    // Only read throttle lever when a dedicated throttle device exists OR user explicitly mapped throttle to stick
    const throttleDev =
      this.config.throttle.device === 'throttle' ? throttle : stick;
    if (throttleDev && this.config.throttle.axis < throttleDev.axes.length) {
      const rawA = throttleDev.axes[this.config.throttle.axis];
      let combinedNorm = normalizeThrottleAxis(rawA, this.config.throttle.invert);

      if (
        this.config.throttleMode === 'dual_avg' &&
        this.config.throttleSecondAxis >= 0 &&
        this.config.throttleSecondAxis < throttleDev.axes.length
      ) {
        const rawB = throttleDev.axes[this.config.throttleSecondAxis];
        const normB = normalizeThrottleAxis(rawB, this.config.throttle.invert);
        combinedNorm = (combinedNorm + normB) * 0.5;
      }

      throttleLeverPct = Math.round(combinedNorm * 100);

      if (this.throttleLocked) {
        if (this.lockedThrottleRaw === null) {
          this.lockedThrottleRaw = combinedNorm;
        } else if (Math.abs(combinedNorm - this.lockedThrottleRaw) > 0.025) {
          this.throttleLocked = false;
          throttleTarget = combinedNorm;
        }
      } else {
        throttleTarget = combinedNorm;
      }
    }

    // Buttons (held vs rising-edge)
    const actions: HotasButtonAction[] = ['cannon', 'rocket', 'gear', 'flaps', 'brakes', 'camera', 'rearm'];
    const held: Record<HotasButtonAction, boolean> = {
      cannon: false,
      rocket: false,
      gear: false,
      flaps: false,
      brakes: false,
      camera: false,
      rearm: false,
    };
    const edge: Record<HotasButtonAction, boolean> = {
      cannon: false,
      rocket: false,
      gear: false,
      flaps: false,
      brakes: false,
      camera: false,
      rearm: false,
    };

    for (const action of actions) {
      const nowPressed = this.readButtonPressed(this.config.buttons[action], stick, throttle);
      held[action] = nowPressed;
      edge[action] = nowPressed && !this.prevButtons[action];
      this.prevButtons[action] = nowPressed;
    }

    this.lastResult = {
      connected,
      stickConnected: Boolean(stick),
      throttleConnected: Boolean(throttle),
      isX56Detected: isX56,
      pitch,
      roll,
      yaw,
      throttleTarget,
      throttleLeverPct,
      brakesHeld: held.brakes,
      cannonHeld: held.cannon,
      rocketPressed: edge.rocket,
      gearPressed: edge.gear,
      flapsPressed: edge.flaps,
      cameraPressed: edge.camera,
      rearmPressed: edge.rearm,
    };

    return this.lastResult;
  }

  public getDiagnostics(gamepads?: GamepadLike[]): HotasDiagnostics {
    const { all, stick, throttle } = this.resolveDevices(gamepads);
    const toInfo = (g: GamepadLike): HotasConnectedDeviceInfo => ({
      id: g.id,
      index: g.index,
      label: formatDeviceLabel(g.id),
      axisCount: g.axes.length,
      buttonCount: g.buttons.length,
      isX56Stick: isX56StickId(g.id),
      isX56Throttle: isX56ThrottleId(g.id),
    });

    const getPressed = (g: GamepadLike | null): number[] => {
      if (!g) return [];
      const out: number[] = [];
      for (let i = 0; i < g.buttons.length; i++) {
        if (g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.5)) {
          out.push(i);
        }
      }
      return out;
    };

    return {
      devices: all.map(toInfo),
      stickDevice: stick ? toInfo(stick) : null,
      throttleDevice: throttle ? toInfo(throttle) : null,
      stickRawAxes: stick ? Array.from(stick.axes) : [],
      throttleRawAxes: throttle ? Array.from(throttle.axes) : [],
      stickPressedButtons: getPressed(stick),
      throttlePressedButtons: getPressed(throttle),
      processed: {
        roll: this.lastResult.roll,
        pitch: this.lastResult.pitch,
        yaw: this.lastResult.yaw,
        throttlePct: this.lastResult.throttleLeverPct,
        throttleLocked: this.throttleLocked,
      },
    };
  }

  private resetPrevButtons(): void {
    (Object.keys(this.prevButtons) as HotasButtonAction[]).forEach((k) => {
      this.prevButtons[k] = false;
    });
  }
}
