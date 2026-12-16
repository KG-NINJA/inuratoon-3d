import './style.css';
import { SoundEngine } from './game/audio';
import { GameEngine, InputState } from './game/engine';
import { ParkRenderer } from './game/renderer';
import { HudSnapshot } from './game/types';

const sound = new SoundEngine();
const engine = new GameEngine(sound);
const canvasWrap = document.getElementById('canvas-wrap')!;
const renderer = new ParkRenderer(engine, canvasWrap);

// DOM references
const hudEl = document.getElementById('hud')!;
const hudTerritoryEl = document.getElementById('hud-territory')!;
const barTerritoryEl = document.getElementById('bar-territory')!;
const hudWaterEl = document.getElementById('hud-water')!;
const barWaterEl = document.getElementById('bar-water')!;
const hudTimeEl = document.getElementById('hud-time')!;

const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
const btnRestart = document.getElementById('btn-restart') as HTMLButtonElement;

const boostBadge = document.getElementById('boost-badge')!;
const boostTime = document.getElementById('boost-time')!;
const freezeBanner = document.getElementById('freeze-banner')!;
const freezeReason = document.getElementById('freeze-reason')!;
const toastEl = document.getElementById('toast')!;
const holdGauge = document.getElementById('hold-gauge')!;
const holdLabel = document.getElementById('hold-label')!;
const holdFill = document.getElementById('hold-fill')!;
const pcHint = document.getElementById('pc-hint')!;
const touchControls = document.getElementById('touch-controls')!;
const touchActionBtn = document.getElementById('btn-touch-action') as HTMLButtonElement;
const touchActionLabel = document.getElementById('touch-action-label')!;
const touchSniffBtn = document.getElementById('btn-touch-sniff') as HTMLButtonElement;
const joystickZone = document.getElementById('joystick-zone')!;
const joystickKnob = document.getElementById('joystick-knob')!;

const overlayTitle = document.getElementById('overlay-title')!;
const overlayPause = document.getElementById('overlay-pause')!;
const overlayResult = document.getElementById('overlay-result')!;
const pauseReasonEl = document.getElementById('pause-reason')!;

const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
const btnResume = document.getElementById('btn-resume') as HTMLButtonElement;
const btnPauseRestart = document.getElementById('btn-pause-restart') as HTMLButtonElement;
const btnRematch = document.getElementById('btn-rematch') as HTMLButtonElement;

const resultBadge = document.getElementById('result-badge')!;
const resultTitle = document.getElementById('result-title')!;
const resultDesc = document.getElementById('result-desc')!;
const resPlayerPct = document.getElementById('res-player-pct')!;
const resMarks = document.getElementById('res-marks')!;
const resStolen = document.getElementById('res-stolen')!;
const resSupport = document.getElementById('res-support')!;
const resFreeze = document.getElementById('res-freeze')!;
const rivalBreakdown = document.getElementById('rival-breakdown')!;

// Input tracking
const keysDown = new Set<string>();
let touchMoveX = 0;
let touchMoveZ = 0;
let touchHoldAction = false;
let sniffQueued = false;
let activeJoyPointerId: number | null = null;
let joyCenterX = 0;
let joyCenterY = 0;
const JOY_MAX_RADIUS = 36;

// Optional scripted test input override (only used by automated verification)
let testInputOverride: Partial<InputState> | null = null;

function isTouchViewport(): boolean {
  return window.innerWidth <= 900 || window.matchMedia('(pointer: coarse)').matches;
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keysDown.add(e.code);

  if (e.code === 'KeyE' && !e.repeat) {
    sniffQueued = true;
  } else if (e.code === 'KeyM' && !e.repeat) {
    sound.toggleMute();
  } else if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) {
    if (engine.phase === 'playing') {
      engine.pauseGame('一時停止中（再開ボタンまたはPキーで続行）');
    } else if (engine.phase === 'paused') {
      engine.resumeGame();
    }
  }
});

window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
});

// Virtual thumb joystick for iPhone / touch devices
joystickZone.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  activeJoyPointerId = e.pointerId;
  joystickZone.setPointerCapture(e.pointerId);
  const rect = joystickZone.getBoundingClientRect();
  joyCenterX = rect.left + rect.width / 2;
  joyCenterY = rect.top + rect.height / 2;
  updateJoystick(e.clientX, e.clientY);
});

joystickZone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== activeJoyPointerId) return;
  e.preventDefault();
  updateJoystick(e.clientX, e.clientY);
});

function releaseJoystick(e: PointerEvent): void {
  if (e.pointerId !== activeJoyPointerId) return;
  activeJoyPointerId = null;
  touchMoveX = 0;
  touchMoveZ = 0;
  joystickKnob.style.transform = 'translate(0px, 0px)';
}

joystickZone.addEventListener('pointerup', releaseJoystick);
joystickZone.addEventListener('pointercancel', releaseJoystick);

function updateJoystick(clientX: number, clientY: number): void {
  const dx = clientX - joyCenterX;
  const dy = clientY - joyCenterY;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(dist, JOY_MAX_RADIUS);
  const angle = Math.atan2(dy, dx);
  const kx = Math.cos(angle) * clamped;
  const ky = Math.sin(angle) * clamped;
  joystickKnob.style.transform = `translate(${kx}px, ${ky}px)`;
  touchMoveX = clamped > 5 ? kx / JOY_MAX_RADIUS : 0;
  touchMoveZ = clamped > 5 ? ky / JOY_MAX_RADIUS : 0;
}

// Touch action buttons
touchActionBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  touchHoldAction = true;
  touchActionBtn.classList.add('active');
});
const releaseTouchAction = () => {
  touchHoldAction = false;
  touchActionBtn.classList.remove('active');
};
touchActionBtn.addEventListener('pointerup', releaseTouchAction);
touchActionBtn.addEventListener('pointercancel', releaseTouchAction);
touchActionBtn.addEventListener('pointerleave', releaseTouchAction);

touchSniffBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sniffQueued = true;
});

// UI Buttons
btnStart.addEventListener('click', () => {
  sound.unlock();
  engine.startGame();
  renderHud(engine.getHudSnapshot());
});

btnResume.addEventListener('click', () => {
  engine.resumeGame();
  renderHud(engine.getHudSnapshot());
});

btnPause.addEventListener('click', () => {
  if (engine.phase === 'playing') {
    engine.pauseGame('一時停止中');
  } else if (engine.phase === 'paused') {
    engine.resumeGame();
  }
  renderHud(engine.getHudSnapshot());
});

btnRestart.addEventListener('click', () => {
  sound.unlock();
  engine.restartGame();
  renderHud(engine.getHudSnapshot());
});

btnPauseRestart.addEventListener('click', () => {
  sound.unlock();
  engine.restartGame();
  renderHud(engine.getHudSnapshot());
});

btnRematch.addEventListener('click', () => {
  sound.unlock();
  engine.restartGame();
  renderHud(engine.getHudSnapshot());
});

btnMute.addEventListener('click', () => {
  sound.toggleMute();
  renderHud(engine.getHudSnapshot());
});

// Fair pause when tab actually becomes hidden (avoid window.blur which fires spuriously on iOS touch)
function handleTabHidden(): void {
  if (engine.phase === 'playing') {
    keysDown.clear();
    touchHoldAction = false;
    activeJoyPointerId = null;
    touchMoveX = 0;
    touchMoveZ = 0;
    joystickKnob.style.transform = 'translate(0px, 0px)';
    engine.pauseGame('タブが非表示になったため、公平に一時停止しました。');
    renderHud(engine.getHudSnapshot());
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    handleTabHidden();
  }
});

window.addEventListener('pagehide', () => {
  handleTabHidden();
});

window.addEventListener('resize', () => {
  renderer.resize();
  renderHud(engine.getHudSnapshot());
});

function gatherInput(): InputState {
  if (testInputOverride) {
    const inp: InputState = {
      moveX: testInputOverride.moveX ?? 0,
      moveZ: testInputOverride.moveZ ?? 0,
      holdAction: testInputOverride.holdAction ?? false,
      sniffPressed: testInputOverride.sniffPressed ?? false,
    };
    if (testInputOverride.sniffPressed) {
      testInputOverride.sniffPressed = false;
    }
    return inp;
  }

  let mx = 0;
  let mz = 0;
  if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) mx -= 1;
  if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) mx += 1;
  if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) mz -= 1;
  if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) mz += 1;

  if (Math.hypot(touchMoveX, touchMoveZ) > 0.1) {
    mx = touchMoveX;
    mz = touchMoveZ;
  }

  const holdAction = keysDown.has('Space') || touchHoldAction;
  const sniffPressed = sniffQueued;
  sniffQueued = false;

  return { moveX: mx, moveZ: mz, holdAction, sniffPressed };
}

function formatTime(sec: number): string {
  const s = Math.ceil(sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function renderHud(hud: HudSnapshot): void {
  const playingOrPaused = hud.phase === 'playing' || hud.phase === 'paused';

  hudEl.classList.toggle('hidden', !playingOrPaused);
  overlayTitle.classList.toggle('hidden', hud.phase !== 'title');
  overlayPause.classList.toggle('hidden', hud.phase !== 'paused');
  overlayResult.classList.toggle('hidden', hud.phase !== 'result');

  const showTouch = hud.phase === 'playing' && isTouchViewport();
  touchControls.classList.toggle('hidden', !showTouch);
  pcHint.classList.toggle('hidden', hud.phase !== 'playing' || showTouch);

  hudTerritoryEl.textContent = `${hud.playerTerritoryPct.toFixed(1)}%`;
  barTerritoryEl.style.width = `${Math.min(100, hud.playerTerritoryPct)}%`;
  hudWaterEl.textContent = `${Math.round(hud.water)}`;
  barWaterEl.style.width = `${(hud.water / hud.maxWater) * 100}%`;
  hudTimeEl.textContent = formatTime(hud.timeRemaining);
  btnMute.textContent = hud.muted ? '消音中' : '音ON';

  // Boost badge
  if (hud.speedBoostTimer > 0 && hud.phase === 'playing') {
    boostBadge.classList.remove('hidden');
    boostTime.textContent = `${hud.speedBoostTimer.toFixed(1)}秒`;
  } else {
    boostBadge.classList.add('hidden');
  }

  // Freeze banner (shows exact dog(s) & level causing freeze)
  if (hud.isFrozen && hud.phase === 'playing') {
    freezeBanner.classList.remove('hidden');
    const names = hud.gazeSources.map((g) => `Lv${g.level} ${g.name}`).join('・');
    if (hud.gazeSources.length > 1) {
      freezeReason.textContent = `格上${hud.gazeSources.length}匹（${names}）に見られている！全員の視線が外れるまで動けない`;
    } else {
      freezeReason.textContent = `格上（${names}）の視界内！目をそらすか遮蔽物の裏に外れるまで動けない`;
    }
  } else {
    freezeBanner.classList.add('hidden');
  }

  // Hold progress gauge
  if (hud.holdAction !== 'none' && hud.holdProgress > 0 && hud.phase === 'playing') {
    holdGauge.classList.remove('hidden');
    holdLabel.textContent = hud.holdAction === 'drink' ? '給水中...（長押し）' : 'マーキング中...（長押し）';
    holdFill.style.width = `${Math.min(100, hud.holdProgress * 100)}%`;
  } else {
    holdGauge.classList.add('hidden');
  }

  // Touch action button dynamic mode
  touchActionLabel.textContent = hud.nearFountain ? '給水' : 'マーキング';
  touchActionBtn.classList.toggle('drink-mode', hud.nearFountain);
  touchSniffBtn.classList.toggle('ready', hud.nearFootprint);

  // Toast
  if (hud.toastMessage && hud.phase === 'playing') {
    toastEl.classList.remove('hidden', 'toast-good', 'toast-warn', 'toast-danger');
    toastEl.textContent = hud.toastMessage;
    if (hud.toastType !== 'info') {
      toastEl.classList.add(`toast-${hud.toastType}`);
    }
  } else {
    toastEl.classList.add('hidden');
  }

  // Pause reason
  if (hud.phase === 'paused') {
    pauseReasonEl.textContent = hud.pauseReason || '一時停止中';
  }

  // Result screen
  if (hud.phase === 'result') {
    resultBadge.textContent = hud.won ? 'VICTORY' : 'DEFEAT';
    resultBadge.className = `result-badge ${hud.won ? 'win' : 'lose'}`;
    resultTitle.textContent = hud.won ? '勝利！公園の縄張りを制した！' : '惜敗… 縄張り40%に届かず';
    resultDesc.textContent = hud.won
      ? `終了時の縄張りは ${hud.playerTerritoryPct.toFixed(1)}%（目標 40.0% 以上達成）！`
      : `終了時の縄張りは ${hud.playerTerritoryPct.toFixed(1)}%（目標 40.0% まであと ${(40 - hud.playerTerritoryPct).toFixed(1)}%）`;
    resPlayerPct.textContent = `${hud.playerTerritoryPct.toFixed(1)}%`;
    resMarks.textContent = `${hud.stats.playerMarks}回`;
    resStolen.textContent = `${hud.stats.stolenHigherMarks}回`;
    resSupport.textContent = `${hud.stats.refills}回 / ${hud.stats.sniffs}回`;
    resFreeze.textContent = `${hud.stats.freezeCount}回 / ${hud.stats.freezeTotalSeconds.toFixed(1)}秒`;

    rivalBreakdown.innerHTML = [
      `<span class="rival-pill">マメ Lv1: ${hud.rivalTerritoryPcts.mame.toFixed(1)}%</span>`,
      `<span class="rival-pill">ハナ Lv2: ${hud.rivalTerritoryPcts.hana.toFixed(1)}%</span>`,
      `<span class="rival-pill">クロ Lv3: ${hud.rivalTerritoryPcts.kuro.toFixed(1)}%</span>`,
      `<span class="rival-pill">ボス・ゴン Lv4: ${hud.rivalTerritoryPcts.gon.toFixed(1)}%</span>`,
    ].join('');
  }
}

// Main animation loop
let lastTime = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (engine.phase === 'playing') {
    engine.step(dt, gatherInput());
  }
  renderer.sync(dt);
  renderHud(engine.getHudSnapshot());

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Expose deterministic inspection & E2E verification hook
(window as unknown as Record<string, unknown>).__INURATOON__ = {
  engine,
  getHud: () => engine.getHudSnapshot(),
  setTestInput: (inp: Partial<InputState> | null) => {
    testInputOverride = inp;
  },
  stepFrames: (frames: number, dt = 1 / 60, inp?: Partial<InputState>) => {
    const input: InputState = {
      moveX: inp?.moveX ?? 0,
      moveZ: inp?.moveZ ?? 0,
      holdAction: inp?.holdAction ?? false,
      sniffPressed: inp?.sniffPressed ?? false,
    };
    for (let i = 0; i < frames; i++) {
      engine.step(dt, i === 0 ? input : { ...input, sniffPressed: false });
    }
    renderer.sync(dt);
    renderHud(engine.getHudSnapshot());
    return engine.getHudSnapshot();
  },
  syncNow: () => {
    renderer.sync(0.016);
    renderHud(engine.getHudSnapshot());
  },
};
