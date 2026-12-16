import { AABB, DogId, Vec2, WaterFountain } from './types';

export const PARK_SIZE = 44;
export const HALF_PARK = PARK_SIZE / 2; // 22
export const GRID_DIM = 22;
export const CELL_SIZE = PARK_SIZE / GRID_DIM; // 2.0
export const TERRITORY_RES = 88; // 0.5 world unit per territory subcell
export const SUBCELL_SIZE = PARK_SIZE / TERRITORY_RES; // 0.5

export const OWNER_INDEX: Record<DogId | 'none', number> = {
  none: 0,
  player: 1,
  mame: 2,
  hana: 3,
  kuro: 4,
  gon: 5,
  koro: 0,
};

export const OWNER_COLORS: Record<number, string> = {
  0: 'rgba(0,0,0,0)',
  1: '#ff9f1c', // Player: warm golden amber
  2: '#4cc9f0', // Mame Lv1: sky blue
  3: '#ff6b9d', // Hana Lv2: coral pink
  4: '#8b5cf6', // Kuro Lv3: deep violet
  5: '#e63946', // Gon Lv4: crimson red
};

// 22x22 park layout:
// '#' = hedge (blocks both movement and line of sight)
// '.' = walkable grass / park clearing
// 't' = walkable dirt animal trail
// 'W' = water fountain clearing (2 fountains)
// 'S' = player spawn clearing
const RAW_MAP: string[] = [
  '######################',
  '#ttt...#tttttt#...ttt#',
  '#t##.t.#t####t#.t.##t#',
  '#tW..t...t..t...t..tt#',
  '#t##.ttt.t##t.ttt.##t#',
  '#ttt..#t.t..t.t#..ttt#',
  '###.#.#t.####.t#.#.###',
  '#...#....tttt....#...#',
  '#.###.##.t##t.##.###.#',
  '#t..t..t.t..t.t..t..t#',
  '#t##t.##.tS.t.##.t##t#',
  '#t..t..t.t..t.t..t..t#',
  '#.###.##.t##t.##.###.#',
  '#...#....tttt....#...#',
  '###.#.#t.####.t#.#.###',
  '#ttt..#t.t..t.t#..ttt#',
  '#t##.ttt.t##t.ttt.##t#',
  '#tt..t...t..t...t..Wt#',
  '#t##.t.#t####t#.t.##t#',
  '#ttt...#tttttt#...ttt#',
  '#..###....tt....###..#',
  '######################',
];

export interface ParkMap {
  hedges: AABB[];
  innerHedges: AABB[];
  fountains: WaterFountain[];
  playerSpawn: Vec2;
  trailCells: Vec2[];
  rawGrid: string[];
}

export function gridToWorld(col: number, row: number): Vec2 {
  return {
    x: -HALF_PARK + (col + 0.5) * CELL_SIZE,
    z: -HALF_PARK + (row + 0.5) * CELL_SIZE,
  };
}

export function buildParkMap(): ParkMap {
  const hedges: AABB[] = [];
  const innerHedges: AABB[] = [];
  const fountains: WaterFountain[] = [];
  const trailCells: Vec2[] = [];
  let playerSpawn: Vec2 = { x: 0, z: 0 };

  for (let row = 0; row < GRID_DIM; row++) {
    const line = RAW_MAP[row];
    for (let col = 0; col < GRID_DIM; col++) {
      const ch = line[col];
      const minX = -HALF_PARK + col * CELL_SIZE;
      const maxX = minX + CELL_SIZE;
      const minZ = -HALF_PARK + row * CELL_SIZE;
      const maxZ = minZ + CELL_SIZE;
      const center = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };

      if (ch === '#') {
        const isPerimeter =
          row === 0 || row === GRID_DIM - 1 || col === 0 || col === GRID_DIM - 1;
        const box: AABB = { minX, maxX, minZ, maxZ, isPerimeter };
        hedges.push(box);
        if (!isPerimeter) {
          innerHedges.push(box);
        }
      } else if (ch === 'W') {
        const idx = fountains.length + 1;
        fountains.push({
          id: `fountain-${idx}`,
          name: idx === 1 ? '北西の水飲み場' : '南東の水飲み場',
          x: center.x,
          z: center.z,
          basinRadius: 0.72,
          drinkRadius: 2.75,
        });
      } else if (ch === 'S') {
        playerSpawn = center;
        trailCells.push(center);
      } else if (ch === 't') {
        trailCells.push(center);
      }
    }
  }

  return {
    hedges,
    innerHedges,
    fountains,
    playerSpawn,
    trailCells,
    rawGrid: RAW_MAP,
  };
}

export class TerritoryGrid {
  public readonly res = TERRITORY_RES;
  public readonly playable: Uint8Array;
  public readonly owners: Uint8Array;
  public readonly playableCount: number;
  public readonly counts: Int32Array = new Int32Array(6);
  public dirty = true;

  constructor(map: ParkMap) {
    const total = this.res * this.res;
    this.playable = new Uint8Array(total);
    this.owners = new Uint8Array(total);

    let playableCount = 0;
    for (let gz = 0; gz < this.res; gz++) {
      const wz = -HALF_PARK + (gz + 0.5) * SUBCELL_SIZE;
      for (let gx = 0; gx < this.res; gx++) {
        const wx = -HALF_PARK + (gx + 0.5) * SUBCELL_SIZE;
        let blocked = false;
        for (let i = 0; i < map.hedges.length; i++) {
          const h = map.hedges[i];
          if (wx >= h.minX && wx <= h.maxX && wz >= h.minZ && wz <= h.maxZ) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          for (let i = 0; i < map.fountains.length; i++) {
            const f = map.fountains[i];
            const dx = wx - f.x;
            const dz = wz - f.z;
            if (dx * dx + dz * dz <= f.basinRadius * f.basinRadius) {
              blocked = true;
              break;
            }
          }
        }
        const idx = gz * this.res + gx;
        if (!blocked) {
          this.playable[idx] = 1;
          playableCount++;
        }
      }
    }
    this.playableCount = playableCount;
    this.counts[0] = playableCount;
  }

  public reset(): void {
    this.owners.fill(0);
    this.counts.fill(0);
    this.counts[0] = this.playableCount;
    this.dirty = true;
  }

  public paintCircle(
    cx: number,
    cz: number,
    radius: number,
    ownerId: DogId
  ): { painted: number; overwrittenHigher: number; overwrittenAny: number } {
    const ownerIdx = OWNER_INDEX[ownerId];
    if (ownerIdx === 0) return { painted: 0, overwrittenHigher: 0, overwrittenAny: 0 };

    const minGx = Math.max(0, Math.floor((cx - radius + HALF_PARK) / SUBCELL_SIZE));
    const maxGx = Math.min(this.res - 1, Math.floor((cx + radius + HALF_PARK) / SUBCELL_SIZE));
    const minGz = Math.max(0, Math.floor((cz - radius + HALF_PARK) / SUBCELL_SIZE));
    const maxGz = Math.min(this.res - 1, Math.floor((cz + radius + HALF_PARK) / SUBCELL_SIZE));

    const rSq = radius * radius;
    let painted = 0;
    let overwrittenHigher = 0;
    let overwrittenAny = 0;

    for (let gz = minGz; gz <= maxGz; gz++) {
      const wz = -HALF_PARK + (gz + 0.5) * SUBCELL_SIZE;
      const dz = wz - cz;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const idx = gz * this.res + gx;
        if (this.playable[idx] === 0) continue;
        const wx = -HALF_PARK + (gx + 0.5) * SUBCELL_SIZE;
        const dx = wx - cx;
        if (dx * dx + dz * dz > rSq) continue;

        const prev = this.owners[idx];
        if (prev !== ownerIdx) {
          this.counts[prev]--;
          this.counts[ownerIdx]++;
          this.owners[idx] = ownerIdx;
          painted++;
          if (prev !== 0) {
            overwrittenAny++;
            if (ownerIdx === 1 && (prev === 4 || prev === 5)) {
              overwrittenHigher++;
            }
          }
        }
      }
    }

    if (painted > 0) {
      this.dirty = true;
    }
    return { painted, overwrittenHigher, overwrittenAny };
  }

  public getPercentage(ownerId: DogId): number {
    const idx = OWNER_INDEX[ownerId];
    if (this.playableCount === 0) return 0;
    return (this.counts[idx] / this.playableCount) * 100;
  }

  public getOwnerAt(wx: number, wz: number): number {
    const gx = Math.floor((wx + HALF_PARK) / SUBCELL_SIZE);
    const gz = Math.floor((wz + HALF_PARK) / SUBCELL_SIZE);
    if (gx < 0 || gx >= this.res || gz < 0 || gz >= this.res) return 0;
    return this.owners[gz * this.res + gx];
  }
}

// Waypoints carefully placed on verified walkable tiles in RAW_MAP
export const RIVAL_WAYPOINTS: Record<'mame' | 'hana' | 'kuro' | 'gon', Vec2[]> = {
  // Mame (Lv1): nimble outer-west & north loop
  mame: [
    gridToWorld(1, 1),
    gridToWorld(6, 1),
    gridToWorld(6, 5),
    gridToWorld(1, 5),
    gridToWorld(1, 9),
    gridToWorld(1, 15),
    gridToWorld(6, 15),
    gridToWorld(6, 19),
    gridToWorld(1, 19),
    gridToWorld(1, 11),
  ],
  // Hana (Lv2): central-east & mid lanes
  hana: [
    gridToWorld(15, 1),
    gridToWorld(20, 1),
    gridToWorld(20, 5),
    gridToWorld(15, 5),
    gridToWorld(15, 9),
    gridToWorld(20, 9),
    gridToWorld(20, 15),
    gridToWorld(15, 15),
    gridToWorld(15, 19),
    gridToWorld(20, 19),
  ],
  // Kuro (Lv3): upper & mid-central patrol loop (crosses trails cleanly)
  kuro: [
    gridToWorld(8, 1),
    gridToWorld(13, 1),
    gridToWorld(13, 5),
    gridToWorld(13, 7),
    gridToWorld(8, 7),
    gridToWorld(8, 3),
    gridToWorld(5, 3),
    gridToWorld(5, 7),
    gridToWorld(8, 7),
    gridToWorld(8, 5),
  ],
  // Boss Gon (Lv4): central & southern patrol loop
  gon: [
    gridToWorld(8, 13),
    gridToWorld(13, 13),
    gridToWorld(13, 17),
    gridToWorld(16, 17),
    gridToWorld(16, 13),
    gridToWorld(13, 13),
    gridToWorld(13, 19),
    gridToWorld(8, 19),
    gridToWorld(8, 15),
    gridToWorld(5, 15),
    gridToWorld(5, 13),
  ],
};

// Ally Koro patrol path around the central & mid-ring trails
export const KORO_WAYPOINTS: Vec2[] = [
  gridToWorld(9, 10),
  gridToWorld(9, 7),
  gridToWorld(12, 7),
  gridToWorld(12, 10),
  gridToWorld(12, 13),
  gridToWorld(9, 13),
  gridToWorld(6, 13),
  gridToWorld(6, 9),
  gridToWorld(9, 9),
];
