import { SoundEngine } from './audio';
import {
  buildParkMap,
  gridToWorld,
  KORO_WAYPOINTS,
  OWNER_INDEX,
  ParkMap,
  RIVAL_WAYPOINTS,
  TerritoryGrid,
} from './map';
import {
  AllyKoro,
  GamePhase,
  GazeSourceInfo,
  HudSnapshot,
  KoroFootprint,
  MarkRecord,
  MatchStats,
  ParticleEvent,
  PlayerState,
  RivalDog,
} from './types';
import { canDogFreezePlayer, hasLineOfSight, normalizeAngle, resolveCollisions } from './vision';

export const MATCH_DURATION = 180; // 3 minutes
export const WIN_THRESHOLD_PCT = 40;
export const MARK_WATER_COST = 20;
export const HOLD_DURATION = 0.55;
export const BOOST_DURATION = 6.0;
export const BOOST_MULTIPLIER = 1.5;
export const PLAYER_BASE_SPEED = 5.8;
export const PLAYER_MARK_RADIUS = 3.1;

export interface InputState {
  moveX: number; // -1..1
  moveZ: number; // -1..1
  holdAction: boolean;
  sniffPressed: boolean;
}

export class GameEngine {
  public readonly map: ParkMap;
  public readonly territory: TerritoryGrid;
  public readonly sound: SoundEngine;

  public phase: GamePhase = 'title';
  public pauseReason = '';
  public timeRemaining = MATCH_DURATION;
  public elapsedTime = 0;

  public player!: PlayerState;
  public rivals: RivalDog[] = [];
  public koro!: AllyKoro;
  public footprints: KoroFootprint[] = [];
  public particleEvents: ParticleEvent[] = [];
  public stats!: MatchStats;

  private nextMarkId = 1;
  private nextFootprintId = 1;
  private actionLockUntilRelease = false;
  private toastMessage = '';
  private toastType: 'info' | 'warn' | 'good' | 'danger' = 'info';
  private toastTimer = 0;

  constructor(sound: SoundEngine) {
    this.map = buildParkMap();
    this.territory = new TerritoryGrid(this.map);
    this.sound = sound;
    this.resetWorld();
  }

  public resetWorld(): void {
    this.territory.reset();
    this.timeRemaining = MATCH_DURATION;
    this.elapsedTime = 0;
    this.nextMarkId = 1;
    this.nextFootprintId = 1;
    this.actionLockUntilRelease = false;
    this.particleEvents = [];
    this.toastMessage = '';
    this.toastTimer = 0;

    this.stats = {
      playerMarks: 0,
      stolenHigherMarks: 0,
      refills: 0,
      sniffs: 0,
      freezeCount: 0,
      freezeTotalSeconds: 0,
    };

    this.player = {
      id: 'player',
      name: 'ポチ',
      level: 2,
      color: '#ff9f1c',
      x: this.map.playerSpawn.x,
      z: this.map.playerSpawn.z,
      facing: -Math.PI / 2,
      radius: 0.56,
      speed: PLAYER_BASE_SPEED,
      isMoving: false,
      water: 100,
      maxWater: 100,
      holdAction: 'none',
      holdProgress: 0,
      speedBoostTimer: 0,
      isFrozen: false,
      gazeSources: [],
      nearFountain: null,
      nearFootprint: null,
      markAnimTimer: 0,
      emptyWarnTimer: 0,
      walkCycle: 0,
    };

    this.rivals = [
      {
        id: 'mame',
        name: 'マメ',
        level: 1,
        personality: 'timid',
        color: '#4cc9f0',
        furColor: 0xe6d3b3,
        earStyle: 'floppy',
        scale: 0.82,
        x: RIVAL_WAYPOINTS.mame[0].x,
        z: RIVAL_WAYPOINTS.mame[0].z,
        facing: 0,
        radius: 0.48,
        baseSpeed: 5.3,
        markRadius: 2.3,
        visionRange: 6.0,
        visionHalfAngle: (30 * Math.PI) / 180,
        waypoints: RIVAL_WAYPOINTS.mame,
        waypointIndex: 1,
        state: 'patrol',
        stateTimer: 0,
        markCooldown: 3.0,
        ownMarks: [],
        alertTarget: null,
        alertPopupTimer: 0,
        alertMessage: '',
        seeingPlayer: false,
        walkCycle: 0,
        patrolPauseTimer: 0,
        sweepBaseFacing: 0,
      },
      {
        id: 'hana',
        name: 'ハナ',
        level: 2,
        personality: 'persistent',
        color: '#ff6b9d',
        furColor: 0xf4b6c2,
        earStyle: 'pointed',
        scale: 0.96,
        x: RIVAL_WAYPOINTS.hana[0].x,
        z: RIVAL_WAYPOINTS.hana[0].z,
        facing: Math.PI,
        radius: 0.54,
        baseSpeed: 4.6,
        markRadius: 2.6,
        visionRange: 7.0,
        visionHalfAngle: (32 * Math.PI) / 180,
        waypoints: RIVAL_WAYPOINTS.hana,
        waypointIndex: 1,
        state: 'patrol',
        stateTimer: 0,
        markCooldown: 4.0,
        ownMarks: [],
        alertTarget: null,
        alertPopupTimer: 0,
        alertMessage: '',
        seeingPlayer: false,
        walkCycle: 0,
        patrolPauseTimer: 0,
        sweepBaseFacing: 0,
      },
      {
        id: 'kuro',
        name: 'クロ',
        level: 3,
        personality: 'patrol',
        color: '#8b5cf6',
        furColor: 0x303445,
        earStyle: 'tall',
        scale: 1.15,
        x: RIVAL_WAYPOINTS.kuro[0].x,
        z: RIVAL_WAYPOINTS.kuro[0].z,
        facing: 0,
        radius: 0.62,
        baseSpeed: 3.85,
        markRadius: 2.8,
        visionRange: 9.5,
        visionHalfAngle: (34 * Math.PI) / 180,
        waypoints: RIVAL_WAYPOINTS.kuro,
        waypointIndex: 1,
        state: 'patrol',
        stateTimer: 0,
        markCooldown: 4.5,
        ownMarks: [],
        alertTarget: null,
        alertPopupTimer: 0,
        alertMessage: '',
        seeingPlayer: false,
        walkCycle: 0,
        patrolPauseTimer: 0,
        sweepBaseFacing: 0,
      },
      {
        id: 'gon',
        name: 'ボス・ゴン',
        level: 4,
        personality: 'boss',
        color: '#e63946',
        furColor: 0x7c2d2d,
        earStyle: 'broad',
        scale: 1.32,
        x: RIVAL_WAYPOINTS.gon[0].x,
        z: RIVAL_WAYPOINTS.gon[0].z,
        facing: Math.PI / 2,
        radius: 0.68,
        baseSpeed: 3.35,
        markRadius: 3.1,
        visionRange: 11.0,
        visionHalfAngle: (40 * Math.PI) / 180,
        waypoints: RIVAL_WAYPOINTS.gon,
        waypointIndex: 1,
        state: 'patrol',
        stateTimer: 0,
        markCooldown: 5.5,
        ownMarks: [],
        alertTarget: null,
        alertPopupTimer: 0,
        alertMessage: '',
        seeingPlayer: false,
        walkCycle: 0,
        patrolPauseTimer: 0,
        sweepBaseFacing: 0,
      },
    ];

    this.koro = {
      id: 'koro',
      name: 'コロ',
      x: KORO_WAYPOINTS[0].x,
      z: KORO_WAYPOINTS[0].z,
      facing: 0,
      radius: 0.5,
      speed: 3.6,
      waypoints: KORO_WAYPOINTS,
      waypointIndex: 1,
      footprintTimer: 2.0,
      walkCycle: 0,
    };

    // Seed initial footprints from Koro on nearby trails so player discovers sniffing quickly
    this.footprints = [];
    const initialFpCoords = [
      gridToWorld(9, 10),
      gridToWorld(12, 9),
      gridToWorld(9, 7),
    ];
    for (const pt of initialFpCoords) {
      this.footprints.push({
        id: this.nextFootprintId++,
        x: pt.x,
        z: pt.z,
        angle: -Math.PI / 2,
        used: false,
        createdAt: 0,
      });
    }

    // Give each rival 1 initial mark at their starting turf so stealing higher-level marks is immediately possible
    for (const r of this.rivals) {
      this.applyRivalMark(r, r.x, r.z, false);
    }
  }

  public startGame(): void {
    this.resetWorld();
    this.phase = 'playing';
    this.pauseReason = '';
    this.sound.startBgm();
    this.showToast('3分間で公園の40%以上を縄張りにしよう！', 'info', 3.5);
  }

  public restartGame(): void {
    this.startGame();
  }

  public pauseGame(reason = '一時停止中'): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.pauseReason = reason;
    this.sound.suspendForPause();
  }

  public resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.pauseReason = '';
    this.sound.resumeFromPause();
  }

  public showToast(
    msg: string,
    type: 'info' | 'warn' | 'good' | 'danger' = 'info',
    duration = 2.6
  ): void {
    this.toastMessage = msg;
    this.toastType = type;
    this.toastTimer = duration;
  }

  public step(rawDt: number, input: InputState): void {
    if (this.phase !== 'playing') return;

    const dt = Math.min(Math.max(rawDt, 0), 0.1);
    this.elapsedTime += dt;
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);

    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) this.toastMessage = '';
    }
    if (this.player.markAnimTimer > 0) {
      this.player.markAnimTimer = Math.max(0, this.player.markAnimTimer - dt);
    }
    if (this.player.emptyWarnTimer > 0) {
      this.player.emptyWarnTimer = Math.max(0, this.player.emptyWarnTimer - dt);
    }

    // 1. Update Koro (ally) & footprints
    this.updateKoro(dt);

    // 2. Update all 4 rivals (NOTE: rivals NEVER stop patrolling when player is frozen!)
    for (const rival of this.rivals) {
      this.updateRival(rival, dt);
    }

    // 3. Evaluate higher-level gaze & freeze state
    const wasFrozen = this.player.isFrozen;
    const gazeSources: GazeSourceInfo[] = [];
    for (const rival of this.rivals) {
      const sees = canDogFreezePlayer(rival, this.player, this.map.hedges);
      rival.seeingPlayer = sees;
      if (sees) {
        gazeSources.push({
          id: rival.id,
          name: rival.name,
          level: rival.level,
          x: rival.x,
          z: rival.z,
          color: rival.color,
        });
      }
    }
    this.player.gazeSources = gazeSources;
    this.player.isFrozen = gazeSources.length > 0;

    if (this.player.isFrozen) {
      this.stats.freezeTotalSeconds += dt;
      if (!wasFrozen) {
        this.stats.freezeCount++;
        this.sound.playFreezeStart();
      }
    } else if (wasFrozen) {
      this.sound.playFreezeRelease();
      this.showToast('視線が外れた！動けるようになった！', 'good', 2.0);
    }

    // 4. Update speed boost timer
    if (this.player.speedBoostTimer > 0) {
      this.player.speedBoostTimer = Math.max(0, this.player.speedBoostTimer - dt);
    }

    // 5. Update player movement, marking, drinking, and sniffing
    this.updatePlayer(dt, input);

    // 6. Check match completion
    if (this.timeRemaining <= 0) {
      this.finishMatch();
    }
  }

  private finishMatch(): void {
    this.phase = 'result';
    this.player.holdAction = 'none';
    this.player.holdProgress = 0;
    const won = this.territory.getPercentage('player') >= WIN_THRESHOLD_PCT;
    this.sound.stopBgm();
    this.sound.playResult(won);
  }

  private updatePlayer(dt: number, input: InputState): void {
    const p = this.player;

    // Proximity checks
    p.nearFountain = null;
    for (const f of this.map.fountains) {
      const d = Math.hypot(p.x - f.x, p.z - f.z);
      if (d <= f.drinkRadius) {
        p.nearFountain = f;
        break;
      }
    }

    p.nearFootprint = null;
    let bestFpDist = 2.55;
    for (const fp of this.footprints) {
      if (fp.used) continue;
      const d = Math.hypot(p.x - fp.x, p.z - fp.z);
      if (d <= bestFpDist) {
        bestFpDist = d;
        p.nearFootprint = fp;
      }
    }

    if (!input.holdAction) {
      this.actionLockUntilRelease = false;
    }

    // Frozen by higher-level dog(s): complete inability to move or act until ALL sightlines break
    if (p.isFrozen) {
      p.isMoving = false;
      p.holdAction = 'none';
      p.holdProgress = 0;
      return;
    }

    // Sniff Koro's footprint (single-use per footprint, 6s 1.5x speed boost)
    if (input.sniffPressed && p.nearFootprint && !p.nearFootprint.used) {
      const fp = p.nearFootprint;
      fp.used = true;
      p.speedBoostTimer = BOOST_DURATION;
      this.stats.sniffs++;
      this.sound.playSniffBoost();
      this.particleEvents.push({ type: 'sniff', x: fp.x, z: fp.z, color: '#a8ff78' });
      this.showToast('コロの足跡を嗅いだ！6秒間スピード1.5倍！', 'good', 2.4);
    }

    // Movement
    const mag = Math.hypot(input.moveX, input.moveZ);
    const isMoving = mag > 0.12;
    p.isMoving = isMoving;

    if (isMoving) {
      const nx = input.moveX / Math.max(1, mag);
      const nz = input.moveZ / Math.max(1, mag);
      const speedMult = p.speedBoostTimer > 0 ? BOOST_MULTIPLIER : 1.0;
      const curSpeed = PLAYER_BASE_SPEED * speedMult;
      p.speed = curSpeed;

      const targetX = p.x + nx * curSpeed * dt;
      const targetZ = p.z + nz * curSpeed * dt;
      const resolved = resolveCollisions(
        targetX,
        targetZ,
        p.radius,
        this.map.hedges,
        this.map.fountains
      );
      p.x = resolved.x;
      p.z = resolved.z;

      const targetFacing = Math.atan2(nz, nx);
      const diff = normalizeAngle(targetFacing - p.facing);
      p.facing = normalizeAngle(p.facing + diff * Math.min(1, dt * 14));
      p.walkCycle += dt * (p.speedBoostTimer > 0 ? 18 : 12);

      // Moving cancels hold action (must stop to mark or drink)
      p.holdAction = 'none';
      p.holdProgress = 0;
      return;
    }

    // Stopped: handle hold action (drink at fountain OR mark territory)
    if (input.holdAction && !this.actionLockUntilRelease) {
      if (p.nearFountain) {
        p.holdAction = 'drink';
        p.holdProgress = Math.min(1, p.holdProgress + dt / HOLD_DURATION);
        if (p.holdProgress >= 1) {
          p.water = p.maxWater;
          p.holdProgress = 0;
          p.holdAction = 'none';
          this.actionLockUntilRelease = true;
          this.stats.refills++;
          this.sound.playDrinkComplete();
          this.particleEvents.push({
            type: 'drink',
            x: p.nearFountain.x,
            z: p.nearFountain.z,
            color: '#38bdf8',
          });
          this.showToast(`${p.nearFountain.name}で水を満タンに補充した！`, 'good', 2.2);
        }
      } else {
        if (p.water < MARK_WATER_COST) {
          p.holdAction = 'none';
          p.holdProgress = 0;
          if (p.emptyWarnTimer <= 0) {
            p.emptyWarnTimer = 1.4;
            this.sound.playEmptyWater();
            this.showToast('水切れ！水飲み場（2か所）で長押し給水しよう', 'warn', 2.5);
          }
        } else {
          p.holdAction = 'mark';
          p.holdProgress = Math.min(1, p.holdProgress + dt / HOLD_DURATION);
          if (p.holdProgress >= 1) {
            this.executePlayerMark();
            p.holdProgress = 0;
            p.holdAction = 'none';
            this.actionLockUntilRelease = true;
          }
        }
      }
    } else {
      p.holdAction = 'none';
      p.holdProgress = 0;
    }
  }

  private executePlayerMark(): void {
    const p = this.player;
    p.water = Math.max(0, p.water - MARK_WATER_COST);
    p.markAnimTimer = 0.55;
    this.stats.playerMarks++;

    const res = this.territory.paintCircle(p.x, p.z, PLAYER_MARK_RADIUS, 'player');
    this.sound.playMarkComplete();
    this.particleEvents.push({ type: 'mark', x: p.x, z: p.z, color: p.color });

    // Record overwrite on rivals' own marks WITHOUT alerting them immediately
    let stoleHigherRecord = false;
    for (const rival of this.rivals) {
      for (const m of rival.ownMarks) {
        if (m.overwrittenBy === 'player') continue;
        const dist = Math.hypot(p.x - m.x, p.z - m.z);
        if (dist <= PLAYER_MARK_RADIUS + m.radius * 0.65) {
          m.overwrittenBy = 'player';
          m.noticed = false;
          if (rival.level > p.level) {
            stoleHigherRecord = true;
          }
        }
      }
    }

    if (res.overwrittenHigher > 0 || stoleHigherRecord) {
      this.stats.stolenHigherMarks++;
      this.showToast('格上の縄張りを上書きした！戻ってくる前に離れよう', 'good', 2.4);
    }
  }

  private applyRivalMark(rival: RivalDog, x: number, z: number, playParticles = true): void {
    this.territory.paintCircle(x, z, rival.markRadius, rival.id);
    // Keep up to 16 recent mark records per rival
    rival.ownMarks.push({
      id: this.nextMarkId++,
      ownerId: rival.id,
      x,
      z,
      radius: rival.markRadius,
      overwrittenBy: null,
      noticed: false,
    });
    if (rival.ownMarks.length > 16) {
      rival.ownMarks.shift();
    }
    if (playParticles) {
      this.particleEvents.push({ type: 'mark', x, z, color: rival.color });
    }
  }

  private updateRival(r: RivalDog, dt: number): void {
    if (r.alertPopupTimer > 0) {
      r.alertPopupTimer = Math.max(0, r.alertPopupTimer - dt);
    }
    if (r.markCooldown > 0) {
      r.markCooldown = Math.max(0, r.markCooldown - dt);
    }

    // Delayed anomaly awareness for higher-level dogs (Lv3 / Lv4):
    // They ONLY notice an overwritten mark after returning near that location!
    if (r.level > this.player.level && r.state === 'patrol') {
      for (const m of r.ownMarks) {
        if (m.overwrittenBy === 'player' && !m.noticed) {
          const dist = Math.hypot(r.x - m.x, r.z - m.z);
          if (dist <= 4.8 && hasLineOfSight(r.x, r.z, m.x, m.z, this.map.hedges)) {
            m.noticed = true;
            r.state = 'alert';
            r.stateTimer = 1.15;
            r.alertTarget = m;
            r.alertPopupTimer = 2.6;
            r.alertMessage = '！？ 縄張りが奪われた！';
            this.sound.playRivalAlert();
            this.particleEvents.push({ type: 'alert', x: r.x, z: r.z, color: r.color });
            break;
          }
        }
      }
    }

    // Timid personality (Lv1 Mame): briefly flees if player approaches closely
    if (r.personality === 'timid' && r.state === 'patrol') {
      const dp = Math.hypot(r.x - this.player.x, r.z - this.player.z);
      if (dp < 3.6) {
        r.state = 'flee';
        r.stateTimer = 1.3;
      }
    }

    if (r.state === 'alert') {
      r.stateTimer -= dt;
      if (r.alertTarget) {
        const dx = r.alertTarget.x - r.x;
        const dz = r.alertTarget.z - r.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.7) {
          this.moveRivalTowards(r, r.alertTarget.x, r.alertTarget.z, r.baseSpeed * 1.15, dt);
        } else {
          // Turn away naturally after checking so it never locks onto a frozen player
          r.facing = normalizeAngle(r.facing + dt * 2.1);
        }
      }
      if (r.stateTimer <= 0) {
        if (r.alertTarget) {
          this.applyRivalMark(r, r.x, r.z, true);
          r.alertTarget.overwrittenBy = null;
          r.alertTarget = null;
        }
        r.state = 'patrol';
        r.markCooldown = 4.5;
      }
      return;
    }

    if (r.state === 'marking') {
      r.stateTimer -= dt;
      // Gently turn head while marking if spotting player so freeze doesn't linger
      if (r.seeingPlayer) {
        r.facing = normalizeAngle(r.facing + dt * 1.4);
      }
      if (r.stateTimer <= 0) {
        this.applyRivalMark(r, r.x, r.z, true);
        r.state = 'patrol';
        r.markCooldown = r.personality === 'persistent' ? 4.2 : 5.5;
      }
      return;
    }

    if (r.state === 'flee') {
      r.stateTimer -= dt;
      const dx = r.x - this.player.x;
      const dz = r.z - this.player.z;
      const d = Math.max(0.01, Math.hypot(dx, dz));
      this.moveRivalTowards(r, r.x + (dx / d) * 3, r.z + (dz / d) * 3, r.baseSpeed * 1.25, dt);
      if (r.stateTimer <= 0) {
        r.state = 'patrol';
      }
      return;
    }

    // Patrol state
    if (r.patrolPauseTimer > 0) {
      // IMPORTANT anti-softlock: if a higher-level dog is currently spotting the player,
      // skip pausing and keep moving/turning so the player is guaranteed to recover!
      if (r.seeingPlayer) {
        r.patrolPauseTimer = 0;
      } else {
        r.patrolPauseTimer -= dt;
        r.facing = normalizeAngle(
          r.sweepBaseFacing + Math.sin((1 - r.patrolPauseTimer) * Math.PI) * 0.7
        );
        return;
      }
    }

    const wp = r.waypoints[r.waypointIndex];
    const distToWp = Math.hypot(wp.x - r.x, wp.z - r.z);

    if (distToWp < 0.65) {
      r.waypointIndex = (r.waypointIndex + 1) % r.waypoints.length;
      if (r.level > this.player.level && !r.seeingPlayer) {
        r.patrolPauseTimer = 0.55;
        r.sweepBaseFacing = r.facing;
      }
    } else {
      this.moveRivalTowards(r, wp.x, wp.z, r.baseSpeed, dt);
    }

    // Decide whether to stop and mark territory
    if (r.markCooldown <= 0 && !r.seeingPlayer) {
      const ownerHere = this.territory.getOwnerAt(r.x, r.z);
      const myIdx = OWNER_INDEX[r.id];
      const wantsToMark =
        ownerHere !== myIdx &&
        (r.personality === 'persistent' || ownerHere === 0 || ownerHere === 1 || Math.random() < 0.45);
      if (wantsToMark) {
        r.state = 'marking';
        r.stateTimer = 0.55;
      } else {
        r.markCooldown = 1.8;
      }
    }
  }

  private moveRivalTowards(
    r: RivalDog,
    tx: number,
    tz: number,
    speed: number,
    dt: number
  ): void {
    const dx = tx - r.x;
    const dz = tz - r.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return;

    const nx = dx / dist;
    const nz = dz / dist;
    const next = resolveCollisions(
      r.x + nx * speed * dt,
      r.z + nz * speed * dt,
      r.radius,
      this.map.hedges,
      this.map.fountains
    );
    r.x = next.x;
    r.z = next.z;

    const desiredFacing = Math.atan2(nz, nx);
    const diff = normalizeAngle(desiredFacing - r.facing);
    r.facing = normalizeAngle(r.facing + diff * Math.min(1, dt * 8));
    r.walkCycle += dt * (speed * 2.4);
  }

  private updateKoro(dt: number): void {
    const k = this.koro;
    const wp = k.waypoints[k.waypointIndex];
    const dx = wp.x - k.x;
    const dz = wp.z - k.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.6) {
      k.waypointIndex = (k.waypointIndex + 1) % k.waypoints.length;
    } else if (dist > 1e-4) {
      const nx = dx / dist;
      const nz = dz / dist;
      const next = resolveCollisions(
        k.x + nx * k.speed * dt,
        k.z + nz * k.speed * dt,
        k.radius,
        this.map.hedges,
        this.map.fountains
      );
      k.x = next.x;
      k.z = next.z;
      const targetFacing = Math.atan2(nz, nx);
      const diff = normalizeAngle(targetFacing - k.facing);
      k.facing = normalizeAngle(k.facing + diff * Math.min(1, dt * 8));
      k.walkCycle += dt * 10;
    }

    k.footprintTimer -= dt;
    if (k.footprintTimer <= 0) {
      k.footprintTimer = 4.6;
      // Avoid stacking footprints right on top of existing ones
      const tooClose = this.footprints.some(
        (fp) => Math.hypot(fp.x - k.x, fp.z - k.z) < 2.2
      );
      if (!tooClose) {
        this.footprints.push({
          id: this.nextFootprintId++,
          x: k.x,
          z: k.z,
          angle: k.facing,
          used: false,
          createdAt: this.elapsedTime,
        });
        if (this.footprints.length > 14) {
          this.footprints.shift();
        }
      }
    }
  }

  public getHudSnapshot(): HudSnapshot {
    const playerPct = this.territory.getPercentage('player');
    return {
      phase: this.phase,
      pauseReason: this.pauseReason,
      timeRemaining: this.timeRemaining,
      matchDuration: MATCH_DURATION,
      playerTerritoryPct: playerPct,
      winThresholdPct: WIN_THRESHOLD_PCT,
      rivalTerritoryPcts: {
        mame: this.territory.getPercentage('mame'),
        hana: this.territory.getPercentage('hana'),
        kuro: this.territory.getPercentage('kuro'),
        gon: this.territory.getPercentage('gon'),
      },
      water: this.player.water,
      maxWater: this.player.maxWater,
      holdAction: this.player.holdAction,
      holdProgress: this.player.holdProgress,
      speedBoostTimer: this.player.speedBoostTimer,
      isFrozen: this.player.isFrozen,
      gazeSources: this.player.gazeSources,
      nearFountain: this.player.nearFountain !== null,
      nearFootprint: this.player.nearFootprint !== null && !this.player.nearFootprint.used,
      canMarkHere:
        !this.player.isFrozen &&
        !this.player.isMoving &&
        (this.player.nearFountain !== null || this.player.water >= MARK_WATER_COST),
      toastMessage: this.toastMessage,
      toastType: this.toastType,
      muted: this.sound.isMuted(),
      won: playerPct >= WIN_THRESHOLD_PCT,
      stats: { ...this.stats },
    };
  }
}
