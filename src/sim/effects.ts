import * as THREE from 'three';
import { GpuParticleSystem } from './gpuParticles';
import { surfaceHeightAt } from './terrain';
import type { AircraftType } from './types';

interface DebrisPiece {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: THREE.Vector3;
  age: number;
  maxAge: number;
}

const MAX_DEBRIS = 64;

const _dummy = new THREE.Object3D();
const _tmpColor = new THREE.Color();
const _cStart = new THREE.Color();
const _cEnd = new THREE.Color();
const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
const _wingLeft = new THREE.Vector3();
const _wingRight = new THREE.Vector3();
const _nozzlePos = new THREE.Vector3();
const _backDir = new THREE.Vector3();

export class FlightEffectsManager {
  public readonly group: THREE.Group;

  private gpuParticles: GpuParticleSystem;

  private debrisMesh: THREE.InstancedMesh;
  private debris: DebrisPiece[] = [];
  private debrisCursor = 0;

  private smokeEmitAccum = 0;
  private ruinSmokeAccum = 0;
  private ruinSmokeCursor = 0;
  private contrailAccum = 0;
  private exhaustAccum = 0;

  constructor(
    sunDirection: THREE.Vector3 = new THREE.Vector3(0.58, 0.52, -0.62).normalize(),
    fogColorHex = 0xc9dff2,
    isSoftwareGl = false,
  ) {
    this.group = new THREE.Group();

    // GPU-simulated dual-pool volumetric particle system (zero per-particle CPU simulation loops)
    this.gpuParticles = new GpuParticleSystem(sunDirection, fogColorHex, isSoftwareGl);
    this.group.add(this.gpuParticles.group);

    // Pooled rigid tumbling aircraft & masonry debris shards
    const debrisGeo = new THREE.BoxGeometry(1, 0.22, 0.72);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.45,
      metalness: 0.5,
    });
    this.debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
    this.debrisMesh.frustumCulled = false;

    const palette = [0xf4f7fb, 0xc8282b, 0x162b49, 0x2a313c, 0xcbd5e1];
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: new THREE.Vector3(1, 1, 1),
        age: 0,
        maxAge: 12,
      });
      this.debrisMesh.setMatrixAt(i, _zeroMatrix);
      this.debrisMesh.setColorAt(i, _tmpColor.setHex(palette[i % palette.length]));
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    this.group.add(this.debrisMesh);
  }

  private allocateDebris(): DebrisPiece {
    const d = this.debris[this.debrisCursor];
    this.debrisCursor = (this.debrisCursor + 1) % MAX_DEBRIS;
    return d;
  }

  /**
   * Emits continuous GPU wingtip contrails / aerodynamic vortices and jet afterburner exhaust plumes.
   */
  public emitAircraftTrails(
    aircraftType: AircraftType,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    velocity: THREE.Vector3,
    airspeedKnots: number,
    gForce: number,
    engineRpm: number,
    onGround: boolean,
    crashed: boolean,
    dt: number,
  ): void {
    if (crashed) return;

    // 1. Wingtip condensation vortices & high-speed contrails (GPU alpha pool)
    const speedFactor = THREE.MathUtils.clamp((airspeedKnots - 95) / 140, 0, 1);
    const gFactor = THREE.MathUtils.clamp((Math.abs(gForce) - 1.55) / 2.2, 0, 1);
    const vortexStrength = onGround ? 0 : Math.max(speedFactor * 0.65, gFactor);

    if (vortexStrength > 0.06) {
      this.contrailAccum += dt;
      const rate = aircraftType === 'f16' ? 0.014 : 0.018;
      if (this.contrailAccum >= rate) {
        this.contrailAccum = 0;

        if (aircraftType === 'f16') {
          _wingLeft.set(-4.92, -0.02, 1.55);
          _wingRight.set(4.92, -0.02, 1.55);
        } else if (aircraftType === 'jet737') {
          _wingLeft.set(-10.4, 0.9, 2.25);
          _wingRight.set(10.4, 0.9, 2.25);
        } else {
          _wingLeft.set(-5.45, 0.55, -0.2);
          _wingRight.set(5.45, 0.55, -0.2);
        }

        _wingLeft.applyQuaternion(quat).add(pos);
        _wingRight.applyQuaternion(quat).add(pos);

        _cStart.setRGB(0.96, 0.98, 1.0);
        _cEnd.setRGB(0.84, 0.91, 0.98);

        for (let s = 0; s < 2; s++) {
          const wp = s === 0 ? _wingLeft : _wingRight;
          this.gpuParticles.emit({
            x: wp.x,
            y: wp.y,
            z: wp.z,
            vx: velocity.x * 0.03 + (Math.random() - 0.5) * 0.8,
            vy: velocity.y * 0.03 + (Math.random() - 0.5) * 0.6,
            vz: velocity.z * 0.03 + (Math.random() - 0.5) * 0.8,
            lifetime: 1.45 + vortexStrength * 1.4,
            gravity: -0.15,
            drag: 1.4,
            turbulence: 1.6,
            sizeStart: aircraftType === 'jet737' ? 1.15 : 0.7,
            sizeEnd: aircraftType === 'jet737' ? 4.6 : 3.1,
            opacity: 0.24 + vortexStrength * 0.26,
            kind: 0,
            colorStart: _cStart,
            colorEnd: _cEnd,
            additive: false,
          });
        }
      }
    }

    // 2. Jet afterburner plasma plume (F-16) & twin-turbofan heat exhaust (737)
    if ((aircraftType === 'f16' || aircraftType === 'jet737') && engineRpm > 0.35) {
      this.exhaustAccum += dt;
      const interval = aircraftType === 'f16' && engineRpm > 0.78 ? 0.011 : 0.024;
      if (this.exhaustAccum >= interval) {
        this.exhaustAccum = 0;
        _backDir.set(0, 0, 1).applyQuaternion(quat);

        if (aircraftType === 'f16') {
          _nozzlePos.set(0, -0.04, 6.25).applyQuaternion(quat).add(pos);
          const ab = engineRpm > 0.78;
          if (ab) {
            _cStart.setRGB(1.0, 0.78, 0.35);
            _cEnd.setRGB(0.28, 0.52, 1.0);
            this.gpuParticles.emit({
              x: _nozzlePos.x + (Math.random() - 0.5) * 0.18,
              y: _nozzlePos.y + (Math.random() - 0.5) * 0.18,
              z: _nozzlePos.z + (Math.random() - 0.5) * 0.18,
              vx: velocity.x * 0.25 + _backDir.x * 38,
              vy: velocity.y * 0.25 + _backDir.y * 38,
              vz: velocity.z * 0.25 + _backDir.z * 38,
              lifetime: 0.14 + Math.random() * 0.07,
              gravity: 0.4,
              drag: 3.5,
              turbulence: 0.5,
              sizeStart: 1.35,
              sizeEnd: 0.45,
              opacity: 0.72,
              kind: 1,
              colorStart: _cStart,
              colorEnd: _cEnd,
              additive: true,
            });
          } else {
            _cStart.setRGB(0.76, 0.80, 0.86);
            _cEnd.setRGB(0.62, 0.68, 0.76);
            this.gpuParticles.emit({
              x: _nozzlePos.x,
              y: _nozzlePos.y,
              z: _nozzlePos.z,
              vx: velocity.x * 0.12 + _backDir.x * 16,
              vy: velocity.y * 0.12 + _backDir.y * 16,
              vz: velocity.z * 0.12 + _backDir.z * 16,
              lifetime: 0.42,
              gravity: 0.3,
              drag: 2.2,
              turbulence: 0.9,
              sizeStart: 0.75,
              sizeEnd: 2.4,
              opacity: 0.18 * engineRpm,
              kind: 0,
              colorStart: _cStart,
              colorEnd: _cEnd,
              additive: false,
            });
          }
        } else {
          // AeroJet 737 twin underwing turbofan exhaust
          _cStart.setRGB(0.84, 0.88, 0.94);
          _cEnd.setRGB(0.74, 0.80, 0.88);
          for (let e = -1; e <= 1; e += 2) {
            _nozzlePos.set(e * 3.85, -0.82, 0.45).applyQuaternion(quat).add(pos);
            this.gpuParticles.emit({
              x: _nozzlePos.x,
              y: _nozzlePos.y,
              z: _nozzlePos.z,
              vx: velocity.x * 0.1 + _backDir.x * 18,
              vy: velocity.y * 0.1 + _backDir.y * 18,
              vz: velocity.z * 0.1 + _backDir.z * 18,
              lifetime: 0.68,
              gravity: 0.2,
              drag: 1.9,
              turbulence: 1.2,
              sizeStart: 1.1,
              sizeEnd: 3.6,
              opacity: 0.16 * engineRpm,
              kind: 0,
              colorStart: _cStart,
              colorEnd: _cEnd,
              additive: false,
            });
          }
        }
      }
    }
  }

  public spawnTouchdownDust(pos: THREE.Vector3, impactSpeedMs: number, isHard: boolean): void {
    const count = isHard ? 28 : 12;
    for (let i = 0; i < count; i++) {
      const isSpark = isHard && i < 10;
      const spread = isHard ? 10.5 : 4.6;
      if (isSpark) {
        _cStart.setRGB(1.0, 0.95, 0.55);
        _cEnd.setRGB(0.98, 0.35, 0.08);
      } else {
        _cStart.setRGB(0.88, 0.90, 0.93);
        _cEnd.setRGB(0.58, 0.63, 0.70);
      }

      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 2.8,
        y: pos.y - 0.9 + Math.random() * 0.4,
        z: pos.z + (Math.random() - 0.5) * 2.4,
        vx: (Math.random() - 0.5) * spread,
        vy: 1.4 + Math.random() * (isHard ? 6.5 : 2.5),
        vz: (Math.random() - 0.5) * spread,
        lifetime: isSpark ? 0.5 + Math.random() * 0.35 : 0.85 + Math.random() * 0.8,
        gravity: isSpark ? -14.0 : 0.4,
        drag: isSpark ? 0.8 : 2.1,
        turbulence: isSpark ? 0.4 : 1.5,
        sizeStart: isSpark ? 0.45 : 0.9 + impactSpeedMs * 0.07,
        sizeEnd: isSpark ? 0.1 : 3.8 + impactSpeedMs * 0.22,
        opacity: isSpark ? 0.95 : 0.52,
        kind: isSpark ? 2 : 0,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: isSpark,
      });
    }
  }

  public spawnCrashBurst(
    pos: THREE.Vector3,
    velocity: THREE.Vector3,
    normal: THREE.Vector3,
    isWater: boolean,
  ): void {
    const speed = velocity.length();
    const intensity = THREE.MathUtils.clamp(speed / 35, 0.55, 1.8);

    if (isWater) {
      _cStart.setRGB(0.95, 0.98, 1.0);
      _cEnd.setRGB(0.55, 0.84, 0.98);
      for (let i = 0; i < 85; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radial = (4 + Math.random() * 18) * intensity;
        this.gpuParticles.emit({
          x: pos.x + (Math.random() - 0.5) * 4.8,
          y: pos.y + Math.random() * 1.4,
          z: pos.z + (Math.random() - 0.5) * 4.8,
          vx: Math.cos(angle) * radial + velocity.x * 0.22,
          vy: (9 + Math.random() * 20) * intensity,
          vz: Math.sin(angle) * radial + velocity.z * 0.22,
          lifetime: 1.15 + Math.random() * 1.2,
          gravity: -14.5,
          drag: 0.75,
          turbulence: 1.4,
          sizeStart: 1.2 + Math.random() * 1.4,
          sizeEnd: 4.8 + Math.random() * 3.2,
          opacity: 0.68,
          kind: 3,
          colorStart: _cStart,
          colorEnd: _cEnd,
          additive: false,
        });
      }
      return;
    }

    // Incandescent GPU fireball core (additive)
    for (let i = 0; i < 64; i++) {
      const speedKick = (6 + Math.random() * 16) * intensity;
      _cStart.setRGB(1.0, i % 2 === 0 ? 0.92 : 0.58, i % 2 === 0 ? 0.45 : 0.12);
      _cEnd.setRGB(0.75, 0.16, 0.04);
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 3.4,
        y: pos.y + Math.random() * 1.8,
        z: pos.z + (Math.random() - 0.5) * 3.4,
        vx: (Math.random() - 0.5) * speedKick + normal.x * 6 + velocity.x * 0.2,
        vy: 3.5 + Math.random() * 12 * intensity + normal.y * 5,
        vz: (Math.random() - 0.5) * speedKick + normal.z * 6 + velocity.z * 0.2,
        lifetime: 0.65 + Math.random() * 0.85,
        gravity: 2.2,
        drag: 1.6,
        turbulence: 2.2,
        sizeStart: 2.2 + Math.random() * 2.0,
        sizeEnd: 9.2 + Math.random() * 4.5,
        opacity: 0.82,
        kind: 1,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: true,
      });
    }

    // Dense dark billowing smoke column (alpha)
    _cStart.setRGB(0.28, 0.27, 0.30);
    _cEnd.setRGB(0.11, 0.12, 0.14);
    for (let i = 0; i < 54; i++) {
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 4.8,
        y: pos.y + 0.8 + Math.random() * 2.2,
        z: pos.z + (Math.random() - 0.5) * 4.8,
        vx: (Math.random() - 0.5) * 12 + velocity.x * 0.16,
        vy: 4.0 + Math.random() * 9.5,
        vz: (Math.random() - 0.5) * 12 + velocity.z * 0.16,
        lifetime: 2.6 + Math.random() * 2.6,
        gravity: 1.6,
        drag: 1.25,
        turbulence: 3.6,
        sizeStart: 2.8 + Math.random() * 1.8,
        sizeEnd: 12.5 + Math.random() * 5.8,
        opacity: 0.72,
        kind: 0,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: false,
      });
    }

    // High-velocity glowing GPU sparks
    _cStart.setRGB(1.0, 0.94, 0.42);
    _cEnd.setRGB(0.95, 0.24, 0.06);
    for (let i = 0; i < 72; i++) {
      this.gpuParticles.emit({
        x: pos.x,
        y: pos.y + 0.5,
        z: pos.z,
        vx: (Math.random() - 0.5) * 32 * intensity + velocity.x * 0.35,
        vy: 7 + Math.random() * 19 * intensity,
        vz: (Math.random() - 0.5) * 32 * intensity + velocity.z * 0.35,
        lifetime: 0.8 + Math.random() * 0.9,
        gravity: -14.5,
        drag: 0.6,
        turbulence: 0.8,
        sizeStart: 0.65,
        sizeEnd: 0.12,
        opacity: 0.95,
        kind: 2,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: true,
      });
    }

    // Structural tumbling aircraft debris shards
    for (let i = 0; i < 18; i++) {
      const d = this.allocateDebris();
      d.active = true;
      d.pos.set(
        pos.x + (Math.random() - 0.5) * 3.5,
        pos.y + 0.5 + Math.random() * 1.5,
        pos.z + (Math.random() - 0.5) * 3.5,
      );
      d.vel.set(
        (Math.random() - 0.5) * 20 * intensity + velocity.x * 0.48 + normal.x * 6,
        5 + Math.random() * 14 * intensity + normal.y * 5,
        (Math.random() - 0.5) * 20 * intensity + velocity.z * 0.48 + normal.z * 6,
      );
      d.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      d.rotVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      d.scale.set(0.5 + Math.random() * 1.4, 0.4 + Math.random() * 0.9, 0.5 + Math.random() * 1.3);
      d.age = 0;
      d.maxAge = 14;
    }
  }

  public emitWreckSmoke(pos: THREE.Vector3, dt: number, isWater: boolean): void {
    this.smokeEmitAccum += dt;
    const rate = isWater ? 0.16 : 0.055;
    if (this.smokeEmitAccum < rate) return;
    this.smokeEmitAccum = 0;

    if (isWater) {
      _cStart.setRGB(0.88, 0.95, 1.0);
      _cEnd.setRGB(0.32, 0.72, 0.95);
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 1.5,
        y: pos.y + 0.25,
        z: pos.z + (Math.random() - 0.5) * 1.5,
        vx: (Math.random() - 0.5) * 2.0,
        vy: 1.0 + Math.random() * 1.2,
        vz: (Math.random() - 0.5) * 2.0,
        lifetime: 1.8,
        gravity: -1.8,
        drag: 1.2,
        turbulence: 1.2,
        sizeStart: 1.2,
        sizeEnd: 4.5,
        opacity: 0.48,
        kind: 3,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: false,
      });
    } else {
      const isEmber = Math.random() < 0.28;
      if (isEmber) {
        _cStart.setRGB(1.0, 0.62, 0.18);
        _cEnd.setRGB(0.85, 0.18, 0.04);
      } else {
        _cStart.setRGB(0.24, 0.26, 0.30);
        _cEnd.setRGB(0.11, 0.12, 0.14);
      }
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 1.6,
        y: pos.y + 0.7,
        z: pos.z + (Math.random() - 0.5) * 1.6,
        vx: 1.5 + (Math.random() - 0.5) * 2.0,
        vy: 4.4 + Math.random() * 2.8,
        vz: (Math.random() - 0.5) * 2.0,
        lifetime: isEmber ? 1.15 : 3.4 + Math.random() * 1.8,
        gravity: 1.2,
        drag: 0.85,
        turbulence: 3.2,
        sizeStart: isEmber ? 1.1 : 1.9,
        sizeEnd: isEmber ? 2.4 : 9.6,
        opacity: isEmber ? 0.75 : 0.62,
        kind: isEmber ? 1 : 0,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: isEmber,
      });
    }
  }

  public spawnRocketTrailPuff(pos: THREE.Vector3, rocketVel: THREE.Vector3): void {
    // Dense silky white-ivory rocket exhaust smoke + incandescent booster glow
    _cStart.setRGB(0.99, 0.94, 0.82);
    _cEnd.setRGB(0.76, 0.82, 0.89);
    for (let i = 0; i < 2; i++) {
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 0.35,
        y: pos.y + (Math.random() - 0.5) * 0.35,
        z: pos.z + (Math.random() - 0.5) * 0.35,
        vx: -rocketVel.x * 0.04 + (Math.random() - 0.5) * 1.8,
        vy: -rocketVel.y * 0.04 + 0.7 + Math.random() * 1.2,
        vz: -rocketVel.z * 0.04 + (Math.random() - 0.5) * 1.8,
        lifetime: 1.25 + Math.random() * 0.65,
        gravity: 0.55,
        drag: 1.6,
        turbulence: 1.8,
        sizeStart: 0.9,
        sizeEnd: 4.8,
        opacity: 0.54,
        kind: 0,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: false,
      });
    }

    _cStart.setRGB(1.0, 0.86, 0.45);
    _cEnd.setRGB(0.95, 0.36, 0.08);
    this.gpuParticles.emit({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: -rocketVel.x * 0.08,
      vy: -rocketVel.y * 0.08,
      vz: -rocketVel.z * 0.08,
      lifetime: 0.14,
      gravity: 0,
      drag: 2.5,
      turbulence: 0.2,
      sizeStart: 1.25,
      sizeEnd: 0.4,
      opacity: 0.85,
      kind: 1,
      colorStart: _cStart,
      colorEnd: _cEnd,
      additive: true,
    });
  }

  public spawnRocketExplosion(pos: THREE.Vector3, isWater: boolean): void {
    if (isWater) {
      _cStart.setRGB(0.95, 0.99, 1.0);
      _cEnd.setRGB(0.54, 0.84, 0.98);
      for (let i = 0; i < 72; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radial = 3 + Math.random() * 16;
        this.gpuParticles.emit({
          x: pos.x + (Math.random() - 0.5) * 3.2,
          y: pos.y + 0.5,
          z: pos.z + (Math.random() - 0.5) * 3.2,
          vx: Math.cos(angle) * radial,
          vy: 14 + Math.random() * 24,
          vz: Math.sin(angle) * radial,
          lifetime: 1.1 + Math.random() * 1.0,
          gravity: -16.0,
          drag: 0.7,
          turbulence: 1.4,
          sizeStart: 1.5 + Math.random() * 1.2,
          sizeEnd: 5.5 + Math.random() * 3.2,
          opacity: 0.72,
          kind: 3,
          colorStart: _cStart,
          colorEnd: _cEnd,
          additive: false,
        });
      }
      return;
    }

    // Incandescent GPU rocket fireball
    for (let i = 0; i < 48; i++) {
      _cStart.setRGB(1.0, i % 2 === 0 ? 0.93 : 0.58, i % 2 === 0 ? 0.48 : 0.14);
      _cEnd.setRGB(0.72, 0.15, 0.04);
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 3.0,
        y: pos.y + 0.7 + Math.random() * 1.6,
        z: pos.z + (Math.random() - 0.5) * 3.0,
        vx: (Math.random() - 0.5) * 20,
        vy: 6 + Math.random() * 16,
        vz: (Math.random() - 0.5) * 20,
        lifetime: 0.58 + Math.random() * 0.68,
        gravity: 2.8,
        drag: 1.75,
        turbulence: 2.4,
        sizeStart: 2.6 + Math.random() * 2.2,
        sizeEnd: 10.5 + Math.random() * 4.8,
        opacity: 0.86,
        kind: 1,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: true,
      });
    }

    // Dense rising blast smoke
    _cStart.setRGB(0.28, 0.27, 0.30);
    _cEnd.setRGB(0.11, 0.12, 0.14);
    for (let i = 0; i < 40; i++) {
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 3.8,
        y: pos.y + 1.2 + Math.random() * 1.8,
        z: pos.z + (Math.random() - 0.5) * 3.8,
        vx: (Math.random() - 0.5) * 11,
        vy: 7 + Math.random() * 11,
        vz: (Math.random() - 0.5) * 11,
        lifetime: 2.2 + Math.random() * 2.0,
        gravity: 1.8,
        drag: 1.2,
        turbulence: 3.4,
        sizeStart: 3.0 + Math.random() * 1.8,
        sizeEnd: 13.0 + Math.random() * 5.2,
        opacity: 0.7,
        kind: 0,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: false,
      });
    }

    // High-energy flying GPU shrapnel sparks
    _cStart.setRGB(1.0, 0.95, 0.45);
    _cEnd.setRGB(0.96, 0.24, 0.05);
    for (let i = 0; i < 56; i++) {
      this.gpuParticles.emit({
        x: pos.x,
        y: pos.y + 0.6,
        z: pos.z,
        vx: (Math.random() - 0.5) * 40,
        vy: 9 + Math.random() * 22,
        vz: (Math.random() - 0.5) * 40,
        lifetime: 0.65 + Math.random() * 0.75,
        gravity: -15.5,
        drag: 0.55,
        turbulence: 0.7,
        sizeStart: 0.72,
        sizeEnd: 0.14,
        opacity: 0.96,
        kind: 2,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: true,
      });
    }
  }

  public spawnBulletImpact(pos: THREE.Vector3, isWater: boolean): void {
    const count = isWater ? 10 : 8;
    for (let i = 0; i < count; i++) {
      const isSpark = !isWater && i < 3;
      if (isWater) {
        _cStart.setRGB(0.95, 0.98, 1.0);
        _cEnd.setRGB(0.54, 0.84, 0.98);
      } else if (isSpark) {
        _cStart.setRGB(1.0, 0.94, 0.55);
        _cEnd.setRGB(0.96, 0.34, 0.08);
      } else {
        _cStart.setRGB(0.84, 0.82, 0.79);
        _cEnd.setRGB(0.47, 0.45, 0.42);
      }

      this.gpuParticles.emit({
        x: pos.x,
        y: pos.y + 0.25,
        z: pos.z,
        vx: (Math.random() - 0.5) * 9.5,
        vy: 4.0 + Math.random() * (isWater ? 10.5 : 7.0),
        vz: (Math.random() - 0.5) * 9.5,
        lifetime: isSpark ? 0.36 : 0.6 + Math.random() * 0.4,
        gravity: isWater || isSpark ? -14.0 : 0.4,
        drag: isSpark ? 0.8 : 1.9,
        turbulence: 0.8,
        sizeStart: isSpark ? 0.55 : 1.1,
        sizeEnd: isSpark ? 0.12 : 3.6,
        opacity: isSpark ? 0.95 : 0.58,
        kind: isWater ? 3 : isSpark ? 2 : 0,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: isSpark,
      });
    }
  }

  public spawnBuildingCollapse(pos: THREE.Vector3, size: number, isFuel: boolean, isWater: boolean): void {
    const scaleFactor = THREE.MathUtils.clamp(size / 14, 0.75, 2.1);

    if (isWater) {
      for (let i = 0; i < 48; i++) {
        const isFire = i >= 34;
        if (isFire) {
          _cStart.setRGB(1.0, 0.62, 0.15);
          _cEnd.setRGB(0.65, 0.14, 0.05);
        } else {
          _cStart.setRGB(0.95, 0.98, 1.0);
          _cEnd.setRGB(0.54, 0.84, 0.98);
        }
        const angle = Math.random() * Math.PI * 2;
        const radial = (4 + Math.random() * 16) * scaleFactor;
        this.gpuParticles.emit({
          x: pos.x + (Math.random() - 0.5) * size * 0.6,
          y: pos.y + Math.random() * 1.5,
          z: pos.z + (Math.random() - 0.5) * size * 0.6,
          vx: Math.cos(angle) * radial,
          vy: (10 + Math.random() * 18) * scaleFactor,
          vz: Math.sin(angle) * radial,
          lifetime: isFire ? 0.65 + Math.random() * 0.45 : 1.2 + Math.random() * 0.9,
          gravity: isFire ? 2.0 : -14.5,
          drag: isFire ? 1.5 : 0.75,
          turbulence: 1.8,
          sizeStart: 1.8 * scaleFactor,
          sizeEnd: 6.2 * scaleFactor,
          opacity: isFire ? 0.85 : 0.68,
          kind: isFire ? 1 : 3,
          colorStart: _cStart,
          colorEnd: _cEnd,
          additive: isFire,
        });
      }
      for (let i = 0; i < 6; i++) {
        const d = this.allocateDebris();
        d.active = true;
        d.pos.set(pos.x + (Math.random() - 0.5) * 3, pos.y + 1, pos.z + (Math.random() - 0.5) * 3);
        d.vel.set((Math.random() - 0.5) * 18, 7 + Math.random() * 12, (Math.random() - 0.5) * 18);
        d.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        d.rotVel.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
        d.scale.set(0.8 + Math.random() * 1.1, 0.45, 0.7 + Math.random() * 0.9);
        d.age = 0;
        d.maxAge = 8;
      }
      return;
    }

    // Massive secondary GPU fireball (extra towering mushroom detonation for fuel tanks/silos)
    const fireCount = isFuel ? 78 : 42;
    for (let i = 0; i < fireCount; i++) {
      _cStart.setRGB(1.0, i % 2 === 0 ? 0.92 : 0.56, i % 2 === 0 ? 0.46 : 0.12);
      _cEnd.setRGB(0.7, 0.14, 0.04);
      const kick = (isFuel ? 28 : 18) * scaleFactor;
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * size * 0.8,
        y: pos.y + Math.random() * size * 0.48,
        z: pos.z + (Math.random() - 0.5) * size * 0.8,
        vx: (Math.random() - 0.5) * kick,
        vy: (isFuel ? 12 : 6) + Math.random() * (isFuel ? 24 : 14) * scaleFactor,
        vz: (Math.random() - 0.5) * kick,
        lifetime: (isFuel ? 1.05 : 0.7) + Math.random() * 0.85,
        gravity: 3.2,
        drag: 1.5,
        turbulence: 2.8,
        sizeStart: (isFuel ? 4.2 : 2.8) * scaleFactor,
        sizeEnd: (isFuel ? 17.5 : 11.2) * scaleFactor,
        opacity: 0.88,
        kind: 1,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: true,
      });
    }

    // Heavy masonry/structural collapse dust & towering smoke plume
    const smokeCount = isFuel ? 56 : 42;
    if (isFuel) {
      _cStart.setRGB(0.20, 0.20, 0.22);
      _cEnd.setRGB(0.10, 0.10, 0.12);
    } else {
      _cStart.setRGB(0.50, 0.48, 0.45);
      _cEnd.setRGB(0.18, 0.19, 0.21);
    }
    for (let i = 0; i < smokeCount; i++) {
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * size * 0.95,
        y: pos.y + 0.8 + Math.random() * size * 0.35,
        z: pos.z + (Math.random() - 0.5) * size * 0.95,
        vx: (Math.random() - 0.5) * 16 * scaleFactor,
        vy: 5.0 + Math.random() * 12 * scaleFactor,
        vz: (Math.random() - 0.5) * 16 * scaleFactor,
        lifetime: 2.8 + Math.random() * 2.6,
        gravity: 1.6,
        drag: 1.15,
        turbulence: 4.2,
        sizeStart: (3.4 + Math.random() * 2.0) * scaleFactor,
        sizeEnd: (13.5 + Math.random() * 6.0) * scaleFactor,
        opacity: 0.74,
        kind: 0,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: false,
      });
    }

    // Shower of glowing GPU sparks
    _cStart.setRGB(1.0, 0.94, 0.46);
    _cEnd.setRGB(0.95, 0.22, 0.05);
    const sparkCount = isFuel ? 68 : 34;
    for (let i = 0; i < sparkCount; i++) {
      const blast = (isFuel ? 42 : 28) * scaleFactor;
      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * size * 0.5,
        y: pos.y + 1.5,
        z: pos.z + (Math.random() - 0.5) * size * 0.5,
        vx: (Math.random() - 0.5) * blast,
        vy: 10 + Math.random() * 24 * scaleFactor,
        vz: (Math.random() - 0.5) * blast,
        lifetime: 0.9 + Math.random() * 0.9,
        gravity: -15.0,
        drag: 0.55,
        turbulence: 0.9,
        sizeStart: 0.8,
        sizeEnd: 0.14,
        opacity: 0.96,
        kind: 2,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: true,
      });
    }

    // Tumbling concrete, steel, and roof debris chunks
    const debrisCount = isFuel ? 14 : 10;
    for (let i = 0; i < debrisCount; i++) {
      const d = this.allocateDebris();
      d.active = true;
      d.pos.set(
        pos.x + (Math.random() - 0.5) * size * 0.7,
        pos.y + 1.2 + Math.random() * size * 0.4,
        pos.z + (Math.random() - 0.5) * size * 0.7,
      );
      const blastVel = (isFuel ? 32 : 22) * scaleFactor;
      d.vel.set(
        (Math.random() - 0.5) * blastVel,
        8 + Math.random() * (isFuel ? 24 : 16) * scaleFactor,
        (Math.random() - 0.5) * blastVel,
      );
      d.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      d.rotVel.set((Math.random() - 0.5) * 13, (Math.random() - 0.5) * 13, (Math.random() - 0.5) * 13);
      d.scale.set(
        (0.75 + Math.random() * 1.6) * scaleFactor,
        (0.55 + Math.random() * 1.1) * scaleFactor,
        (0.75 + Math.random() * 1.4) * scaleFactor,
      );
      d.age = 0;
      d.maxAge = 12;
    }
  }

  public spawnTreeSplinter(pos: THREE.Vector3): void {
    for (let i = 0; i < 8; i++) {
      const isFire = i < 2;
      if (isFire) {
        _cStart.setRGB(1.0, 0.58, 0.14);
        _cEnd.setRGB(0.45, 0.14, 0.05);
      } else {
        _cStart.setRGB(i % 2 === 0 ? 0.24 : 0.49, i % 2 === 0 ? 0.44 : 0.35, i % 2 === 0 ? 0.22 : 0.22);
        _cEnd.setRGB(0.25, 0.25, 0.27);
      }

      this.gpuParticles.emit({
        x: pos.x + (Math.random() - 0.5) * 2.4,
        y: pos.y + 1.5 + Math.random() * 3.5,
        z: pos.z + (Math.random() - 0.5) * 2.4,
        vx: (Math.random() - 0.5) * 14,
        vy: 4.5 + Math.random() * 10,
        vz: (Math.random() - 0.5) * 14,
        lifetime: isFire ? 0.5 : 1.2 + Math.random() * 0.8,
        gravity: isFire ? 2.0 : -4.0,
        drag: 1.4,
        turbulence: 2.0,
        sizeStart: isFire ? 1.8 : 2.1,
        sizeEnd: isFire ? 5.2 : 6.4,
        opacity: isFire ? 0.8 : 0.62,
        kind: isFire ? 1 : 0,
        colorStart: _cStart,
        colorEnd: _cEnd,
        additive: isFire,
      });
    }

    // Flying timber chunk
    const d = this.allocateDebris();
    d.active = true;
    d.pos.set(pos.x, pos.y + 3.0, pos.z);
    d.vel.set((Math.random() - 0.5) * 16, 7 + Math.random() * 11, (Math.random() - 0.5) * 16);
    d.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    d.rotVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
    d.scale.set(0.45, 0.45, 1.8 + Math.random() * 1.1);
    d.age = 0;
    d.maxAge = 7;
  }

  public emitRuinSmoke(ruins: ReadonlyArray<THREE.Vector3>, dt: number): void {
    if (ruins.length === 0) return;
    this.ruinSmokeAccum += dt;
    const interval = Math.max(0.032, 0.14 / Math.min(5, ruins.length));
    if (this.ruinSmokeAccum < interval) return;
    this.ruinSmokeAccum = 0;

    const ruinPos = ruins[this.ruinSmokeCursor % ruins.length];
    this.ruinSmokeCursor = (this.ruinSmokeCursor + 1) % ruins.length;

    const isEmber = Math.random() < 0.28;
    if (isEmber) {
      _cStart.setRGB(1.0, 0.58, 0.16);
      _cEnd.setRGB(0.82, 0.16, 0.04);
    } else {
      _cStart.setRGB(0.24, 0.25, 0.28);
      _cEnd.setRGB(0.10, 0.11, 0.13);
    }

    this.gpuParticles.emit({
      x: ruinPos.x + (Math.random() - 0.5) * 4.2,
      y: ruinPos.y + 0.6,
      z: ruinPos.z + (Math.random() - 0.5) * 4.2,
      vx: 2.0 + (Math.random() - 0.5) * 2.4,
      vy: 5.0 + Math.random() * 3.8,
      vz: (Math.random() - 0.5) * 2.4,
      lifetime: isEmber ? 1.1 : 3.4 + Math.random() * 1.8,
      gravity: 1.1,
      drag: 0.85,
      turbulence: 3.8,
      sizeStart: isEmber ? 1.6 : 2.8,
      sizeEnd: isEmber ? 3.8 : 12.2,
      opacity: isEmber ? 0.78 : 0.6,
      kind: isEmber ? 1 : 0,
      colorStart: _cStart,
      colorEnd: _cEnd,
      additive: isEmber,
    });
  }

  public update(
    dt: number,
    cameraPos: THREE.Vector3,
    viewportHeightPx: number,
    cameraFovDeg: number,
    fogDensity: number,
    fogColor: THREE.Color,
  ): void {
    this.gpuParticles.update(dt, cameraPos, viewportHeightPx, cameraFovDeg, fogDensity, fogColor);

    let debrisDirty = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      debrisDirty = true;

      d.age += dt;
      if (d.age >= d.maxAge) {
        d.active = false;
        this.debrisMesh.setMatrixAt(i, _zeroMatrix);
        continue;
      }

      d.vel.y -= 9.81 * dt;
      d.pos.addScaledVector(d.vel, dt);
      d.rot.x += d.rotVel.x * dt;
      d.rot.y += d.rotVel.y * dt;
      d.rot.z += d.rotVel.z * dt;

      const groundY = surfaceHeightAt(d.pos.x, d.pos.z) + 0.16;
      if (d.pos.y < groundY) {
        d.pos.y = groundY;
        if (Math.abs(d.vel.y) > 1.2) {
          d.vel.y = -d.vel.y * 0.36;
        } else {
          d.vel.y = 0;
        }
        d.vel.x *= Math.exp(-5.5 * dt);
        d.vel.z *= Math.exp(-5.5 * dt);
        d.rotVel.multiplyScalar(Math.exp(-5.0 * dt));
      }

      _dummy.position.copy(d.pos);
      _dummy.rotation.copy(d.rot);
      _dummy.scale.copy(d.scale);
      _dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, _dummy.matrix);
    }

    if (debrisDirty) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public reset(): void {
    this.smokeEmitAccum = 0;
    this.ruinSmokeAccum = 0;
    this.ruinSmokeCursor = 0;
    this.contrailAccum = 0;
    this.exhaustAccum = 0;
    this.gpuParticles.reset();

    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris[i].active = false;
      this.debrisMesh.setMatrixAt(i, _zeroMatrix);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.gpuParticles.dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
  }
}
