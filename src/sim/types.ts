import * as THREE from 'three';

export type CameraMode = 'chase' | 'cockpit';
export type LaunchMode = 'runway' | 'cruise';
export type CrashType = 'none' | 'terrain' | 'water' | 'building' | 'gear';
export type RunwayEndId = 'rwy36' | 'rwy18' | 'rwy09' | 'rwy27';
export type RunwaySpawnAction = 'takeoff' | 'approach' | 'flyby';
export type AircraftType = 'prop' | 'jet737' | 'f16';
export type TimeOfDay = 'day' | 'night';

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

export type IlsPhase = 'OFF' | 'ARM' | 'LOC' | 'GS' | 'FLARE' | 'ROLLOUT';
export type AtcCommandId = 'takeoff' | 'ils_approach' | 'vectors' | 'go_around' | 'weather' | 'emergency';

export interface AutopilotSettings {
  engaged: boolean;
  autoThrottle: boolean;
  hdgHold: boolean;
  altHold: boolean;
  vsHold: boolean;
  ilsMode: boolean;
  ilsRunway: RunwayEndId;
  targetSpeedKt: number;
  targetHeadingDeg: number;
  targetAltitudeFt: number;
  targetVsFpm: number;
}

export interface AutopilotSnapshot extends AutopilotSettings {
  ilsPhase: IlsPhase;
  locDeviationDots: number;
  gsDeviationDots: number;
  ilsDistanceNm: number;
  ilsSignalValid: boolean;
}

export interface AtcMessage {
  id: number;
  sender: 'PILOT' | 'ATC';
  text: string;
  time: string;
}

export interface AtcSnapshot {
  activeFrequency: string;
  clearanceStatus: string;
  clearedRunway: RunwayEndId | null;
  messages: AtcMessage[];
}

export interface PapiTelemetry {
  runwayId: RunwayEndId | null;
  whiteCount: number;
  glideAngleDeg: number;
  label: string;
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
  timeOfDay: TimeOfDay;
  aircraftLightsOn: boolean;
  rainIntensity: number; // 0..1 (Dry -> Drizzle -> Rain -> Downpour -> Thunderstorm)
  cloudCoverage: number; // 0..1 (Clear -> Few -> Scattered -> Broken -> Overcast)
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
  autopilot: AutopilotSnapshot;
  atc: AtcSnapshot;
  papi: PapiTelemetry;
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
