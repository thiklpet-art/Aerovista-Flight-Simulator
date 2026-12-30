import * as THREE from 'three';
import { AIRCRAFT_SPECS } from './aircraft';
import { RUNWAY_END_PRESETS } from './terrain';
import type {
  AutopilotSettings,
  AutopilotSnapshot,
  ControlInputs,
  FlightPhysicsState,
  IlsPhase,
  RunwayEndId,
} from './types';

// Full Aviation Autopilot & CAT-III ILS Autoland Flight Director
// Modes:
//  - AP Master (toggled with 'A' key or HUD MCP)
//  - A/T + SPD (Autothrottle indicated airspeed hold)
//  - HDG (Heading Select with coordinated bank & yaw damping)
//  - ALT + V/S (Altitude Capture/Hold & Vertical Speed Select)
//  - APP / ILS Autoland (Localizer centerline tracking, 3.0 deg Glideslope tracking,
//    automatic Flaps + Landing Gear configuration, Flare + Idle Retard, and Rollout Autobrake)

const M_TO_FT = 3.28084;
const M_TO_NM = 0.000539957;
const GLIDESLOPE_DEG = 3.0;
const GLIDESLOPE_TAN = Math.tan(THREE.MathUtils.degToRad(GLIDESLOPE_DEG));

function normalizeAngleDeg(deg: number): number {
  let a = deg % 360;
  if (a <= 0) a += 360;
  return a;
}

function shortestHeadingDelta(targetDeg: number, currentDeg: number): number {
  let d = ((targetDeg - currentDeg + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

export interface AutopilotStepOutput {
  inputs: ControlInputs;
  requestFlaps?: boolean;
  requestGear?: boolean;
  eventMessage?: string;
}

export class AutopilotController {
  private engaged = false;
  private autoThrottle = true;
  private hdgHold = true;
  private altHold = true;
  private vsHold = false;
  private ilsMode = false;
  private ilsRunway: RunwayEndId = 'rwy36';

  private targetSpeedKt = 100;
  private targetHeadingDeg = 360;
  private targetAltitudeFt = 1200;
  private targetVsFpm = 700;

  // Live ILS telemetry
  private ilsPhase: IlsPhase = 'OFF';
  private locDeviationDots = 0; // -2.5 (fly left) .. +2.5 (fly right)
  private gsDeviationDots = 0; // -2.5 (fly down / too high) .. +2.5 (fly up / too low)
  private ilsDistanceNm = 0;
  private ilsSignalValid = false;

  // Integrators for zero-steady-state-error flight control
  private throttleIntegral = 0.55;
  private pitchTrimIntegral = 0.04;

  public isEngaged(): boolean {
    return this.engaged;
  }

  public getIlsRunway(): RunwayEndId {
    return this.ilsRunway;
  }

  public setIlsRunway(runwayId: RunwayEndId): void {
    this.ilsRunway = runwayId;
  }

  public toggleMaster(state: FlightPhysicsState): { engaged: boolean; message: string } {
    if (state.crashed) {
      this.engaged = false;
      this.ilsPhase = 'OFF';
      return { engaged: false, message: 'Autopilot unavailable after crash' };
    }

    if (!this.engaged) {
      this.engaged = true;
      this.syncToCurrentFlight(state);
      return {
        engaged: true,
        message: this.ilsMode
          ? `Autopilot ENGAGED — ILS ${RUNWAY_END_PRESETS[this.ilsRunway].label} active`
          : `Autopilot ENGAGED — SPD ${Math.round(this.targetSpeedKt)} kt · HDG ${String(Math.round(this.targetHeadingDeg)).padStart(3, '0')}° · ALT ${Math.round(this.targetAltitudeFt)} ft`,
      };
    }

    this.engaged = false;
    this.ilsPhase = this.ilsMode ? 'ARM' : 'OFF';
    return { engaged: false, message: 'Autopilot DISENGAGED — manual flight controls active' };
  }

  public disengage(): void {
    this.engaged = false;
    this.ilsPhase = 'OFF';
  }

  public reset(state: FlightPhysicsState): void {
    this.engaged = false;
    this.ilsMode = false;
    this.ilsPhase = 'OFF';
    this.hdgHold = true;
    this.altHold = true;
    this.vsHold = false;
    this.autoThrottle = true;
    this.syncToCurrentFlight(state);
  }

  public syncToCurrentFlight(state: FlightPhysicsState): void {
    const spec = AIRCRAFT_SPECS[state.aircraftType];
    const minSafeKt = Math.round(spec.approachSpeedMs * 1.943844 * 0.92);
    const maxSafeKt = Math.round(spec.hudMaxSpeedKt * 0.92);
    const cruiseKt = Math.round(spec.cruiseSpeedMs * 1.943844);

    if (state.onGround) {
      this.targetSpeedKt = cruiseKt;
      this.targetAltitudeFt = 1500;
      this.targetVsFpm = 800;
    } else {
      this.targetSpeedKt = THREE.MathUtils.clamp(Math.round(state.airspeedKnots / 5) * 5, minSafeKt, maxSafeKt);
      this.targetAltitudeFt = Math.max(300, Math.round(state.altitudeFt / 100) * 100);
      this.targetVsFpm = THREE.MathUtils.clamp(Math.round(state.verticalSpeedFpm / 100) * 100, -1800, 1800);
      if (Math.abs(this.targetVsFpm) < 300) this.targetVsFpm = 700;
    }
    this.targetHeadingDeg = normalizeAngleDeg(Math.round(state.headingDeg));
    this.throttleIntegral = THREE.MathUtils.clamp(state.throttle, 0.15, 0.92);
    this.pitchTrimIntegral = 0.04;
  }

  public updateSettings(patch: Partial<AutopilotSettings>, state: FlightPhysicsState): void {
    const spec = AIRCRAFT_SPECS[state.aircraftType];
    const minKt = Math.round(spec.approachSpeedMs * 1.943844 * 0.78);
    const maxKt = Math.round(spec.hudMaxSpeedKt * 0.95);

    if (typeof patch.engaged === 'boolean') {
      if (patch.engaged && !this.engaged && !state.crashed) {
        this.engaged = true;
        this.throttleIntegral = THREE.MathUtils.clamp(state.throttle, 0.15, 0.92);
      } else if (!patch.engaged) {
        this.engaged = false;
      }
    }
    if (typeof patch.autoThrottle === 'boolean') {
      this.autoThrottle = patch.autoThrottle;
    }
    if (typeof patch.hdgHold === 'boolean') {
      this.hdgHold = patch.hdgHold;
      if (patch.hdgHold) this.ilsMode = false;
    }
    if (typeof patch.altHold === 'boolean') {
      this.altHold = patch.altHold;
      if (patch.altHold) {
        this.vsHold = false;
        this.ilsMode = false;
      }
    }
    if (typeof patch.vsHold === 'boolean') {
      this.vsHold = patch.vsHold;
      if (patch.vsHold) {
        this.altHold = false;
        this.ilsMode = false;
      }
    }
    if (patch.ilsRunway) {
      this.ilsRunway = patch.ilsRunway;
    }
    if (typeof patch.ilsMode === 'boolean') {
      this.ilsMode = patch.ilsMode;
      if (this.ilsMode) {
        this.hdgHold = false;
        this.altHold = false;
        this.vsHold = false;
        this.autoThrottle = true;
        this.ilsPhase = 'ARM';
        // Auto-engage AP master if user activates ILS while flying
        if (!state.crashed && !state.onGround) {
          this.engaged = true;
        }
      } else {
        this.ilsPhase = 'OFF';
        this.hdgHold = true;
        this.altHold = true;
      }
    }
    if (typeof patch.targetSpeedKt === 'number' && Number.isFinite(patch.targetSpeedKt)) {
      this.targetSpeedKt = THREE.MathUtils.clamp(Math.round(patch.targetSpeedKt), minKt, maxKt);
    }
    if (typeof patch.targetHeadingDeg === 'number' && Number.isFinite(patch.targetHeadingDeg)) {
      this.targetHeadingDeg = normalizeAngleDeg(Math.round(patch.targetHeadingDeg));
    }
    if (typeof patch.targetAltitudeFt === 'number' && Number.isFinite(patch.targetAltitudeFt)) {
      this.targetAltitudeFt = THREE.MathUtils.clamp(Math.round(patch.targetAltitudeFt), 200, 25000);
    }
    if (typeof patch.targetVsFpm === 'number' && Number.isFinite(patch.targetVsFpm)) {
      this.targetVsFpm = THREE.MathUtils.clamp(Math.round(patch.targetVsFpm), -2500, 2500);
    }
  }

  public getSnapshot(): AutopilotSnapshot {
    return {
      engaged: this.engaged,
      autoThrottle: this.autoThrottle,
      hdgHold: this.hdgHold,
      altHold: this.altHold,
      vsHold: this.vsHold,
      ilsMode: this.ilsMode,
      ilsRunway: this.ilsRunway,
      targetSpeedKt: this.targetSpeedKt,
      targetHeadingDeg: this.targetHeadingDeg,
      targetAltitudeFt: this.targetAltitudeFt,
      targetVsFpm: this.targetVsFpm,
      ilsPhase: this.ilsPhase,
      locDeviationDots: this.locDeviationDots,
      gsDeviationDots: this.gsDeviationDots,
      ilsDistanceNm: this.ilsDistanceNm,
      ilsSignalValid: this.ilsSignalValid,
    };
  }

  // Always update live ILS localizer & glideslope receiver geometry (even when AP is OFF, so pilot can hand-fly ILS!)
  public updateIlsReceiver(state: FlightPhysicsState): {
    alongM: number;
    crossTrackM: number;
    idealAltM: number;
    runwayHdg: number;
  } {
    const preset = RUNWAY_END_PRESETS[this.ilsRunway];
    // Touchdown aiming point is 55m past threshold
    const aimX = preset.thresholdX + preset.dirX * 55;
    const aimZ = preset.thresholdZ + preset.dirZ * 55;

    const dx = state.position.x - aimX;
    const dz = state.position.z - aimZ;

    // alongM > 0 means aircraft is out on final approach in front of the aiming point
    const alongM = -(dx * preset.dirX + dz * preset.dirZ);
    // Right-hand side of landing course: right = (-dirZ, 0, dirX)
    // crossTrackM > 0 means aircraft is RIGHT of centerline (fly LEFT -> negative LOC deviation)
    const crossTrackM = dx * -preset.dirZ + dz * preset.dirX;

    const horizDistM = Math.hypot(dx, dz);
    this.ilsDistanceNm = horizDistM * M_TO_NM;

    // Standard ILS localizer full-scale deflection: ~2.5 deg cone, minimum half-width 25m near threshold
    const locHalfWidth = Math.max(24, Math.abs(alongM) * Math.tan(THREE.MathUtils.degToRad(2.5)));
    // Negative crossTrackM (aircraft left of centerline) -> fly right (+dots)
    this.locDeviationDots = THREE.MathUtils.clamp((-crossTrackM / locHalfWidth) * 2.5, -2.5, 2.5);

    // Standard 3.0 deg glideslope: full-scale deflection ±0.7 deg
    const spec = AIRCRAFT_SPECS[state.aircraftType];
    const rwyEyeBase = preset.surfaceY + spec.gearHeight;
    const idealAltM = rwyEyeBase + Math.max(0, alongM) * GLIDESLOPE_TAN;
    const gsHalfHeight = Math.max(6.5, Math.abs(alongM) * Math.tan(THREE.MathUtils.degToRad(0.7)));
    // Aircraft below GS -> fly UP (+dots); aircraft above GS -> fly DOWN (-dots)
    const altErrM = idealAltM - state.position.y;
    this.gsDeviationDots = THREE.MathUtils.clamp((altErrM / gsHalfHeight) * 2.5, -2.5, 2.5);

    this.ilsSignalValid = alongM > -420 && horizDistM < 6200;

    return {
      alongM,
      crossTrackM,
      idealAltM,
      runwayHdg: preset.headingDeg,
    };
  }

  public computeInputs(
    state: FlightPhysicsState,
    manualInputs: ControlInputs,
    dt: number,
  ): AutopilotStepOutput {
    const ilsGeo = this.updateIlsReceiver(state);

    if (!this.engaged || state.crashed) {
      if (!this.ilsMode) this.ilsPhase = 'OFF';
      else this.ilsPhase = 'ARM';
      return { inputs: manualInputs };
    }

    const spec = AIRCRAFT_SPECS[state.aircraftType];
    const out: ControlInputs = {
      ...manualInputs,
    };

    let requestFlaps: boolean | undefined;
    let requestGear: boolean | undefined;
    let eventMessage: string | undefined;

    // Aircraft-tuned gains so Prop, 737, and F-16 all fly rock-solid without oscillation
    const maxBankDeg = state.aircraftType === 'jet737' ? 22 : state.aircraftType === 'f16' ? 32 : 25;
    const rollGain = state.aircraftType === 'jet737' ? 0.042 : state.aircraftType === 'f16' ? 0.032 : 0.045;
    const pitchGain = state.aircraftType === 'jet737' ? 0.09 : state.aircraftType === 'f16' ? 0.072 : 0.095;

    let desiredHdg = this.targetHeadingDeg;
    let desiredVsFpm = 0;
    let desiredSpeedKt = this.targetSpeedKt;
    let forceIdleThrottle = false;
    let forceFlarePitchDeg: number | null = null;
    let autoBrakes = false;

    // =========================================================================
    // 1. ILS AUTOLAND STATE MACHINE (ARM -> LOC -> GS -> FLARE -> ROLLOUT)
    // =========================================================================
    if (this.ilsMode) {
      const preset = RUNWAY_END_PRESETS[this.ilsRunway];
      const approachKt = Math.round(spec.approachSpeedMs * 1.943844);

      if (state.onGround) {
        // ROLLOUT phase: idle thrust, keep centerline, autobrake to full stop
        this.ilsPhase = 'ROLLOUT';
        forceIdleThrottle = true;
        autoBrakes = true;
        desiredHdg = preset.headingDeg;
        out.pitch = -0.12; // Keep nosewheel gently planted on tarmac
        out.roll = THREE.MathUtils.clamp(-state.rollDeg * 0.06, -0.5, 0.5);

        // Steer centerline on runway rollout
        const hdgErr = shortestHeadingDelta(preset.headingDeg, state.headingDeg);
        const latCorr = THREE.MathUtils.clamp(-ilsGeo.crossTrackM * 0.08, -12, 12);
        out.yaw = THREE.MathUtils.clamp((hdgErr + latCorr) * 0.06, -0.8, 0.8);
        out.throttleTarget = 0;
        out.throttleDelta = 0;
        out.brakes = true;

        if (state.airspeedKnots < 6) {
          this.engaged = false;
          this.ilsMode = false;
          this.ilsPhase = 'OFF';
          eventMessage = `ILS Autoland complete on ${preset.label} — Autopilot disengaged`;
        }
        return { inputs: out, eventMessage };
      }

      // Airborne ILS approach
      const aligned = Math.abs(ilsGeo.crossTrackM) < 160 && ilsGeo.alongM > -40;
      const inFlareZone =
        ilsGeo.alongM < 130 &&
        ilsGeo.alongM > -220 &&
        state.aglFt < 54 &&
        Math.abs(ilsGeo.crossTrackM) < 42;

      if (inFlareZone) {
        this.ilsPhase = 'FLARE';
        forceIdleThrottle = true;
        forceFlarePitchDeg = state.aircraftType === 'jet737' ? 4.8 : state.aircraftType === 'f16' ? 5.2 : 4.2;
        desiredSpeedKt = approachKt * 0.9;
      } else if (aligned && ilsGeo.alongM < 3400 && Math.abs(this.gsDeviationDots) < 2.2) {
        this.ilsPhase = 'GS';
        desiredSpeedKt = approachKt;
      } else if (Math.abs(ilsGeo.crossTrackM) < 260 && ilsGeo.alongM > 0) {
        this.ilsPhase = 'LOC';
        desiredSpeedKt = Math.round(approachKt * 1.08);
      } else {
        this.ilsPhase = 'ARM';
        desiredSpeedKt = Math.round(approachKt * 1.15);
      }

      // Automatically configure Flaps & Landing Gear on final approach
      if (ilsGeo.alongM > 0 && ilsGeo.alongM < 2200 && Math.abs(ilsGeo.crossTrackM) < 350) {
        if (!state.flapsDeployed) requestFlaps = true;
      }
      if (ilsGeo.alongM > 0 && ilsGeo.alongM < 1600 && Math.abs(ilsGeo.crossTrackM) < 280) {
        if (spec.hasRetractableGear && !state.gearDeployed) requestGear = true;
      }

      // Localizer steering: if aircraft is past threshold / behind runway, fly downwind intercept first
      if (ilsGeo.alongM < -80) {
        // Compute direct bearing to an initial approach fix (IAF) 1500m ahead of threshold
        const iafX = preset.thresholdX - preset.dirX * 1500;
        const iafZ = preset.thresholdZ - preset.dirZ * 1500;
        const toIafX = iafX - state.position.x;
        const toIafZ = iafZ - state.position.z;
        desiredHdg = normalizeAngleDeg(THREE.MathUtils.radToDeg(Math.atan2(toIafX, -toIafZ)));
        const iafAltFt = (preset.surfaceY + spec.gearHeight + 1500 * GLIDESLOPE_TAN) * M_TO_FT + 180;
        const altErrFt = iafAltFt - state.altitudeFt;
        desiredVsFpm = THREE.MathUtils.clamp(altErrFt * 1.8, -1100, 1100);
      } else {
        // Proportional-derivative localizer intercept onto extended centerline
        const interceptGain = ilsGeo.alongM < 450 ? 0.42 : 0.16;
        const maxInterceptDeg = ilsGeo.alongM < 350 ? 18 : 38;
        const interceptAngle = THREE.MathUtils.clamp(-ilsGeo.crossTrackM * interceptGain, -maxInterceptDeg, maxInterceptDeg);
        desiredHdg = normalizeAngleDeg(preset.headingDeg + interceptAngle);

        // Glideslope tracking (3.0 deg nominal)
        if (this.ilsPhase === 'GS' || this.ilsPhase === 'FLARE') {
          const targetAltM = ilsGeo.idealAltM;
          const altErrFt = (targetAltM - state.position.y) * M_TO_FT;
          // Feed-forward nominal 3 deg sink rate: V_ms * sin(3 deg) in fpm
          const nominalSinkFpm = -state.airspeedMs * Math.sin(THREE.MathUtils.degToRad(GLIDESLOPE_DEG)) * 196.85;
          desiredVsFpm = THREE.MathUtils.clamp(nominalSinkFpm + altErrFt * 4.4, -1250, 500);
        } else {
          // Hold safe intercept altitude until glideslope is captured
          const captureAltFt = Math.max(
            (preset.surfaceY + 115) * M_TO_FT,
            Math.min(this.targetAltitudeFt, (ilsGeo.idealAltM + 20) * M_TO_FT),
          );
          const altErrFt = captureAltFt - state.altitudeFt;
          desiredVsFpm = THREE.MathUtils.clamp(altErrFt * 2.0, -1000, 1000);
        }
      }
    } else {
      // =========================================================================
      // 2. STANDARD AP MODES (HDG / ALT / V/S)
      // =========================================================================
      this.ilsPhase = 'OFF';
      desiredHdg = this.hdgHold ? this.targetHeadingDeg : state.headingDeg;

      if (this.vsHold) {
        desiredVsFpm = this.targetVsFpm;
      } else if (this.altHold) {
        const altErrFt = this.targetAltitudeFt - state.altitudeFt;
        const maxRate = Math.max(450, Math.abs(this.targetVsFpm));
        desiredVsFpm = THREE.MathUtils.clamp(altErrFt * 2.2, -maxRate, maxRate);
      } else {
        desiredVsFpm = 0;
      }
    }

    // =========================================================================
    // 3. GROUND TAKEOFF GUARD (if AP engaged while still rolling on ground)
    // =========================================================================
    if (state.onGround && !this.ilsMode) {
      out.throttleTarget = 0.95;
      out.throttleDelta = 0;
      out.brakes = false;
      out.roll = THREE.MathUtils.clamp(-state.rollDeg * 0.05, -0.4, 0.4);
      const hdgErr = shortestHeadingDelta(desiredHdg, state.headingDeg);
      out.yaw = THREE.MathUtils.clamp(hdgErr * 0.05, -0.6, 0.6);
      out.pitch = state.airspeedKnots >= spec.rotateSpeedKnots ? 0.42 : 0;
      return { inputs: out };
    }

    // =========================================================================
    // 4. LATERAL FLIGHT DIRECTOR (HEADING -> BANK -> ROLL + YAW DAMPER)
    // =========================================================================
    if (this.hdgHold || this.ilsMode) {
      const hdgErr = shortestHeadingDelta(desiredHdg, state.headingDeg);
      const bankLimit = this.ilsPhase === 'FLARE' ? 4 : this.ilsPhase === 'GS' ? Math.min(maxBankDeg, 16) : maxBankDeg;
      const desiredBankDeg = THREE.MathUtils.clamp(hdgErr * 1.45, -bankLimit, bankLimit);
      const rollErr = desiredBankDeg - state.rollDeg;
      // Note: angularVelocity.z is positive when rolling LEFT (counter-clockwise), rollDeg is positive right bank
      const rollRateDegSec = -THREE.MathUtils.radToDeg(state.angularVelocity.z);
      out.roll = THREE.MathUtils.clamp(rollErr * rollGain - rollRateDegSec * 0.014, -0.85, 0.85);

      // Gentle turn coordination + yaw damping
      const yawRateDegSec = -THREE.MathUtils.radToDeg(state.angularVelocity.y);
      const coordYaw = THREE.MathUtils.clamp(desiredBankDeg * 0.008 - yawRateDegSec * 0.012, -0.35, 0.35);
      out.yaw = coordYaw;
    }

    // =========================================================================
    // 5. VERTICAL FLIGHT DIRECTOR (ALT / V/S / GS / FLARE -> PITCH)
    // =========================================================================
    if (this.altHold || this.vsHold || this.ilsMode) {
      let desiredPitchDeg: number;
      if (forceFlarePitchDeg !== null) {
        desiredPitchDeg = forceFlarePitchDeg;
      } else {
        // Stall protection: lower nose if airspeed drops dangerously close to stall
        const minSafeKt = spec.approachSpeedMs * 1.943844 * 0.85;
        if (state.airspeedKnots < minSafeKt && !state.onGround) {
          desiredVsFpm = Math.min(desiredVsFpm, -400);
        }
        const vsErr = desiredVsFpm - state.verticalSpeedFpm;
        // Map vertical speed error to desired pitch attitude (with gentle trim integrator)
        this.pitchTrimIntegral = THREE.MathUtils.clamp(
          this.pitchTrimIntegral + vsErr * 0.000018 * dt,
          -0.25,
          0.35,
        );
        const bankCompDeg = Math.abs(state.rollDeg) * 0.09;
        desiredPitchDeg = THREE.MathUtils.clamp(
          1.4 + bankCompDeg + desiredVsFpm * 0.0055 + vsErr * 0.0042,
          -12,
          14,
        );
      }

      const pitchErr = desiredPitchDeg - state.pitchDeg;
      const pitchRateDegSec = THREE.MathUtils.radToDeg(state.angularVelocity.x);
      out.pitch = THREE.MathUtils.clamp(
        this.pitchTrimIntegral + pitchErr * pitchGain - pitchRateDegSec * 0.022,
        -0.75,
        0.75,
      );
    }

    // =========================================================================
    // 6. AUTOTHROTTLE (A/T) — SMOOTH IAS SPEED HOLD
    // =========================================================================
    if (this.autoThrottle || this.ilsMode) {
      if (forceIdleThrottle) {
        this.throttleIntegral = THREE.MathUtils.damp(this.throttleIntegral, 0.0, 5.0, dt);
        out.throttleTarget = 0;
        out.throttleDelta = 0;
      } else {
        const speedErrKt = desiredSpeedKt - state.airspeedKnots;
        this.throttleIntegral = THREE.MathUtils.clamp(
          this.throttleIntegral + speedErrKt * 0.0085 * dt,
          0.08,
          0.98,
        );
        const pitchFeedForward = THREE.MathUtils.clamp(state.pitchDeg * 0.018, -0.14, 0.22);
        const cmdThrottle = THREE.MathUtils.clamp(
          this.throttleIntegral + speedErrKt * 0.024 + pitchFeedForward,
          0.05,
          1.0,
        );
        out.throttleTarget = cmdThrottle;
        out.throttleDelta = 0;
      }
    }

    out.brakes = autoBrakes || manualInputs.brakes;

    return {
      inputs: out,
      requestFlaps,
      requestGear,
      eventMessage,
    };
  }
}
