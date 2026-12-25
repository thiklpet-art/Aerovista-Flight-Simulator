import * as THREE from 'three';

export type CameraMode = 'chase' | 'cockpit';
export type LaunchMode = 'runway' | 'cruise';
export type CrashType = 'none' | 'terrain' | 'water' | 'building' | 'gear';
export type RunwayEndId = 'rwy36' | 'rwy18' | 'rwy09' | 'rwy27';
export type RunwaySpawnAction = 'takeoff' | 'approach' | 'flyby';
export type AircraftType = 'prop' | 'jet737' | 'f16';

export interface ControlInputs {
  pitch: number; // -1 (nose down) to +1 (nose up)
  roll: number; // -1 (left bank) to +1 (right bank)
  yaw: number; // -1 (yaw left) to +1 (yaw right)
  throttleDelta: number; // -1, 0, +1
  throttleTarget?: number | null; // 0..1 absolute physical throttle lever override
  brakes: boolean;
  flaps: boolean;
  gearDeployed: boolean;
}

export interface FlightPhysicsState {
  aircraftType: AircraftType;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  quaternion: THREE.Quaternion;
  angularVelocity: THREE.Vector3; // body space: x=pitch rate, y=yaw rate, z=roll rate
  throttle: number; // 0..1 target
  engineRpm: number; // 0..1 smoothed engine response
  flapsDeployed: boolean;
  gearDeployed: boolean;
  brakesActive: boolean;
  onGround: boolean;
  onRunway: boolean;
  airspeedMs: number;
  airspeedKnots: number;
  altitudeM: number;
  altitudeFt: number;
  aglFt: number;
  verticalSpeedFpm: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
  gForce: number;
  isStalling: boolean;
  hardLanding: boolean;
  crashed: boolean;
  crashType: CrashType;
  crashReason: string | null;
  impactSpeedKnots: number;
  impactSinkFpm: number;
  airframeDamage: number; // 0..100
  crashTimeSec: number;
}

export interface TelemetrySnapshot {
  aircraftType: AircraftType;
  airspeedKnots: number;
  altitudeFt: number;
  aglFt: number;
  verticalSpeedFpm: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
  gForce: number;
  throttlePct: number;
  flapsDeployed: boolean;
  gearDeployed: boolean;
  brakesActive: boolean;
  onGround: boolean;
  isStalling: boolean;
  hardLanding: boolean;
  crashed: boolean;
  crashType: CrashType;
  crashReason: string | null;
  impactSpeedKnots: number;
  impactSinkFpm: number;
  airframeDamage: number;
  cameraMode: CameraMode;
  ringsCleared: number;
  totalRings: number;
  activeRingIndex: number;
  nextRingDistanceM: number;
  nextRingBearingDeg: number;
  positionX: number;
  positionZ: number;
  radarRings: RadarRingBlip[];
  lastEventMessage: string | null;
  rocketsRemaining: number;
  maxRockets: number;
  ammoRemaining: number;
  maxAmmo: number;
  afterburnerActive: boolean;
  destroyedBuildings: number;
  totalBuildings: number;
  destroyedTrees: number;
  hotasConnected: boolean;
  hotasLabel: string | null;
}

export interface RadarRingBlip {
  id: number;
  x: number;
  z: number;
  cleared: boolean;
}

export interface SkyRingConfig {
  id: number;
  position: THREE.Vector3;
  yawRad: number;
  radius: number;
  cleared: boolean;
}
