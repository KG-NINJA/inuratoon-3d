export type GamePhase = 'title' | 'playing' | 'paused' | 'result';

export type DogId = 'player' | 'mame' | 'hana' | 'kuro' | 'gon' | 'koro';

export type Personality = 'timid' | 'persistent' | 'patrol' | 'boss';

export interface Vec2 {
  x: number;
  z: number;
}

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  isPerimeter?: boolean;
}

export interface WaterFountain {
  id: string;
  name: string;
  x: number;
  z: number;
  basinRadius: number;
  drinkRadius: number;
}

export interface MarkRecord {
  id: number;
  ownerId: DogId;
  x: number;
  z: number;
  radius: number;
  overwrittenBy: DogId | null;
  noticed: boolean;
}

export interface KoroFootprint {
  id: number;
  x: number;
  z: number;
  angle: number;
  used: boolean;
  createdAt: number;
}

export interface PlayerState {
  id: 'player';
  name: string;
  level: number;
  color: string;
  x: number;
  z: number;
  facing: number; // radians, 0 = +X, PI/2 = +Z
  radius: number;
  speed: number;
  isMoving: boolean;
  water: number;
  maxWater: number;
  holdAction: 'none' | 'mark' | 'drink';
  holdProgress: number; // 0..1
  speedBoostTimer: number; // seconds remaining (max 6)
  isFrozen: boolean;
  gazeSources: GazeSourceInfo[];
  nearFountain: WaterFountain | null;
  nearFootprint: KoroFootprint | null;
  markAnimTimer: number;
  emptyWarnTimer: number;
  walkCycle: number;
}

export interface GazeSourceInfo {
  id: DogId;
  name: string;
  level: number;
  x: number;
  z: number;
  color: string;
}

export interface RivalDog {
  id: Exclude<DogId, 'player' | 'koro'>;
  name: string;
  level: number;
  personality: Personality;
  color: string;
  furColor: number;
  earStyle: 'pointed' | 'floppy' | 'tall' | 'broad';
  scale: number;
  x: number;
  z: number;
  facing: number;
  radius: number;
  baseSpeed: number;
  markRadius: number;
  visionRange: number;
  visionHalfAngle: number; // radians
  waypoints: Vec2[];
  waypointIndex: number;
  state: 'patrol' | 'marking' | 'alert' | 'flee';
  stateTimer: number;
  markCooldown: number;
  ownMarks: MarkRecord[];
  alertTarget: MarkRecord | null;
  alertPopupTimer: number;
  alertMessage: string;
  seeingPlayer: boolean;
  walkCycle: number;
  patrolPauseTimer: number;
  sweepBaseFacing: number;
}

export interface AllyKoro {
  id: 'koro';
  name: string;
  x: number;
  z: number;
  facing: number;
  radius: number;
  speed: number;
  waypoints: Vec2[];
  waypointIndex: number;
  footprintTimer: number;
  walkCycle: number;
}

export interface ParticleEvent {
  type: 'mark' | 'drink' | 'sniff' | 'alert';
  x: number;
  z: number;
  color: string;
}

export interface MatchStats {
  playerMarks: number;
  stolenHigherMarks: number;
  refills: number;
  sniffs: number;
  freezeCount: number;
  freezeTotalSeconds: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  pauseReason: string;
  timeRemaining: number;
  matchDuration: number;
  playerTerritoryPct: number;
  winThresholdPct: number;
  rivalTerritoryPcts: Record<string, number>;
  water: number;
  maxWater: number;
  holdAction: 'none' | 'mark' | 'drink';
  holdProgress: number;
  speedBoostTimer: number;
  isFrozen: boolean;
  gazeSources: GazeSourceInfo[];
  nearFountain: boolean;
  nearFootprint: boolean;
  canMarkHere: boolean;
  toastMessage: string;
  toastType: 'info' | 'warn' | 'good' | 'danger';
  muted: boolean;
  won: boolean;
  stats: MatchStats;
}
