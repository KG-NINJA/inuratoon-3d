import { AABB, PlayerState, RivalDog, Vec2, WaterFountain } from './types';

export function normalizeAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Exact 2D ray-segment vs AABB intersection using slab method.
 * Returns normalized t in [0, 1] of closest hit, or null if no hit.
 */
export function segmentIntersectAABB(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: AABB
): number | null {
  const dx = bx - ax;
  const dz = bz - az;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (ax < box.minX || ax > box.maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ax) * invD;
    let t2 = (box.maxX - ax) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (az < box.minZ || az > box.maxZ) return null;
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - az) * invD;
    let t2 = (box.maxZ - az) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

/**
 * Returns true if there is NO hedge blocking the line from A to B.
 */
export function hasLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  hedges: AABB[]
): boolean {
  for (let i = 0; i < hedges.length; i++) {
    const t = segmentIntersectAABB(ax, az, bx, bz, hedges[i]);
    if (t !== null) {
      return false;
    }
  }
  return true;
}

/**
 * Cast a ray from (ox, oz) along angle for maxDist, returning hit distance clipped by hedges.
 */
export function castVisionRay(
  ox: number,
  oz: number,
  angle: number,
  maxDist: number,
  hedges: AABB[]
): number {
  const bx = ox + Math.cos(angle) * maxDist;
  const bz = oz + Math.sin(angle) * maxDist;
  let closestT = 1;
  for (let i = 0; i < hedges.length; i++) {
    const t = segmentIntersectAABB(ox, oz, bx, bz, hedges[i]);
    if (t !== null && t < closestT) {
      closestT = t;
    }
  }
  return closestT * maxDist;
}

/**
 * Strictly checks whether a rival dog freezes the player:
 * 1. dog.level > player.level (ONLY strictly higher-level dogs)
 * 2. distance <= dog.visionRange
 * 3. angle diff <= dog.visionHalfAngle
 * 4. clear line of sight (no hedge occlusion)
 */
export function canDogFreezePlayer(
  dog: RivalDog,
  player: PlayerState,
  hedges: AABB[]
): boolean {
  if (dog.level <= player.level) return false;

  const dx = player.x - dog.x;
  const dz = player.z - dog.z;
  const distSq = dx * dx + dz * dz;
  if (distSq > dog.visionRange * dog.visionRange) return false;

  if (distSq > 1e-6) {
    const angleToPlayer = Math.atan2(dz, dx);
    const diff = Math.abs(normalizeAngle(angleToPlayer - dog.facing));
    if (diff > dog.visionHalfAngle) return false;
  }

  return hasLineOfSight(dog.x, dog.z, player.x, player.z, hedges);
}

/**
 * Resolve circle vs all hedges + fountain basins so entities cannot pass through hedges.
 */
export function resolveCollisions(
  x: number,
  z: number,
  radius: number,
  hedges: AABB[],
  fountains: WaterFountain[]
): Vec2 {
  let px = x;
  let pz = z;

  // Iterate twice to cleanly resolve corners
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < hedges.length; i++) {
      const h = hedges[i];
      const closestX = Math.max(h.minX, Math.min(px, h.maxX));
      const closestZ = Math.max(h.minZ, Math.min(pz, h.maxZ));
      const dx = px - closestX;
      const dz = pz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          px += (dx / dist) * overlap;
          pz += (dz / dist) * overlap;
        } else {
          // Center inside AABB — push out along shallowest axis
          const dl = Math.abs(px - h.minX);
          const dr = Math.abs(h.maxX - px);
          const dt = Math.abs(pz - h.minZ);
          const db = Math.abs(h.maxZ - pz);
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) px = h.minX - radius;
          else if (m === dr) px = h.maxX + radius;
          else if (m === dt) pz = h.minZ - radius;
          else pz = h.maxZ + radius;
        }
      }
    }

    for (let i = 0; i < fountains.length; i++) {
      const f = fountains[i];
      const dx = px - f.x;
      const dz = pz - f.z;
      const minDist = radius + f.basinRadius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const overlap = minDist - dist;
        px += (dx / dist) * overlap;
        pz += (dz / dist) * overlap;
      }
    }
  }

  return { x: px, z: pz };
}
