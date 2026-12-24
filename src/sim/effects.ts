import * as THREE from 'three';
import { surfaceHeightAt } from './terrain';

type ParticleKind = 'fire' | 'smoke' | 'dust' | 'water' | 'spark';

interface PuffParticle {
  active: boolean;
  kind: ParticleKind;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  colorStart: THREE.Color;
  colorEnd: THREE.Color;
}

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

const MAX_PUFFS = 360;
const MAX_DEBRIS = 64;

const _dummy = new THREE.Object3D();
const _tmpColor = new THREE.Color();
const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

export class FlightEffectsManager {
  public readonly group: THREE.Group;

  private puffMesh: THREE.InstancedMesh;
  private puffs: PuffParticle[] = [];
  private puffCursor = 0;

  private debrisMesh: THREE.InstancedMesh;
  private debris: DebrisPiece[] = [];
  private debrisCursor = 0;

  private smokeEmitAccum = 0;
  private ruinSmokeAccum = 0;
  private ruinSmokeCursor = 0;

  constructor() {
    this.group = new THREE.Group();

    // Pooled volumetric puffs (fire, smoke, water spray, tire dust, sparks)
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    const puffMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.05,
      flatShading: true,
    });
    this.puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, MAX_PUFFS);
    this.puffMesh.frustumCulled = false;

    for (let i = 0; i < MAX_PUFFS; i++) {
      this.puffs.push({
        active: false,
        kind: 'smoke',
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        startScale: 1,
        endScale: 2,
        colorStart: new THREE.Color(0xffffff),
        colorEnd: new THREE.Color(0x333333),
      });
      this.puffMesh.setMatrixAt(i, _zeroMatrix);
      this.puffMesh.setColorAt(i, _tmpColor.setHex(0xffffff));
    }
    this.puffMesh.instanceMatrix.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
    this.group.add(this.puffMesh);

    // Pooled rigid tumbling aircraft debris shards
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

  private allocatePuff(): PuffParticle {
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % MAX_PUFFS;
    return p;
  }

  private allocateDebris(): DebrisPiece {
    const d = this.debris[this.debrisCursor];
    this.debrisCursor = (this.debrisCursor + 1) % MAX_DEBRIS;
    return d;
  }

  public spawnTouchdownDust(pos: THREE.Vector3, impactSpeedMs: number, isHard: boolean): void {
    const count = isHard ? 14 : 6;
    for (let i = 0; i < count; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = isHard && i < 4 ? 'spark' : 'dust';
      p.pos.set(
        pos.x + (Math.random() - 0.5) * 2.6,
        pos.y - 1.0 + Math.random() * 0.4,
        pos.z + (Math.random() - 0.5) * 2.2,
      );
      const spread = isHard ? 8.5 : 3.6;
      p.vel.set(
        (Math.random() - 0.5) * spread,
        1.2 + Math.random() * (isHard ? 5.5 : 2.2),
        (Math.random() - 0.5) * spread,
      );
      p.age = 0;
      p.maxAge = p.kind === 'spark' ? 0.45 + Math.random() * 0.35 : 0.75 + Math.random() * 0.7;
      p.startScale = p.kind === 'spark' ? 0.25 : 0.5 + impactSpeedMs * 0.05;
      p.endScale = p.kind === 'spark' ? 0.05 : 2.1 + impactSpeedMs * 0.14;
      if (p.kind === 'spark') {
        p.colorStart.setHex(0xfef08a);
        p.colorEnd.setHex(0xf97316);
      } else {
        p.colorStart.setHex(0xe2e8f0);
        p.colorEnd.setHex(0x94a3b8);
      }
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
      // Dramatic white-blue water splash plume
      for (let i = 0; i < 42; i++) {
        const p = this.allocatePuff();
        p.active = true;
        p.kind = 'water';
        p.pos.set(
          pos.x + (Math.random() - 0.5) * 4.5,
          pos.y + Math.random() * 1.2,
          pos.z + (Math.random() - 0.5) * 4.5,
        );
        const angle = Math.random() * Math.PI * 2;
        const radial = (4 + Math.random() * 15) * intensity;
        p.vel.set(
          Math.cos(angle) * radial + velocity.x * 0.22,
          (8 + Math.random() * 18) * intensity,
          Math.sin(angle) * radial + velocity.z * 0.22,
        );
        p.age = 0;
        p.maxAge = 1.1 + Math.random() * 1.1;
        p.startScale = 0.8 + Math.random() * 1.0;
        p.endScale = 2.8 + Math.random() * 2.2;
        p.colorStart.setHex(0xf0f9ff);
        p.colorEnd.setHex(0x7dd3fc);
      }
      return;
    }

    // Fiery explosion core puffs
    for (let i = 0; i < 24; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = 'fire';
      p.pos.set(
        pos.x + (Math.random() - 0.5) * 3.2,
        pos.y + Math.random() * 1.6,
        pos.z + (Math.random() - 0.5) * 3.2,
      );
      const speedKick = (5 + Math.random() * 14) * intensity;
      p.vel.set(
        (Math.random() - 0.5) * speedKick + normal.x * 6 + velocity.x * 0.2,
        3 + Math.random() * 11 * intensity + normal.y * 5,
        (Math.random() - 0.5) * speedKick + normal.z * 6 + velocity.z * 0.2,
      );
      p.age = 0;
      p.maxAge = 0.65 + Math.random() * 0.75;
      p.startScale = 1.1 + Math.random() * 1.2;
      p.endScale = 4.6 + Math.random() * 2.8;
      p.colorStart.setHex(i % 2 === 0 ? 0xfef08a : 0xf97316);
      p.colorEnd.setHex(0x27272a);
    }

    // Dark billowing impact smoke
    for (let i = 0; i < 22; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = 'smoke';
      p.pos.set(
        pos.x + (Math.random() - 0.5) * 4.5,
        pos.y + 0.8 + Math.random() * 2.0,
        pos.z + (Math.random() - 0.5) * 4.5,
      );
      p.vel.set(
        (Math.random() - 0.5) * 10 + velocity.x * 0.16,
        3.5 + Math.random() * 8.5,
        (Math.random() - 0.5) * 10 + velocity.z * 0.16,
      );
      p.age = 0;
      p.maxAge = 2.4 + Math.random() * 2.4;
      p.startScale = 1.4 + Math.random() * 1.1;
      p.endScale = 6.2 + Math.random() * 3.5;
      p.colorStart.setHex(0x3f3f46);
      p.colorEnd.setHex(0x18181b);
    }

    // Glowing flying sparks
    for (let i = 0; i < 18; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = 'spark';
      p.pos.copy(pos);
      p.vel.set(
        (Math.random() - 0.5) * 26 * intensity + velocity.x * 0.35,
        6 + Math.random() * 16 * intensity,
        (Math.random() - 0.5) * 26 * intensity + velocity.z * 0.35,
      );
      p.age = 0;
      p.maxAge = 0.7 + Math.random() * 0.75;
      p.startScale = 0.28;
      p.endScale = 0.06;
      p.colorStart.setHex(0xfde047);
      p.colorEnd.setHex(0xef4444);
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
      d.rotVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
      );
      d.scale.set(
        0.5 + Math.random() * 1.4,
        0.4 + Math.random() * 0.9,
        0.5 + Math.random() * 1.3,
      );
      d.age = 0;
      d.maxAge = 14;
    }
  }

  public emitWreckSmoke(pos: THREE.Vector3, dt: number, isWater: boolean): void {
    this.smokeEmitAccum += dt;
    const rate = isWater ? 0.25 : 0.095;
    if (this.smokeEmitAccum < rate) return;
    this.smokeEmitAccum = 0;

    const p = this.allocatePuff();
    p.active = true;
    p.kind = isWater ? 'water' : 'smoke';
    p.pos.set(
      pos.x + (Math.random() - 0.5) * 1.4,
      pos.y + (isWater ? 0.2 : 0.7),
      pos.z + (Math.random() - 0.5) * 1.4,
    );
    if (isWater) {
      p.vel.set((Math.random() - 0.5) * 1.8, 0.8 + Math.random() * 0.9, (Math.random() - 0.5) * 1.8);
      p.maxAge = 1.6;
      p.startScale = 0.7;
      p.endScale = 2.6;
      p.colorStart.setHex(0xe0f2fe);
      p.colorEnd.setHex(0x38bdf8);
    } else {
      const isEmber = Math.random() < 0.22;
      p.vel.set(1.2 + (Math.random() - 0.5) * 1.6, 3.8 + Math.random() * 2.4, (Math.random() - 0.5) * 1.6);
      p.maxAge = isEmber ? 1.1 : 3.2 + Math.random() * 1.6;
      p.startScale = isEmber ? 0.65 : 1.0;
      p.endScale = isEmber ? 1.8 : 5.4;
      p.colorStart.setHex(isEmber ? 0xf97316 : 0x33373f);
      p.colorEnd.setHex(0x181b20);
    }
    p.age = 0;
  }

  public spawnRocketTrailPuff(pos: THREE.Vector3, rocketVel: THREE.Vector3): void {
    const p = this.allocatePuff();
    p.active = true;
    p.kind = 'smoke';
    p.pos.set(
      pos.x + (Math.random() - 0.5) * 0.25,
      pos.y + (Math.random() - 0.5) * 0.25,
      pos.z + (Math.random() - 0.5) * 0.25,
    );
    p.vel.set(
      -rocketVel.x * 0.04 + (Math.random() - 0.5) * 1.4,
      -rocketVel.y * 0.04 + 0.6 + Math.random() * 1.1,
      -rocketVel.z * 0.04 + (Math.random() - 0.5) * 1.4,
    );
    p.age = 0;
    p.maxAge = 1.05 + Math.random() * 0.55;
    p.startScale = 0.45;
    p.endScale = 2.6;
    p.colorStart.setHex(0xfef3c7);
    p.colorEnd.setHex(0xcbd5e1);
  }

  public spawnRocketExplosion(pos: THREE.Vector3, isWater: boolean): void {
    if (isWater) {
      for (let i = 0; i < 28; i++) {
        const p = this.allocatePuff();
        p.active = true;
        p.kind = 'water';
        p.pos.set(
          pos.x + (Math.random() - 0.5) * 3.0,
          pos.y + 0.5,
          pos.z + (Math.random() - 0.5) * 3.0,
        );
        const angle = Math.random() * Math.PI * 2;
        const radial = 3 + Math.random() * 13;
        p.vel.set(Math.cos(angle) * radial, 12 + Math.random() * 20, Math.sin(angle) * radial);
        p.age = 0;
        p.maxAge = 1.0 + Math.random() * 0.9;
        p.startScale = 0.8 + Math.random() * 0.8;
        p.endScale = 3.2 + Math.random() * 2.0;
        p.colorStart.setHex(0xf0f9ff);
        p.colorEnd.setHex(0x7dd3fc);
      }
      return;
    }

    // Fiery rocket blast fireball
    for (let i = 0; i < 18; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = 'fire';
      p.pos.set(
        pos.x + (Math.random() - 0.5) * 2.8,
        pos.y + 0.6 + Math.random() * 1.5,
        pos.z + (Math.random() - 0.5) * 2.8,
      );
      p.vel.set(
        (Math.random() - 0.5) * 16,
        5 + Math.random() * 14,
        (Math.random() - 0.5) * 16,
      );
      p.age = 0;
      p.maxAge = 0.55 + Math.random() * 0.65;
      p.startScale = 1.4 + Math.random() * 1.3;
      p.endScale = 5.4 + Math.random() * 2.8;
      p.colorStart.setHex(i % 2 === 0 ? 0xfef08a : 0xf97316);
      p.colorEnd.setHex(0x27272a);
    }

    // Rising black blast plume
    for (let i = 0; i < 14; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = 'smoke';
      p.pos.set(
        pos.x + (Math.random() - 0.5) * 3.5,
        pos.y + 1.2 + Math.random() * 1.8,
        pos.z + (Math.random() - 0.5) * 3.5,
      );
      p.vel.set(
        (Math.random() - 0.5) * 9,
        6 + Math.random() * 9,
        (Math.random() - 0.5) * 9,
      );
      p.age = 0;
      p.maxAge = 2.0 + Math.random() * 1.8;
      p.startScale = 1.6 + Math.random() * 1.0;
      p.endScale = 6.8 + Math.random() * 3.2;
      p.colorStart.setHex(0x3f3f46);
      p.colorEnd.setHex(0x18181b);
    }

    // Bright shrapnel sparks
    for (let i = 0; i < 12; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = 'spark';
      p.pos.copy(pos);
      p.vel.set(
        (Math.random() - 0.5) * 34,
        8 + Math.random() * 18,
        (Math.random() - 0.5) * 34,
      );
      p.age = 0;
      p.maxAge = 0.6 + Math.random() * 0.6;
      p.startScale = 0.34;
      p.endScale = 0.06;
      p.colorStart.setHex(0xfde047);
      p.colorEnd.setHex(0xef4444);
    }
  }

  public spawnBulletImpact(pos: THREE.Vector3, isWater: boolean): void {
    const count = isWater ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = isWater ? 'water' : i === 0 ? 'spark' : 'dust';
      p.pos.set(pos.x, pos.y + 0.25, pos.z);
      p.vel.set(
        (Math.random() - 0.5) * 7.5,
        3.5 + Math.random() * (isWater ? 8.5 : 6.0),
        (Math.random() - 0.5) * 7.5,
      );
      p.age = 0;
      p.maxAge = p.kind === 'spark' ? 0.32 : 0.55 + Math.random() * 0.35;
      p.startScale = p.kind === 'spark' ? 0.35 : 0.65;
      p.endScale = p.kind === 'spark' ? 0.08 : 2.1;
      if (isWater) {
        p.colorStart.setHex(0xf0f9ff);
        p.colorEnd.setHex(0x7dd3fc);
      } else if (p.kind === 'spark') {
        p.colorStart.setHex(0xfef08a);
        p.colorEnd.setHex(0xf97316);
      } else {
        p.colorStart.setHex(0xd6d3d1);
        p.colorEnd.setHex(0x78716c);
      }
    }
  }

  public spawnBuildingCollapse(pos: THREE.Vector3, size: number, isFuel: boolean, isWater: boolean): void {
    const scaleFactor = THREE.MathUtils.clamp(size / 14, 0.75, 2.1);

    if (isWater) {
      // Boat or lakeside pier shattered into water spray + floating timber splinters
      for (let i = 0; i < 20; i++) {
        const p = this.allocatePuff();
        p.active = true;
        p.kind = i < 14 ? 'water' : 'fire';
        p.pos.set(
          pos.x + (Math.random() - 0.5) * size * 0.6,
          pos.y + Math.random() * 1.5,
          pos.z + (Math.random() - 0.5) * size * 0.6,
        );
        const angle = Math.random() * Math.PI * 2;
        const radial = (4 + Math.random() * 14) * scaleFactor;
        p.vel.set(Math.cos(angle) * radial, (9 + Math.random() * 16) * scaleFactor, Math.sin(angle) * radial);
        p.age = 0;
        p.maxAge = p.kind === 'water' ? 1.1 + Math.random() * 0.8 : 0.6 + Math.random() * 0.4;
        p.startScale = 0.9 * scaleFactor;
        p.endScale = 3.2 * scaleFactor;
        p.colorStart.setHex(p.kind === 'water' ? 0xf0f9ff : 0xf97316);
        p.colorEnd.setHex(p.kind === 'water' ? 0x7dd3fc : 0x27272a);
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

    // Fiery secondary blast (extra huge mushroom fireball for fuel silos/tanks)
    const fireCount = isFuel ? 26 : 14;
    for (let i = 0; i < fireCount; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = 'fire';
      p.pos.set(
        pos.x + (Math.random() - 0.5) * size * 0.75,
        pos.y + Math.random() * size * 0.45,
        pos.z + (Math.random() - 0.5) * size * 0.75,
      );
      const kick = (isFuel ? 24 : 15) * scaleFactor;
      p.vel.set(
        (Math.random() - 0.5) * kick,
        (isFuel ? 10 : 5) + Math.random() * (isFuel ? 20 : 12) * scaleFactor,
        (Math.random() - 0.5) * kick,
      );
      p.age = 0;
      p.maxAge = (isFuel ? 0.95 : 0.65) + Math.random() * 0.75;
      p.startScale = (isFuel ? 2.2 : 1.5) * scaleFactor;
      p.endScale = (isFuel ? 9.5 : 5.8) * scaleFactor;
      p.colorStart.setHex(i % 2 === 0 ? 0xfef08a : 0xf97316);
      p.colorEnd.setHex(0x1f2329);
    }

    // Heavy masonry/structural collapse dust & dark smoke column
    const smokeCount = isFuel ? 18 : 14;
    for (let i = 0; i < smokeCount; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = 'smoke';
      p.pos.set(
        pos.x + (Math.random() - 0.5) * size * 0.9,
        pos.y + 0.8 + Math.random() * size * 0.35,
        pos.z + (Math.random() - 0.5) * size * 0.9,
      );
      p.vel.set(
        (Math.random() - 0.5) * 14 * scaleFactor,
        4.5 + Math.random() * 10 * scaleFactor,
        (Math.random() - 0.5) * 14 * scaleFactor,
      );
      p.age = 0;
      p.maxAge = 2.6 + Math.random() * 2.2;
      p.startScale = (1.8 + Math.random() * 1.2) * scaleFactor;
      p.endScale = (6.8 + Math.random() * 3.5) * scaleFactor;
      p.colorStart.setHex(isFuel ? 0x27272a : 0x78716c);
      p.colorEnd.setHex(0x18181b);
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
    // Foliage & splintered timber puff
    for (let i = 0; i < 4; i++) {
      const p = this.allocatePuff();
      p.active = true;
      p.kind = i === 0 ? 'fire' : 'dust';
      p.pos.set(pos.x + (Math.random() - 0.5) * 2.2, pos.y + 1.5 + Math.random() * 3.5, pos.z + (Math.random() - 0.5) * 2.2);
      p.vel.set((Math.random() - 0.5) * 12, 4 + Math.random() * 9, (Math.random() - 0.5) * 12);
      p.age = 0;
      p.maxAge = i === 0 ? 0.45 : 1.1 + Math.random() * 0.7;
      p.startScale = i === 0 ? 0.9 : 1.1;
      p.endScale = i === 0 ? 2.6 : 3.6;
      if (i === 0) {
        p.colorStart.setHex(0xf97316);
        p.colorEnd.setHex(0x44403c);
      } else {
        p.colorStart.setHex(i % 2 === 0 ? 0x3b6b37 : 0x7c5838);
        p.colorEnd.setHex(0x3f3f46);
      }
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
    // Scale cadence gently so multiple burning ruins look active without exhausting puff pool
    const interval = Math.max(0.06, 0.22 / Math.min(4, ruins.length));
    if (this.ruinSmokeAccum < interval) return;
    this.ruinSmokeAccum = 0;

    const ruinPos = ruins[this.ruinSmokeCursor % ruins.length];
    this.ruinSmokeCursor = (this.ruinSmokeCursor + 1) % ruins.length;

    const p = this.allocatePuff();
    const isEmber = Math.random() < 0.2;
    p.active = true;
    p.kind = 'smoke';
    p.pos.set(
      ruinPos.x + (Math.random() - 0.5) * 3.8,
      ruinPos.y + 0.6,
      ruinPos.z + (Math.random() - 0.5) * 3.8,
    );
    p.vel.set(1.6 + (Math.random() - 0.5) * 2.0, 4.4 + Math.random() * 3.2, (Math.random() - 0.5) * 2.0);
    p.age = 0;
    p.maxAge = isEmber ? 1.05 : 3.0 + Math.random() * 1.6;
    p.startScale = isEmber ? 0.9 : 1.45;
    p.endScale = isEmber ? 2.4 : 6.2;
    p.colorStart.setHex(isEmber ? 0xf97316 : 0x33373f);
    p.colorEnd.setHex(0x181b20);
  }

  public update(dt: number): void {
    let puffDirty = false;
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = this.puffs[i];
      if (!p.active) continue;
      puffDirty = true;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.puffMesh.setMatrixAt(i, _zeroMatrix);
        continue;
      }

      const t = p.age / p.maxAge;
      if (p.kind === 'water' || p.kind === 'spark') {
        p.vel.y -= 14.5 * dt;
      } else if (p.kind === 'smoke' || p.kind === 'fire') {
        p.vel.y += 1.4 * dt;
        p.vel.multiplyScalar(Math.exp(-1.1 * dt));
      } else {
        p.vel.multiplyScalar(Math.exp(-2.2 * dt));
      }

      p.pos.addScaledVector(p.vel, dt);
      const scale = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.pow(t, 0.75)) * (1 - t * 0.22);

      _dummy.position.copy(p.pos);
      _dummy.rotation.set(t * 2, t * 1.5, 0);
      _dummy.scale.setScalar(Math.max(0.01, scale));
      _dummy.updateMatrix();
      this.puffMesh.setMatrixAt(i, _dummy.matrix);

      _tmpColor.copy(p.colorStart).lerp(p.colorEnd, Math.min(1, t * 1.25));
      this.puffMesh.setColorAt(i, _tmpColor);
    }

    if (puffDirty) {
      this.puffMesh.instanceMatrix.needsUpdate = true;
      if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
    }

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
    for (let i = 0; i < MAX_PUFFS; i++) {
      this.puffs[i].active = false;
      this.puffMesh.setMatrixAt(i, _zeroMatrix);
    }
    this.puffMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris[i].active = false;
      this.debrisMesh.setMatrixAt(i, _zeroMatrix);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.puffMesh.geometry.dispose();
    (this.puffMesh.material as THREE.Material).dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
  }
}
