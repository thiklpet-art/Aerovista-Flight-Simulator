import * as THREE from 'three';
import type { FlightEffectsManager } from './effects';
import { isOverLake, surfaceHeightAt } from './terrain';
import type { DestroyedBuildingEvent, WorldHandles } from './world';

const MAX_ACTIVE_ROCKETS = 8;
const MAX_ACTIVE_TRACERS = 90;

const ROCKET_GRAVITY = 9.81;
const ROCKET_BURN_TIME = 2.6;
const ROCKET_ACCEL = 195; // m/s^2 solid rocket motor boost
const ROCKET_MAX_SPEED = 410; // m/s (~800 kt!)
const ROCKET_MAX_AGE = 9.0;

const TRACER_MUZZLE_SPEED = 620; // m/s
const TRACER_GRAVITY = 9.81;
const TRACER_MAX_AGE = 2.4;

interface ActiveRocket {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  dir: THREE.Vector3;
  age: number;
  trailAccum: number;
  mesh: THREE.Group;
  flame: THREE.Mesh;
}

interface ActiveTracer {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
}

export interface WeaponsStepEvents {
  rocketImpacts: Array<{ pos: THREE.Vector3; isWater: boolean; intensity: number }>;
  bulletImpacts: number;
  destroyedBuildings: DestroyedBuildingEvent[];
  destroyedTrees: number;
  destroyedBushes: number;
  destroyedRocks: number;
}

// Pre-allocated scratch helpers (zero GC in loop)
const _dummy = new THREE.Object3D();
const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
const _upVec = new THREE.Vector3(0, 1, 0);
const _fwdVec = new THREE.Vector3(0, 0, -1);
const _lookQuat = new THREE.Quaternion();
const _velDir = new THREE.Vector3();
const _worldOffset = new THREE.Vector3();
const _launchDir = new THREE.Vector3();

export class FlightWeaponsManager {
  public readonly group: THREE.Group;

  private rockets: ActiveRocket[] = [];
  private rocketCursor = 0;

  private tracerMesh: THREE.InstancedMesh;
  private tracers: ActiveTracer[] = [];
  private tracerCursor = 0;

  private sharedGeos: THREE.BufferGeometry[] = [];
  private sharedMats: THREE.Material[] = [];

  constructor() {
    this.group = new THREE.Group();

    // Shared geometries & materials for launched 3D rockets/missiles
    const bodyGeo = new THREE.CylinderGeometry(0.085, 0.085, 2.2, 10);
    bodyGeo.rotateX(Math.PI / 2);
    const noseGeo = new THREE.ConeGeometry(0.085, 0.38, 10);
    noseGeo.rotateX(-Math.PI / 2);
    const finGeo = new THREE.BoxGeometry(0.36, 0.025, 0.3);
    const flameGeo = new THREE.ConeGeometry(0.18, 1.55, 8, 1, true);
    flameGeo.rotateX(Math.PI / 2);
    flameGeo.translate(0, 0, 0.78);

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3, metalness: 0.25 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.3 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.25 });
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffa030,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.sharedGeos.push(bodyGeo, noseGeo, finGeo, flameGeo);
    this.sharedMats.push(bodyMat, noseMat, stripeMat, flameMat);

    for (let i = 0; i < MAX_ACTIVE_ROCKETS; i++) {
      const mGroup = new THREE.Group();
      mGroup.visible = false;

      const body = new THREE.Mesh(bodyGeo, bodyMat);
      mGroup.add(body);

      const nose = new THREE.Mesh(noseGeo, noseMat);
      nose.position.z = -1.28;
      mGroup.add(nose);

      const stripe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.18, 10).rotateX(Math.PI / 2),
        stripeMat,
      );
      stripe.position.z = -0.68;
      mGroup.add(stripe);

      const finH = new THREE.Mesh(finGeo, noseMat);
      finH.position.z = 0.85;
      mGroup.add(finH);

      const finV = new THREE.Mesh(finGeo, noseMat);
      finV.rotation.z = Math.PI / 2;
      finV.position.z = 0.85;
      mGroup.add(finV);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.z = 1.08;
      mGroup.add(flame);

      this.group.add(mGroup);

      this.rockets.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        dir: new THREE.Vector3(0, 0, -1),
        age: 0,
        trailAccum: 0,
        mesh: mGroup,
        flame,
      });
    }

    // Pooled InstancedMesh for high-velocity 20mm M61 Vulcan glowing tracer bolts
    const tracerGeo = new THREE.BoxGeometry(0.085, 0.085, 3.8);
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.95,
    });
    this.sharedGeos.push(tracerGeo);
    this.sharedMats.push(tracerMat);

    this.tracerMesh = new THREE.InstancedMesh(tracerGeo, tracerMat, MAX_ACTIVE_TRACERS);
    this.tracerMesh.frustumCulled = false;

    for (let i = 0; i < MAX_ACTIVE_TRACERS; i++) {
      this.tracers.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
      });
      this.tracerMesh.setMatrixAt(i, _zeroMatrix);
    }
    this.tracerMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.tracerMesh);
  }

  public launchRocket(
    aircraftPos: THREE.Vector3,
    aircraftQuat: THREE.Quaternion,
    aircraftVel: THREE.Vector3,
    localHardpoint: [number, number, number],
  ): void {
    const r = this.rockets[this.rocketCursor];
    this.rocketCursor = (this.rocketCursor + 1) % MAX_ACTIVE_ROCKETS;

    _worldOffset.set(localHardpoint[0], localHardpoint[1], localHardpoint[2] - 0.6).applyQuaternion(aircraftQuat);
    _launchDir.set(0, 0, -1).applyQuaternion(aircraftQuat).normalize();

    r.active = true;
    r.age = 0;
    r.trailAccum = 0;
    r.pos.copy(aircraftPos).add(_worldOffset);
    r.dir.copy(_launchDir);
    // Inherit aircraft velocity plus initial rail kick
    r.vel.copy(aircraftVel).addScaledVector(_launchDir, 42);
    r.mesh.position.copy(r.pos);
    r.mesh.quaternion.copy(aircraftQuat);
    r.mesh.visible = true;
    r.flame.visible = true;
  }

  public fireCannonRound(
    aircraftPos: THREE.Vector3,
    aircraftQuat: THREE.Quaternion,
    aircraftVel: THREE.Vector3,
    localMuzzle: [number, number, number],
  ): void {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % MAX_ACTIVE_TRACERS;

    _worldOffset.set(localMuzzle[0], localMuzzle[1], localMuzzle[2] - 0.8).applyQuaternion(aircraftQuat);
    // Subtle realistic rotary cannon dispersion (~0.35 deg cone)
    const spreadX = (Math.random() - 0.5) * 0.011;
    const spreadY = (Math.random() - 0.5) * 0.011;
    _launchDir.set(spreadX, spreadY, -1).applyQuaternion(aircraftQuat).normalize();

    t.active = true;
    t.age = 0;
    t.pos.copy(aircraftPos).add(_worldOffset);
    t.vel.copy(aircraftVel).addScaledVector(_launchDir, TRACER_MUZZLE_SPEED);
  }

  public update(dt: number, effects: FlightEffectsManager, world: WorldHandles): WeaponsStepEvents {
    const events: WeaponsStepEvents = {
      rocketImpacts: [],
      bulletImpacts: 0,
      destroyedBuildings: [],
      destroyedTrees: 0,
      destroyedBushes: 0,
      destroyedRocks: 0,
    };

    // 1. Update Active Rockets
    for (let i = 0; i < MAX_ACTIVE_ROCKETS; i++) {
      const r = this.rockets[i];
      if (!r.active) continue;

      r.age += dt;
      if (r.age >= ROCKET_MAX_AGE) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }

      const burning = r.age < ROCKET_BURN_TIME;
      if (burning) {
        r.vel.addScaledVector(r.dir, ROCKET_ACCEL * dt);
        const speed = r.vel.length();
        if (speed > ROCKET_MAX_SPEED) {
          r.vel.multiplyScalar(ROCKET_MAX_SPEED / speed);
        }
        r.flame.visible = true;
        const flicker = 0.85 + Math.random() * 0.35;
        r.flame.scale.set(flicker, flicker, 0.85 + Math.random() * 0.5);

        // Emit crisp rocket smoke trail
        r.trailAccum += dt;
        if (r.trailAccum >= 0.025) {
          r.trailAccum = 0;
          effects.spawnRocketTrailPuff(r.pos, r.vel);
        }
      } else {
        r.flame.visible = false;
        r.vel.y -= ROCKET_GRAVITY * dt;
      }

      r.pos.addScaledVector(r.vel, dt);

      // Align missile mesh along its velocity vector (-Z forward)
      if (r.vel.lengthSq() > 1) {
        _velDir.copy(r.vel).normalize();
        _lookQuat.setFromUnitVectors(_fwdVec, _velDir);
        r.mesh.quaternion.copy(_lookQuat);
      }
      r.mesh.position.copy(r.pos);

      // Direct destructible building collision OR terrain/water impact
      const hitBuildingObj = world.checkProjectileHitBuilding(r.pos, 2.2);
      const groundY = surfaceHeightAt(r.pos.x, r.pos.z);
      if (hitBuildingObj || r.pos.y <= groundY + 0.35) {
        const isWater = !hitBuildingObj && isOverLake(r.pos.x, r.pos.z);
        const impactPos = r.pos.clone();
        if (!hitBuildingObj) impactPos.y = groundY + 0.25;

        // Wide high-explosive warhead blast destroying buildings, trees, bushes & boulders
        const blast = world.applyBlastDamage(impactPos, 64, 180, true);
        effects.spawnRocketExplosion(impactPos, isWater && !blast.hitBuilding);

        let fuelBlast = false;
        for (let bIdx = 0; bIdx < blast.destroyedBuildings.length; bIdx++) {
          const b = blast.destroyedBuildings[bIdx];
          if (b.isFuel) fuelBlast = true;
          effects.spawnBuildingCollapse(b.pos, b.size, b.isFuel, b.isWater);
          events.destroyedBuildings.push(b);
        }

        // Spawn flying timber/foliage splinters for devastated trees (capped per blast for smooth FPS)
        const treeSpawns = Math.min(8, blast.destroyedTreePositions.length);
        const step = treeSpawns > 0 ? Math.max(1, Math.floor(blast.destroyedTreePositions.length / treeSpawns)) : 1;
        for (let k = 0; k < blast.destroyedTreePositions.length && k < treeSpawns * step; k += step) {
          effects.spawnTreeSplinter(blast.destroyedTreePositions[k]);
        }

        events.destroyedTrees += blast.destroyedTrees;
        events.destroyedBushes += blast.destroyedBushes;
        events.destroyedRocks += blast.destroyedRocks;

        const intensity = fuelBlast ? 1.45 : blast.destroyedBuildings.length > 0 ? 1.2 : 0.95;
        events.rocketImpacts.push({
          pos: impactPos,
          isWater: isWater && blast.destroyedBuildings.length === 0,
          intensity,
        });
        r.active = false;
        r.mesh.visible = false;
      }
    }

    // 2. Update Active 20mm Cannon Tracer Rounds
    let tracerDirty = false;
    for (let i = 0; i < MAX_ACTIVE_TRACERS; i++) {
      const t = this.tracers[i];
      if (!t.active) continue;
      tracerDirty = true;

      t.age += dt;
      if (t.age >= TRACER_MAX_AGE) {
        t.active = false;
        this.tracerMesh.setMatrixAt(i, _zeroMatrix);
        continue;
      }

      t.vel.y -= TRACER_GRAVITY * dt;
      t.pos.addScaledVector(t.vel, dt);

      const hitBuildingObj = world.checkProjectileHitBuilding(t.pos, 1.35);
      const groundY = surfaceHeightAt(t.pos.x, t.pos.z);
      if (hitBuildingObj || t.pos.y <= groundY + 0.25) {
        const isWater = !hitBuildingObj && isOverLake(t.pos.x, t.pos.z);
        if (!hitBuildingObj) t.pos.y = groundY + 0.2;

        const blast = world.applyBlastDamage(t.pos, 9.0, 28, false);
        effects.spawnBulletImpact(t.pos, isWater && !blast.hitBuilding);

        for (let bIdx = 0; bIdx < blast.destroyedBuildings.length; bIdx++) {
          const b = blast.destroyedBuildings[bIdx];
          effects.spawnBuildingCollapse(b.pos, b.size, b.isFuel, b.isWater);
          events.destroyedBuildings.push(b);
          events.rocketImpacts.push({
            pos: b.pos.clone(),
            isWater: b.isWater,
            intensity: b.isFuel ? 1.35 : 0.9,
          });
        }

        const treeSpawns = Math.min(3, blast.destroyedTreePositions.length);
        for (let k = 0; k < treeSpawns; k++) {
          effects.spawnTreeSplinter(blast.destroyedTreePositions[k]);
        }

        events.destroyedTrees += blast.destroyedTrees;
        events.destroyedBushes += blast.destroyedBushes;
        events.destroyedRocks += blast.destroyedRocks;
        events.bulletImpacts++;
        t.active = false;
        this.tracerMesh.setMatrixAt(i, _zeroMatrix);
        continue;
      }

      // Orient elongated tracer bolt along flight direction
      _velDir.copy(t.vel).normalize();
      _lookQuat.setFromUnitVectors(_fwdVec, _velDir);
      _dummy.position.copy(t.pos);
      _dummy.quaternion.copy(_lookQuat);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.tracerMesh.setMatrixAt(i, _dummy.matrix);
    }

    if (tracerDirty) {
      this.tracerMesh.instanceMatrix.needsUpdate = true;
    }

    return events;
  }

  public reset(): void {
    for (let i = 0; i < MAX_ACTIVE_ROCKETS; i++) {
      this.rockets[i].active = false;
      this.rockets[i].mesh.visible = false;
    }
    for (let i = 0; i < MAX_ACTIVE_TRACERS; i++) {
      this.tracers[i].active = false;
      this.tracerMesh.setMatrixAt(i, _zeroMatrix);
    }
    this.tracerMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedMats.forEach((m) => m.dispose());
    // Dispose any inline stripe geometries created per rocket
    for (const r of this.rockets) {
      r.mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !this.sharedGeos.includes(obj.geometry)) {
          obj.geometry.dispose();
        }
      });
    }
  }
}

// Keep reference to _upVec clean without unused warning
void _upVec;
