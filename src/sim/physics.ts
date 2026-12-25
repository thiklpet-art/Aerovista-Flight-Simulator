import * as THREE from 'three';
import { AIRCRAFT_SPECS, type AircraftSpec } from './aircraft';
import {
  AIRPORT_OBSTACLES,
  isOnRunway,
  isOverLake,
  LAKE_LEVEL,
  RUNWAY_END_PRESETS,
  RUNWAY_SURFACE_Y,
  surfaceHeightAt,
  terrainNormalAt,
} from './terrain';
import type {
  AircraftType,
  ControlInputs,
  CrashType,
  FlightPhysicsState,
  LaunchMode,
  RunwayEndId,
  RunwaySpawnAction,
} from './types';

export const FIXED_DT = 1 / 60;

// Shared atmospheric & unit conversion constants
const GRAVITY = 9.81; // m/s^2
const RHO_SEA_LEVEL = 1.225; // kg/m^3
const STALL_AOA_RAD = THREE.MathUtils.degToRad(16);
const STALL_WARN_DEG = 15.2;
const MS_TO_KNOTS = 1.943844;
const M_TO_FEET = 3.28084;
const MS_TO_FPM = 196.8504;

// Pre-allocated scratch math objects (zero GC in physics loop)
const _qInv = new THREE.Quaternion();
const _vBody = new THREE.Vector3();
const _forceBody = new THREE.Vector3();
const _forceWorld = new THREE.Vector3();
const _accelWorld = new THREE.Vector3();
const _forwardWorld = new THREE.Vector3();
const _rightWorld = new THREE.Vector3();
const _upWorld = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _qStep = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _probeWorld = new THREE.Vector3();
const _surfNormal = new THREE.Vector3(0, 1, 0);

export function createInitialFlightState(
  mode: LaunchMode = 'runway',
  aircraftType: AircraftType = 'prop',
): FlightPhysicsState {
  const state: FlightPhysicsState = {
    aircraftType,
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    angularVelocity: new THREE.Vector3(),
    throttle: 0,
    engineRpm: 0.08,
    flapsDeployed: false,
    gearDeployed: true,
    brakesActive: false,
    onGround: true,
    onRunway: true,
    airspeedMs: 0,
    airspeedKnots: 0,
    altitudeM: 0,
    altitudeFt: 0,
    aglFt: 0,
    verticalSpeedFpm: 0,
    headingDeg: 360,
    pitchDeg: 0,
    rollDeg: 0,
    aoaDeg: 0,
    gForce: 1,
    isStalling: false,
    hardLanding: false,
    crashed: false,
    crashType: 'none',
    crashReason: null,
    impactSpeedKnots: 0,
    impactSinkFpm: 0,
    airframeDamage: 0,
    crashTimeSec: 0,
  };
  resetFlightState(state, mode);
  return state;
}

export function resetFlightState(state: FlightPhysicsState, mode: LaunchMode): void {
  const spec = AIRCRAFT_SPECS[state.aircraftType];
  state.angularVelocity.set(0, 0, 0);
  state.quaternion.identity(); // Facing North (-Z)
  state.flapsDeployed = false;
  state.brakesActive = false;
  state.isStalling = false;
  state.hardLanding = false;
  state.crashed = false;
  state.crashType = 'none';
  state.crashReason = null;
  state.impactSpeedKnots = 0;
  state.impactSinkFpm = 0;
  state.airframeDamage = 0;
  state.crashTimeSec = 0;
  state.aoaDeg = 0;
  state.gForce = 1;

  if (mode === 'cruise') {
    state.position.set(0, 112, 390);
    state.velocity.set(0, 0, -spec.cruiseSpeedMs);
    state.throttle = spec.cruiseThrottle;
    state.engineRpm = spec.cruiseThrottle;
    state.gearDeployed = !spec.hasRetractableGear;
    state.onGround = false;
    state.onRunway = false;
  } else {
    state.position.set(0, RUNWAY_SURFACE_Y + spec.gearHeight, 250);
    state.velocity.set(0, 0, 0);
    state.throttle = 0;
    state.engineRpm = 0.08;
    state.gearDeployed = true;
    state.onGround = true;
    state.onRunway = true;
  }

  updateDerivedTelemetry(state, 1);
}

export function spawnFlightAtRunway(
  state: FlightPhysicsState,
  runwayId: RunwayEndId,
  action: RunwaySpawnAction,
): void {
  const preset = RUNWAY_END_PRESETS[runwayId];
  const spec = AIRCRAFT_SPECS[state.aircraftType];

  state.angularVelocity.set(0, 0, 0);
  state.brakesActive = false;
  state.isStalling = false;
  state.hardLanding = false;
  state.crashed = false;
  state.crashType = 'none';
  state.crashReason = null;
  state.impactSpeedKnots = 0;
  state.impactSinkFpm = 0;
  state.airframeDamage = 0;
  state.crashTimeSec = 0;
  state.aoaDeg = 0;
  state.gForce = 1;

  if (action === 'takeoff') {
    state.position.set(preset.thresholdX, preset.surfaceY + spec.gearHeight, preset.thresholdZ);
    state.quaternion.setFromEuler(new THREE.Euler(0, preset.yawRad, 0, 'YXZ'));
    state.velocity.set(0, 0, 0);
    state.throttle = 0;
    state.engineRpm = 0.08;
    state.flapsDeployed = false;
    state.gearDeployed = true;
    state.onGround = true;
    state.onRunway = true;
  } else if (action === 'approach') {
    const approachDist = state.aircraftType === 'jet737' ? 820 : state.aircraftType === 'f16' ? 780 : 660;
    const sx = preset.thresholdX - preset.dirX * approachDist;
    const sz = preset.thresholdZ - preset.dirZ * approachDist;
    const groundHere = surfaceHeightAt(sx, sz);
    const approachHeight = state.aircraftType === 'jet737' ? 66 : state.aircraftType === 'f16' ? 60 : 54;
    const sy = Math.max(preset.surfaceY + approachHeight, groundHere + 28);

    state.position.set(sx, sy, sz);
    state.quaternion.setFromEuler(new THREE.Euler(-0.02, preset.yawRad, 0, 'YXZ'));
    state.velocity.set(preset.dirX * spec.approachSpeedMs, -1.85, preset.dirZ * spec.approachSpeedMs);
    state.throttle = spec.approachThrottle;
    state.engineRpm = spec.approachThrottle;
    state.flapsDeployed = true;
    state.gearDeployed = true;
    state.onGround = false;
    state.onRunway = false;
  } else {
    const flybyDist = state.aircraftType === 'jet737' ? 700 : state.aircraftType === 'f16' ? 760 : 560;
    const sx = preset.thresholdX - preset.dirX * flybyDist;
    const sz = preset.thresholdZ - preset.dirZ * flybyDist;
    const groundHere = surfaceHeightAt(sx, sz);
    const flybyHeight = state.aircraftType === 'jet737' ? 42 : state.aircraftType === 'f16' ? 38 : 34;
    const sy = Math.max(preset.surfaceY + flybyHeight, groundHere + 26);

    state.position.set(sx, sy, sz);
    state.quaternion.setFromEuler(new THREE.Euler(0, preset.yawRad, 0, 'YXZ'));
    state.velocity.set(preset.dirX * spec.flybySpeedMs, 0, preset.dirZ * spec.flybySpeedMs);
    state.throttle = spec.flybyThrottle;
    state.engineRpm = spec.flybyThrottle;
    state.flapsDeployed = false;
    state.gearDeployed = !spec.hasRetractableGear;
    state.onGround = false;
    state.onRunway = false;
  }

  updateDerivedTelemetry(state, 1);
}

function computeLiftCoefficient(
  aoaRad: number,
  flaps: boolean,
  spec: AircraftSpec,
): { cl: number; postStallDrag: number; stalling: boolean } {
  const flapLift = flaps ? spec.flapLift : 0;
  const absAoa = Math.abs(aoaRad);
  const sign = aoaRad >= 0 ? 1 : -1;

  if (absAoa <= STALL_AOA_RAD) {
    return {
      cl: spec.cl0 + spec.clSlope * aoaRad + flapLift,
      postStallDrag: 0,
      stalling: false,
    };
  }

  const excess = absAoa - STALL_AOA_RAD;
  const stallBlend = Math.min(1, excess / THREE.MathUtils.degToRad(18));
  const smoothDrop = stallBlend * stallBlend * (3 - 2 * stallBlend);

  const peakCl = spec.cl0 + sign * spec.clSlope * STALL_AOA_RAD + flapLift;
  const postStallCl = sign * (0.72 + flapLift * 0.4) * Math.cos(Math.min(excess, Math.PI * 0.45));
  const cl = THREE.MathUtils.lerp(peakCl, postStallCl, smoothDrop);
  const postStallDrag = 0.42 * smoothDrop;

  return { cl, postStallDrag, stalling: true };
}

function updateDerivedTelemetry(state: FlightPhysicsState, gLoad: number): void {
  const spec = AIRCRAFT_SPECS[state.aircraftType];
  const groundH = surfaceHeightAt(state.position.x, state.position.z);
  const aglM = Math.max(0, state.position.y - (groundH + spec.gearHeight));

  state.airspeedMs = state.velocity.length();
  state.airspeedKnots = state.airspeedMs * MS_TO_KNOTS;
  state.altitudeM = Math.max(0, state.position.y - (RUNWAY_SURFACE_Y + spec.gearHeight));
  state.altitudeFt = state.altitudeM * M_TO_FEET;
  state.aglFt = aglM * M_TO_FEET;
  state.verticalSpeedFpm = state.velocity.y * MS_TO_FPM;
  state.gForce = THREE.MathUtils.lerp(state.gForce, gLoad, 0.25);

  _forwardWorld.set(0, 0, -1).applyQuaternion(state.quaternion);
  _rightWorld.set(1, 0, 0).applyQuaternion(state.quaternion);
  _upWorld.set(0, 1, 0).applyQuaternion(state.quaternion);

  let hdg = THREE.MathUtils.radToDeg(Math.atan2(_forwardWorld.x, -_forwardWorld.z));
  if (hdg <= 0) hdg += 360;
  state.headingDeg = hdg;

  const pitchRad = Math.asin(THREE.MathUtils.clamp(_forwardWorld.y, -1, 1));
  state.pitchDeg = THREE.MathUtils.radToDeg(pitchRad);

  _euler.setFromQuaternion(state.quaternion, 'YXZ');
  state.rollDeg = -THREE.MathUtils.radToDeg(_euler.z);
}

export interface PhysicsStepResult {
  justTouchedDown: boolean;
  justBouncedHard: boolean;
  justCrashed: boolean;
  crashBounceStrength: number; // 0..1 when wreckage rebounds off terrain
  impactSpeedMs: number;
  impactNormal: THREE.Vector3;
  isWaterCrash: boolean;
}

function triggerCrash(
  state: FlightPhysicsState,
  type: CrashType,
  reason: string,
  normal: THREE.Vector3,
  tumbleSideBias: number,
  result: PhysicsStepResult,
): void {
  state.crashed = true;
  state.crashType = type;
  state.crashReason = reason;
  state.airframeDamage = 100;
  state.impactSpeedKnots = Math.round(state.velocity.length() * MS_TO_KNOTS);
  state.impactSinkFpm = Math.round(Math.abs(state.velocity.y) * MS_TO_FPM);
  state.throttle = 0;
  state.isStalling = false;
  state.hardLanding = true;

  result.justCrashed = true;
  result.isWaterCrash = type === 'water';
  result.impactSpeedMs = state.velocity.length();
  result.impactNormal.copy(normal);

  const impactMag = state.velocity.length();

  if (type === 'water') {
    // Water ditching: rapid hydrodynamic deceleration & nose-down pitch splash
    state.velocity.multiplyScalar(0.32);
    state.velocity.y = Math.max(-2.5, state.velocity.y * 0.25);
    state.angularVelocity.set(-1.4, (Math.random() - 0.5) * 1.2, tumbleSideBias * 1.5);
  } else {
    // Terrain / building impact: reflect off actual surface normal with energy absorption + tumble torque
    const vn = state.velocity.dot(normal);
    if (vn < 0) {
      const restitution = type === 'building' ? 0.35 : 0.26;
      state.velocity.addScaledVector(normal, -(1 + restitution) * vn);
    }
    // Preserve skidding tangential momentum with heavy impact energy loss
    state.velocity.multiplyScalar(type === 'building' ? 0.42 : 0.62);

    const tumbleStrength = THREE.MathUtils.clamp(impactMag / 16, 0.8, 3.8);
    state.angularVelocity.set(
      (Math.random() - 0.3) * 2.2 * tumbleStrength,
      (tumbleSideBias !== 0 ? tumbleSideBias * 1.9 : (Math.random() - 0.5) * 2.6) * tumbleStrength,
      (tumbleSideBias !== 0 ? -tumbleSideBias * 2.8 : (Math.random() - 0.5) * 3.0) * tumbleStrength,
    );
  }
}

function stepCrashedPhysics(state: FlightPhysicsState, dt: number, result: PhysicsStepResult): void {
  state.crashTimeSec += dt;
  state.throttle = 0;
  state.engineRpm = Math.max(0, state.engineRpm - dt * 2.2);
  state.isStalling = false;

  const overLake = isOverLake(state.position.x, state.position.z);

  if (state.crashType === 'water' || overLake) {
    // Buoyant water drag & gentle bobbing/settling on lake surface
    const waterY = LAKE_LEVEL + 0.12;
    const depth = waterY - state.position.y;
    const buoyancy = depth > 0 ? depth * 18.0 : 0;
    state.velocity.y += (buoyancy - GRAVITY * 0.65) * dt;
    state.velocity.x *= Math.exp(-3.4 * dt);
    state.velocity.z *= Math.exp(-3.4 * dt);
    state.velocity.y *= Math.exp(-4.5 * dt);
    state.position.addScaledVector(state.velocity, dt);

    // Clamp max sink depth so floating wreckage stays visible
    if (state.position.y < LAKE_LEVEL - 0.45) {
      state.position.y = LAKE_LEVEL - 0.45;
      if (state.velocity.y < 0) state.velocity.y = 0;
    }

    state.angularVelocity.multiplyScalar(Math.exp(-3.2 * dt));
  } else {
    // Gravity + rigid-body ballistic arc & terrain slope skidding
    state.velocity.y -= GRAVITY * dt;
    // Air drag on tumbling wreckage
    state.velocity.multiplyScalar(Math.exp(-0.32 * dt));
    state.position.addScaledVector(state.velocity, dt);

    const groundH = surfaceHeightAt(state.position.x, state.position.z);
    const wreckFloor = groundH + 0.85;

    if (state.position.y <= wreckFloor) {
      state.position.y = wreckFloor;
      terrainNormalAt(state.position.x, state.position.z, _surfNormal);
      const vn = state.velocity.dot(_surfNormal);

      if (vn < -2.4) {
        // Secondary crash bounce off terrain slope!
        state.velocity.addScaledVector(_surfNormal, -1.24 * vn);
        state.velocity.multiplyScalar(0.72);
        result.crashBounceStrength = THREE.MathUtils.clamp(-vn / 14, 0.2, 1.0);
        result.impactSpeedMs = -vn;
        result.impactNormal.copy(_surfNormal);

        // Bounce spin impulse
        state.angularVelocity.x += (Math.random() - 0.5) * 2.2;
        state.angularVelocity.z += (Math.random() - 0.5) * 2.6;
      } else {
        if (vn < 0) {
          state.velocity.addScaledVector(_surfNormal, -vn);
        }
        // Heavy metal-on-ground scraping friction
        const scrapeDrag = isOnRunway(state.position.x, state.position.z) ? 2.6 : 4.2;
        state.velocity.multiplyScalar(Math.exp(-scrapeDrag * dt));
        state.angularVelocity.multiplyScalar(Math.exp(-4.5 * dt));

        // Settle cleanly to a dead stop when nearly motionless
        if (state.velocity.lengthSq() < 0.12) {
          state.velocity.set(0, 0, 0);
          state.angularVelocity.multiplyScalar(Math.exp(-8 * dt));
        }
      }
      state.onGround = true;
    } else {
      state.onGround = false;
      state.angularVelocity.multiplyScalar(Math.exp(-0.6 * dt));
    }
  }

  // Integrate tumbling orientation cleanly via quaternion
  _deltaQuat.identity();
  if (Math.abs(state.angularVelocity.y) > 1e-4) {
    _qStep.setFromAxisAngle(_axisY, state.angularVelocity.y * dt);
    _deltaQuat.multiply(_qStep);
  }
  if (Math.abs(state.angularVelocity.x) > 1e-4) {
    _qStep.setFromAxisAngle(_axisX, state.angularVelocity.x * dt);
    _deltaQuat.multiply(_qStep);
  }
  if (Math.abs(state.angularVelocity.z) > 1e-4) {
    _qStep.setFromAxisAngle(_axisZ, state.angularVelocity.z * dt);
    _deltaQuat.multiply(_qStep);
  }
  state.quaternion.multiply(_deltaQuat).normalize();

  updateDerivedTelemetry(state, 1);
}

export function stepFlightPhysics(
  state: FlightPhysicsState,
  inputs: ControlInputs,
  dt: number = FIXED_DT,
): PhysicsStepResult {
  const result: PhysicsStepResult = {
    justTouchedDown: false,
    justBouncedHard: false,
    justCrashed: false,
    crashBounceStrength: 0,
    impactSpeedMs: 0,
    impactNormal: new THREE.Vector3(0, 1, 0),
    isWaterCrash: false,
  };

  if (state.crashed) {
    stepCrashedPhysics(state, dt, result);
    return result;
  }

  const spec = AIRCRAFT_SPECS[state.aircraftType];
  const wasOnGround = state.onGround;

  // 1. Throttle & Engine spool-up
  if (inputs.throttleDelta !== 0) {
    state.throttle = THREE.MathUtils.clamp(state.throttle + inputs.throttleDelta * 0.72 * dt, 0, 1);
  } else if (inputs.throttleTarget != null) {
    state.throttle = THREE.MathUtils.clamp(inputs.throttleTarget, 0, 1);
  }
  state.engineRpm += (state.throttle - state.engineRpm) * Math.min(1, dt * spec.engineSpoolRate);
  state.flapsDeployed = inputs.flaps;
  state.gearDeployed = spec.hasRetractableGear ? (state.onGround ? true : inputs.gearDeployed) : true;
  state.brakesActive = inputs.brakes;

  // 2. Transform world velocity into aircraft body space
  _qInv.copy(state.quaternion).invert();
  _vBody.copy(state.velocity).applyQuaternion(_qInv);

  // Body axes: -Z = forward, +X = right, +Y = up
  const forwardSpeed = -_vBody.z;
  const sideSpeed = _vBody.x;
  const verticalBodySpeed = _vBody.y;
  const airspeedSq = _vBody.lengthSq();
  const airspeed = Math.sqrt(airspeedSq);

  // Air density decreases gently with altitude
  const altM = Math.max(0, state.position.y);
  const rho = RHO_SEA_LEVEL * Math.exp(-altM / 8500);
  const qBar = 0.5 * rho * airspeedSq;

  // Angle of Attack (positive when nose is above velocity vector -> airflow comes from below -> verticalBodySpeed < 0)
  const aoaRad = airspeed > 3 ? Math.atan2(-verticalBodySpeed, Math.max(forwardSpeed, 1.5)) : 0;
  const aoaDeg = THREE.MathUtils.radToDeg(aoaRad);
  state.aoaDeg = THREE.MathUtils.clamp(aoaDeg, -35, 35);

  // 3. Aerodynamic Forces in Body Space
  const groundHPre = surfaceHeightAt(state.position.x, state.position.z);
  const aglPre = Math.max(0, state.position.y - (groundHPre + spec.gearHeight));
  const groundEffectSpan = state.aircraftType === 'jet737' ? 18 : state.aircraftType === 'f16' ? 11 : 10;
  const groundEffectFactor = 1 + 0.16 * Math.max(0, 1 - aglPre / groundEffectSpan);

  const { cl, postStallDrag, stalling } = computeLiftCoefficient(aoaRad, state.flapsDeployed, spec);
  const effectiveCl = cl * groundEffectFactor;
  const flapsDrag = state.flapsDeployed ? spec.flapsDrag : 0;
  const gearDrag = spec.hasRetractableGear && state.gearDeployed ? spec.gearDrag : 0;
  const cd = spec.cd0 + flapsDrag + gearDrag + spec.inducedDragK * cl * cl + postStallDrag;

  const liftMag = qBar * spec.wingArea * effectiveCl;
  const dragMag = qBar * spec.wingArea * cd;

  const speedEfficiency = Math.max(spec.thrustSpeedFloor, 1 - spec.thrustSpeedFalloff * Math.max(0, forwardSpeed));
  const thrustMag = state.engineRpm * spec.maxThrust * speedEfficiency;

  const sideForce =
    -qBar * spec.wingArea * 0.92 * (sideSpeed / Math.max(airspeed, 4)) - sideSpeed * (spec.mass * 0.16);

  // Lift & Drag resolved from wind axes into body axes (-Z forward, +Y up)
  const sinAoa = Math.sin(aoaRad);
  const cosAoa = Math.cos(aoaRad);
  const bodyLiftY = liftMag * cosAoa + dragMag * sinAoa;
  const bodyDragZ = dragMag * cosAoa - liftMag * sinAoa;

  _forceBody.set(sideForce, bodyLiftY, -thrustMag + bodyDragZ);

  _forceWorld.copy(_forceBody).applyQuaternion(state.quaternion);
  _forceWorld.y -= spec.mass * GRAVITY;

  // 4. Control Authority & Rotational Dynamics (Quaternion integration, zero gimbal lock)
  const controlRefSpeed = state.aircraftType === 'f16' ? 56 : state.aircraftType === 'jet737' ? 44 : 28;
  const airControlFactor = THREE.MathUtils.clamp((airspeed - 5) / controlRefSpeed, 0.08, 1.35);
  const stallAuthorityDrop = stalling && !state.onGround ? 0.58 : 1.0;

  let pitchCmd = inputs.pitch * spec.maxPitchRate * airControlFactor * stallAuthorityDrop;
  let rollCmd = -inputs.roll * spec.maxRollRate * airControlFactor * stallAuthorityDrop;
  let yawCmd = -inputs.yaw * spec.maxYawRate * Math.max(0.3, airControlFactor);

  if (stalling && !state.onGround && airspeed > 8) {
    pitchCmd -= Math.sign(aoaRad || 1) * 0.36;
  }

  if (!state.onGround && airspeed > 10) {
    // Positive directional (weathercock) stability: aligns nose with relative airflow, damping sideslip
    const beta = Math.atan2(sideSpeed, Math.max(forwardSpeed, 4));
    yawCmd -= beta * 1.25;

    // Gentle turn-coordination yaw feed-forward in banked turns
    _euler.setFromQuaternion(state.quaternion, 'YXZ');
    const bankRad = -_euler.z;
    yawCmd -= Math.sin(bankRad) * 0.16 * Math.min(1, airspeed / 40);

    if (Math.abs(inputs.roll) < 0.05 && Math.abs(bankRad) < 0.75) {
      rollCmd += bankRad * 0.22;
    }

    if (Math.abs(inputs.pitch) < 0.05) {
      pitchCmd -= (aoaRad - 0.025) * 0.45;
    }
  }

  if (state.onGround) {
    const steerInput = Math.abs(inputs.yaw) > 0.01 ? inputs.yaw : inputs.roll * 0.55;
    const groundSpeedFactor = THREE.MathUtils.clamp(forwardSpeed / 14, 0, 1.1);
    yawCmd = -steerInput * 0.85 * groundSpeedFactor;
    rollCmd = 0;

    if (inputs.pitch > 0) {
      const rotateFactor = THREE.MathUtils.clamp((forwardSpeed - spec.rotatePitchStartMs) / 12, 0, 1);
      pitchCmd = inputs.pitch * 0.88 * rotateFactor;
    } else if (inputs.pitch < 0) {
      pitchCmd = inputs.pitch * 0.55;
    } else {
      pitchCmd = 0;
    }
  }

  const rotResp = state.onGround ? spec.rotRespGround : spec.rotRespAir;
  state.angularVelocity.x += (pitchCmd - state.angularVelocity.x) * Math.min(1, rotResp * dt);
  state.angularVelocity.y += (yawCmd - state.angularVelocity.y) * Math.min(1, rotResp * dt);
  state.angularVelocity.z += (rollCmd - state.angularVelocity.z) * Math.min(1, (rotResp + 1.1) * dt);

  _deltaQuat.identity();
  if (Math.abs(state.angularVelocity.y) > 1e-5) {
    _qStep.setFromAxisAngle(_axisY, state.angularVelocity.y * dt);
    _deltaQuat.multiply(_qStep);
  }
  if (Math.abs(state.angularVelocity.x) > 1e-5) {
    _qStep.setFromAxisAngle(_axisX, state.angularVelocity.x * dt);
    _deltaQuat.multiply(_qStep);
  }
  if (Math.abs(state.angularVelocity.z) > 1e-5) {
    _qStep.setFromAxisAngle(_axisZ, state.angularVelocity.z * dt);
    _deltaQuat.multiply(_qStep);
  }
  state.quaternion.multiply(_deltaQuat).normalize();

  // 5. Integrate Linear Velocity & Position
  _accelWorld.copy(_forceWorld).divideScalar(spec.mass);
  state.velocity.addScaledVector(_accelWorld, dt);
  state.position.addScaledVector(state.velocity, dt);

  // Soft world boundary gently nudges plane back if flying > 2950m from valley center
  const maxDist = 2950;
  const horizDist = Math.hypot(state.position.x, state.position.z);
  if (horizDist > maxDist) {
    const scale = maxDist / horizDist;
    state.position.x *= scale;
    state.position.z *= scale;
  }

  // 6. Airport Structure Collision Check (Hangars & Control Tower)
  const obsPad = state.aircraftType === 'jet737' ? 6.5 : 3.2;
  for (let i = 0; i < AIRPORT_OBSTACLES.length; i++) {
    const obs = AIRPORT_OBSTACLES[i];
    if (obs.destroyed) continue;
    if (
      state.position.x >= obs.minX - obsPad &&
      state.position.x <= obs.maxX + obsPad &&
      state.position.y >= obs.minY &&
      state.position.y <= obs.maxY + 2.2 &&
      state.position.z >= obs.minZ - obsPad &&
      state.position.z <= obs.maxZ + obsPad
    ) {
      const cx = (obs.minX + obs.maxX) * 0.5;
      const cz = (obs.minZ + obs.maxZ) * 0.5;
      _surfNormal.set(state.position.x - cx, 0.35, state.position.z - cz).normalize();
      triggerCrash(state, 'building', `Structure Impact (${obs.name})`, _surfNormal, 1, result);
      updateDerivedTelemetry(state, 1);
      return result;
    }
  }

  // 7. Airframe Structural Probe Collision Check (Wingtip Strike / Nose Dive / Inverted Ground Hit)
  if (!state.onGround && airspeed > 10) {
    for (let i = 0; i < spec.collisionProbes.length; i++) {
      const probe = spec.collisionProbes[i];
      _probeWorld.copy(probe.offset).applyQuaternion(state.quaternion).add(state.position);
      const probeFloor = surfaceHeightAt(_probeWorld.x, _probeWorld.z);
      if (_probeWorld.y <= probeFloor + 0.15) {
        const overLake = isOverLake(_probeWorld.x, _probeWorld.z);
        terrainNormalAt(_probeWorld.x, _probeWorld.z, _surfNormal);
        const sideBias = probe.offset.x < -1 ? -1 : probe.offset.x > 1 ? 1 : 0;
        triggerCrash(
          state,
          overLake ? 'water' : 'terrain',
          overLake ? 'Water Impact (Alpine Lake)' : `${probe.name} Ground Strike`,
          _surfNormal,
          sideBias,
          result,
        );
        updateDerivedTelemetry(state, 1);
        return result;
      }
    }
  }

  // 8. Ground, Lake & Runway Landing Gear Contact
  const groundH = surfaceHeightAt(state.position.x, state.position.z);
  const activeClearance = spec.hasRetractableGear && !state.gearDeployed ? spec.bellyClearance : spec.gearHeight;
  const minCenterY = groundH + activeClearance;
  const onRunwayNow = isOnRunway(state.position.x, state.position.z);
  const overLakeNow = isOverLake(state.position.x, state.position.z);
  state.onRunway = onRunwayNow;

  const touchingGround =
    state.position.y < minCenterY ||
    (state.position.y <= minCenterY + 0.01 && state.velocity.y <= 0 && _forceWorld.y <= 0);

  if (touchingGround) {
    // Ditching into Alpine Lake
    if (overLakeNow) {
      _surfNormal.set(0, 1, 0);
      triggerCrash(state, 'water', 'Water Ditching (Alpine Lake)', _surfNormal, 0.6, result);
      updateDerivedTelemetry(state, 1);
      return result;
    }

    // Belly landing if retractable-gear aircraft touches down with landing gear up!
    if (spec.hasRetractableGear && !state.gearDeployed) {
      terrainNormalAt(state.position.x, state.position.z, _surfNormal);
      triggerCrash(
        state,
        'gear',
        'Gear-Up Belly Landing — press G to lower landing gear',
        _surfNormal,
        0.5,
        result,
      );
      updateDerivedTelemetry(state, 1);
      return result;
    }

    terrainNormalAt(state.position.x, state.position.z, _surfNormal);
    const impactAlongNormal = Math.max(0, -state.velocity.dot(_surfNormal));
    const impactVertical = Math.max(0, -state.velocity.y);
    const impactSpeed = Math.max(impactAlongNormal, impactVertical);

    // Current attitude on impact
    _forwardWorld.set(0, 0, -1).applyQuaternion(state.quaternion);
    const impactPitchDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(_forwardWorld.y, -1, 1)));
    _euler.setFromQuaternion(state.quaternion, 'YXZ');
    const impactRollDeg = Math.abs(THREE.MathUtils.radToDeg(_euler.z));
    const slopeAngleDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(_surfNormal.y, -1, 1)));

    if (!wasOnGround && impactSpeed > 0.8) {
      // Catastrophic crash conditions: severe sink rate, nose-dive, extreme bank, or steep mountain slope
      const severeSink = impactSpeed >= 11.2;
      const steepMountainHit = !onRunwayNow && slopeAngleDeg > 24 && airspeed > 18;
      const noseDiveHit = impactPitchDeg < -11 && airspeed > 16;
      const wingRollCrash = impactRollDeg > 34 && airspeed > 14;

      if (severeSink || steepMountainHit || noseDiveHit || wingRollCrash) {
        const reason = steepMountainHit
          ? 'Mountain Slope Impact'
          : noseDiveHit
            ? 'Nose-First Ground Impact'
            : wingRollCrash
              ? 'Excessive Bank Ground Strike'
              : 'Severe Landing Impact';
        triggerCrash(
          state,
          'terrain',
          reason,
          _surfNormal,
          _euler.z >= 0 ? -1 : 1,
          result,
        );
        updateDerivedTelemetry(state, 1);
        return result;
      }

      // Hard landing with suspension shock bounce (6.0 .. 11.2 m/s sink)
      if (impactSpeed >= 6.0 || impactRollDeg > 22) {
        state.airframeDamage = Math.min(95, state.airframeDamage + Math.round(impactSpeed * 4.5));
        state.hardLanding = true;
        result.justBouncedHard = true;
        result.justTouchedDown = true;
        result.impactSpeedMs = impactSpeed;
        result.impactNormal.copy(_surfNormal);

        // Realistic gear shock rebound
        state.position.y = minCenterY + 0.08;
        state.velocity.y = impactSpeed * 0.34;
        state.velocity.x *= 0.88;
        state.velocity.z *= 0.88;
        state.onGround = false;
        updateDerivedTelemetry(state, 2.8);
        return result;
      }

      // Normal smooth touchdown!
      result.justTouchedDown = true;
      result.impactSpeedMs = impactSpeed;
    }

    state.position.y = minCenterY;
    if (state.velocity.y < 0) {
      state.velocity.y = 0;
    }
    state.onGround = true;

    // Level wings and settle nose gear onto the runway when grounded (preserving takeoff pitch-up!)
    _euler.setFromQuaternion(state.quaternion, 'YXZ');
    const targetRoll = 0;
    const maxGroundPitch = state.aircraftType === 'jet737' ? 0.195 : state.aircraftType === 'f16' ? 0.21 : 0.227; // tail-strike clearance pitch limit on main gear
    if (inputs.pitch > 0 && forwardSpeed > spec.rotatePitchStartMs) {
      if (_euler.x > maxGroundPitch) {
        _euler.x = maxGroundPitch;
        if (state.angularVelocity.x > 0) state.angularVelocity.x = 0;
      }
    } else {
      _euler.x = THREE.MathUtils.lerp(_euler.x, 0, Math.min(1, dt * 7));
    }
    _euler.z = THREE.MathUtils.lerp(_euler.z, targetRoll, Math.min(1, dt * 8));
    state.quaternion.setFromEuler(_euler);

    // Apply rolling resistance, wheel brakes, and tire lateral grip horizontally in ground plane
    const horizSpeed = Math.hypot(state.velocity.x, state.velocity.z);
    if (horizSpeed > 0.001) {
      const rollingCoeff = onRunwayNow ? 0.014 : 0.075;
      const brakeDecel = inputs.brakes ? spec.brakeDecel : 0;
      const totalDecel = (rollingCoeff * GRAVITY + brakeDecel) * dt;

      _forwardWorld.set(0, 0, -1).applyQuaternion(state.quaternion);
      _forwardWorld.y = 0;
      if (_forwardWorld.lengthSq() > 1e-6) {
        _forwardWorld.normalize();
      } else {
        _forwardWorld.set(0, 0, -1);
      }
      _rightWorld.set(-_forwardWorld.z, 0, _forwardWorld.x);

      let fwdSpeed = state.velocity.x * _forwardWorld.x + state.velocity.z * _forwardWorld.z;
      let latSpeed = state.velocity.x * _rightWorld.x + state.velocity.z * _rightWorld.z;

      if (Math.abs(fwdSpeed) <= totalDecel) {
        fwdSpeed = 0;
      } else {
        fwdSpeed -= Math.sign(fwdSpeed) * totalDecel;
      }
      if (fwdSpeed < 0 && state.throttle < 0.05) {
        fwdSpeed = 0;
      }
      latSpeed *= Math.exp(-10 * dt);

      state.velocity.x = _forwardWorld.x * fwdSpeed + _rightWorld.x * latSpeed;
      state.velocity.z = _forwardWorld.z * fwdSpeed + _rightWorld.z * latSpeed;
    }
    if (state.velocity.y < 0) state.velocity.y = 0;
  } else {
    state.onGround = false;
  }

  const positiveAoaStall = aoaDeg > STALL_WARN_DEG && airspeed > 10;
  const lowSpeedStall =
    state.airspeedKnots < (state.flapsDeployed ? spec.stallWarnFlapsKt : spec.stallWarnCleanKt) && state.aglFt > 25;
  state.isStalling = !state.onGround && (positiveAoaStall || lowSpeedStall);

  const maxG = state.aircraftType === 'f16' ? 9.0 : 5.5;
  const minG = state.aircraftType === 'f16' ? -3.5 : -2.5;
  const gLoad = state.onGround ? 1.0 : THREE.MathUtils.clamp(bodyLiftY / (spec.mass * GRAVITY), minG, maxG);

  updateDerivedTelemetry(state, gLoad);

  return result;
}
