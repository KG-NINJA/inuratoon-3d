import * as THREE from 'three';
import { GameEngine } from './engine';
import {
  CELL_SIZE,
  GRID_DIM,
  HALF_PARK,
  OWNER_COLORS,
  PARK_SIZE,
  SUBCELL_SIZE,
  TERRITORY_RES,
} from './map';
import { RivalDog } from './types';
import { castVisionRay } from './vision';

interface DogVisual {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  legs: THREE.Mesh[];
  tail: THREE.Mesh;
  labelSprite: THREE.Sprite;
  alertSprite?: THREE.Sprite;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

function makeTextSprite(
  text: string,
  bgColor: string,
  borderColor: string,
  textColor = '#ffffff',
  width = 256,
  height = 64
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, width, height);
  const r = 16;
  ctx.fillStyle = bgColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(6, 6, width - 12, height - 12, r);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.font = 'bold 28px "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, height / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(width / 82, height / 82, 1);
  sprite.renderOrder = 20;
  return sprite;
}

export class ParkRenderer {
  private readonly engine: GameEngine;
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly territoryCanvas: HTMLCanvasElement;
  private readonly territoryCtx: CanvasRenderingContext2D;
  private readonly territoryTexture: THREE.CanvasTexture;

  private playerVis!: DogVisual;
  private rivalVisMap = new Map<string, DogVisual>();
  private koroVis!: DogVisual;

  private visionMeshes = new Map<
    string,
    { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial }
  >();
  private gazeBeams = new Map<string, THREE.Line>();
  private footprintMeshes = new Map<number, THREE.Group>();
  private fountainWaters: THREE.Mesh[] = [];

  private playerHoldRing!: THREE.Mesh;
  private playerBoostRing!: THREE.Mesh;
  private playerFreezeRing!: THREE.Mesh;

  private particles: Particle[] = [];
  private readonly particleGeo = new THREE.DodecahedronGeometry(0.12, 0);

  private readonly camTarget = new THREE.Vector3();

  constructor(engine: GameEngine, container: HTMLElement) {
    this.engine = engine;
    this.container = container;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // Evening sunset sky tint & soft warm fog
    this.scene.background = new THREE.Color(0xe68b5a);
    this.scene.fog = new THREE.Fog(0xe68b5a, 34, 72);

    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(46, aspect, 0.5, 130);

    // Territory dynamic texture
    this.territoryCanvas = document.createElement('canvas');
    this.territoryCanvas.width = 512;
    this.territoryCanvas.height = 512;
    this.territoryCtx = this.territoryCanvas.getContext('2d')!;
    this.territoryTexture = new THREE.CanvasTexture(this.territoryCanvas);
    this.territoryTexture.minFilter = THREE.LinearFilter;
    this.territoryTexture.magFilter = THREE.LinearFilter;

    this.setupLights();
    this.buildParkEnvironment();
    this.buildDogVisuals();
    this.buildPlayerRings();
    this.buildVisionCones();

    this.camTarget.set(engine.player.x, 0, engine.player.z);
    this.sync(0.016);
  }

  public resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private setupLights(): void {
    // Evening golden-hour hemisphere light
    const hemi = new THREE.HemisphereLight(0xffd7a8, 0x45506b, 0.85);
    this.scene.add(hemi);

    // Low golden evening sun casting warm long shadows
    const sun = new THREE.DirectionalLight(0xffa95e, 1.55);
    sun.position.set(-22, 24, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 80;
    const d = 28;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.001;
    this.scene.add(sun);

    // Subtle cool twilight fill from opposite side
    const rim = new THREE.DirectionalLight(0x90a8ff, 0.35);
    rim.position.set(18, 12, -18);
    this.scene.add(rim);
  }

  private buildGroundTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    // Base warm evening grass
    ctx.fillStyle = '#5c7c40';
    ctx.fillRect(0, 0, size, size);

    // Subtle grass mottling
    for (let i = 0; i < 650; i++) {
      const gx = (i * 73) % size;
      const gy = (i * 137) % size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(110, 145, 70, 0.25)' : 'rgba(65, 95, 45, 0.22)';
      ctx.fillRect(gx, gy, 10, 10);
    }

    // Paint dirt animal trails ('t' and 'S') onto the park ground
    const cellPx = size / GRID_DIM;
    for (let row = 0; row < GRID_DIM; row++) {
      const line = this.engine.map.rawGrid[row];
      for (let col = 0; col < GRID_DIM; col++) {
        const ch = line[col];
        if (ch === 't' || ch === 'S') {
          ctx.fillStyle = '#9b8359';
          ctx.beginPath();
          ctx.roundRect(
            col * cellPx + 2,
            row * cellPx + 2,
            cellPx - 4,
            cellPx - 4,
            6
          );
          ctx.fill();
          ctx.fillStyle = 'rgba(176, 151, 108, 0.45)';
          ctx.fillRect(col * cellPx + 5, row * cellPx + 5, cellPx - 10, cellPx - 10);
        } else if (ch === 'W') {
          ctx.fillStyle = '#9aa5b1';
          ctx.beginPath();
          ctx.arc(
            (col + 0.5) * cellPx,
            (row + 0.5) * cellPx,
            cellPx * 0.72,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildParkEnvironment(): void {
    // Outer park grass skirt so edges never look like a floating void
    const outerGround = new THREE.Mesh(
      new THREE.PlaneGeometry(130, 130),
      new THREE.MeshStandardMaterial({ color: 0x486234, roughness: 0.95 })
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.05;
    outerGround.receiveShadow = true;
    this.scene.add(outerGround);

    // Main playable park ground
    const groundTex = this.buildGroundTexture();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(PARK_SIZE, PARK_SIZE),
      new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.92 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Live territory overlay plane
    const territoryPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(PARK_SIZE, PARK_SIZE),
      new THREE.MeshBasicMaterial({
        map: this.territoryTexture,
        transparent: true,
        depthWrite: false,
        opacity: 0.78,
      })
    );
    territoryPlane.rotation.x = -Math.PI / 2;
    territoryPlane.position.y = 0.03;
    territoryPlane.renderOrder = 2;
    this.scene.add(territoryPlane);

    // Hedges (生け垣) — low-poly faceted bushes + stone curb base
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x7c7468, roughness: 0.9, flatShading: true });
    const bushMat1 = new THREE.MeshStandardMaterial({ color: 0x2f5d3a, roughness: 0.85, flatShading: true });
    const bushMat2 = new THREE.MeshStandardMaterial({ color: 0x3b7146, roughness: 0.85, flatShading: true });
    const curbGeo = new THREE.BoxGeometry(CELL_SIZE * 0.98, 0.24, CELL_SIZE * 0.98);
    const bushGeo = new THREE.BoxGeometry(CELL_SIZE * 0.92, 1.25, CELL_SIZE * 0.92);
    const puffGeo = new THREE.DodecahedronGeometry(0.65, 0);

    this.engine.map.hedges.forEach((h, idx) => {
      const cx = (h.minX + h.maxX) / 2;
      const cz = (h.minZ + h.maxZ) / 2;

      const curb = new THREE.Mesh(curbGeo, curbMat);
      curb.position.set(cx, 0.12, cz);
      curb.receiveShadow = true;
      curb.castShadow = true;
      this.scene.add(curb);

      const bush = new THREE.Mesh(bushGeo, idx % 2 === 0 ? bushMat1 : bushMat2);
      bush.position.set(cx, 0.84, cz);
      bush.castShadow = true;
      bush.receiveShadow = true;
      this.scene.add(bush);

      // Low-poly foliage crown puff for organic park feel
      const puff = new THREE.Mesh(puffGeo, idx % 3 === 0 ? bushMat2 : bushMat1);
      puff.position.set(
        cx + (((idx * 17) % 5) - 2) * 0.12,
        1.52 + ((idx % 3) * 0.08),
        cz + (((idx * 23) % 5) - 2) * 0.12
      );
      puff.rotation.set(idx * 0.4, idx * 0.7, 0);
      puff.scale.set(1.05, 0.62, 1.05);
      puff.castShadow = true;
      this.scene.add(puff);
    });

    // 2 Water Fountains (水飲み場)
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb0b8c1, roughness: 0.75, flatShading: true });
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.35,
      roughness: 0.2,
    });

    for (const f of this.engine.map.fountains) {
      const group = new THREE.Group();
      group.position.set(f.x, 0, f.z);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.35, 8), stoneMat);
      base.position.y = 0.175;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 0.72, 7), stoneMat);
      pillar.position.y = 0.62;
      pillar.castShadow = true;
      group.add(pillar);

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.44, 0.28, 8), stoneMat);
      bowl.position.y = 1.02;
      bowl.castShadow = true;
      group.add(bowl);

      const waterDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.08, 8), waterMat);
      waterDisc.position.y = 1.14;
      group.add(waterDisc);
      this.fountainWaters.push(waterDisc);

      // Drink interaction zone ring
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(f.drinkRadius - 0.12, f.drinkRadius, 32),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      group.add(ring);

      const label = makeTextSprite('水飲み場', 'rgba(14, 116, 144, 0.88)', '#7dd3fc', '#ffffff', 200, 56);
      label.position.set(0, 2.25, 0);
      group.add(label);

      this.scene.add(group);
    }

    // Evening park streetlamps & low-poly trees around the outer perimeter
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.6 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, flatShading: true });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x3e6b35, flatShading: true });
    const autumnCrownMat = new THREE.MeshStandardMaterial({ color: 0xb85d2b, flatShading: true });

    const lampPositions = [
      [-HALF_PARK - 1.2, -12],
      [-HALF_PARK - 1.2, 12],
      [HALF_PARK + 1.2, -12],
      [HALF_PARK + 1.2, 12],
      [-12, -HALF_PARK - 1.2],
      [12, -HALF_PARK - 1.2],
      [-12, HALF_PARK + 1.2],
      [12, HALF_PARK + 1.2],
    ];
    for (const [lx, lz] of lampPositions) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 3.8, 6), poleMat);
      pole.position.set(lx, 1.9, lz);
      pole.castShadow = true;
      this.scene.add(pole);

      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), glowMat);
      lantern.position.set(lx, 3.95, lz);
      this.scene.add(lantern);
    }

    // Perimeter low-poly trees
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      const tx = Math.cos(angle) * (HALF_PARK + 5.5 + (i % 3) * 1.8);
      const tz = Math.sin(angle) * (HALF_PARK + 5.5 + ((i + 1) % 3) * 1.8);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6), trunkMat);
      trunk.position.set(tx, 1.1, tz);
      this.scene.add(trunk);

      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(1.7, 3.4, 7),
        i % 3 === 0 ? autumnCrownMat : crownMat
      );
      crown.position.set(tx, 3.4, tz);
      this.scene.add(crown);
    }
  }

  private createDogMesh(
    furColor: number,
    collarColor: string,
    earStyle: 'pointed' | 'floppy' | 'tall' | 'broad',
    scale: number,
    labelText: string,
    labelBg: string,
    labelBorder: string
  ): DogVisual {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    bodyGroup.scale.setScalar(scale);
    root.add(bodyGroup);

    const furMat = new THREE.MeshStandardMaterial({ color: furColor, roughness: 0.78, flatShading: true });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0xf7efe3, roughness: 0.85, flatShading: true });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1f, roughness: 0.4 });
    const collarMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(collarColor),
      emissive: new THREE.Color(collarColor),
      emissiveIntensity: 0.25,
      roughness: 0.4,
    });

    // Body (+X is forward)
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.52, 0.54), furMat);
    torso.position.set(0, 0.56, 0);
    torso.castShadow = true;
    bodyGroup.add(torso);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.44), bellyMat);
    chest.position.set(0.36, 0.5, 0);
    bodyGroup.add(chest);

    // Collar
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 0.58), collarMat);
    collar.position.set(0.42, 0.62, 0);
    bodyGroup.add(collar);

    // Head
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.46, 0.48), furMat);
    head.position.set(0.64, 0.92, 0);
    head.castShadow = true;
    bodyGroup.add(head);

    // Snout
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.26), bellyMat);
    snout.position.set(0.96, 0.84, 0);
    bodyGroup.add(snout);

    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.12), darkMat);
    nose.position.set(1.1, 0.9, 0);
    bodyGroup.add(nose);

    // Eyes
    const eyeGeo = new THREE.BoxGeometry(0.07, 0.09, 0.07);
    const leftEye = new THREE.Mesh(eyeGeo, darkMat);
    leftEye.position.set(0.88, 1.0, -0.15);
    const rightEye = new THREE.Mesh(eyeGeo, darkMat);
    rightEye.position.set(0.88, 1.0, 0.15);
    bodyGroup.add(leftEye, rightEye);

    // Ears
    const earGeo =
      earStyle === 'tall'
        ? new THREE.ConeGeometry(0.11, 0.36, 4)
        : earStyle === 'broad'
          ? new THREE.BoxGeometry(0.18, 0.24, 0.16)
          : earStyle === 'floppy'
            ? new THREE.BoxGeometry(0.16, 0.32, 0.1)
            : new THREE.ConeGeometry(0.1, 0.26, 4);

    const earY = earStyle === 'floppy' ? 0.95 : 1.24;
    const earZ = earStyle === 'floppy' ? 0.28 : 0.16;
    const leftEar = new THREE.Mesh(earGeo, furMat);
    leftEar.position.set(0.56, earY, -earZ);
    const rightEar = new THREE.Mesh(earGeo, furMat);
    rightEar.position.set(0.56, earY, earZ);
    if (earStyle === 'floppy') {
      leftEar.rotation.x = 0.3;
      rightEar.rotation.x = -0.3;
    }
    bodyGroup.add(leftEar, rightEar);

    // Tail
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.14), furMat);
    tail.position.set(-0.62, 0.84, 0);
    tail.rotation.z = 0.55;
    bodyGroup.add(tail);

    // 4 Legs
    const legGeo = new THREE.BoxGeometry(0.16, 0.42, 0.16);
    const legOffsets: [number, number][] = [
      [0.34, -0.18],
      [0.34, 0.18],
      [-0.34, -0.18],
      [-0.34, 0.18],
    ];
    const legs: THREE.Mesh[] = [];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(legGeo, furMat);
      leg.position.set(lx, 0.21, lz);
      leg.castShadow = true;
      bodyGroup.add(leg);
      legs.push(leg);
    }

    const labelSprite = makeTextSprite(labelText, labelBg, labelBorder);
    labelSprite.position.set(0, 1.85 * scale + 0.45, 0);
    root.add(labelSprite);

    this.scene.add(root);
    return { root, bodyGroup, legs, tail, labelSprite };
  }

  private buildDogVisuals(): void {
    // Player dog: Pochi Lv2
    this.playerVis = this.createDogMesh(
      0xe6a145,
      this.engine.player.color,
      'pointed',
      1.0,
      'ポチ Lv2',
      'rgba(180, 83, 9, 0.9)',
      '#fde68a'
    );

    // 4 Rivals
    for (const r of this.engine.rivals) {
      const isHigher = r.level > this.engine.player.level;
      const bg = isHigher ? 'rgba(127, 29, 29, 0.92)' : 'rgba(30, 41, 59, 0.88)';
      const border = isHigher ? '#f87171' : r.color;
      const vis = this.createDogMesh(
        r.furColor,
        r.color,
        r.earStyle,
        r.scale,
        `${r.name} Lv${r.level}`,
        bg,
        border
      );

      if (isHigher) {
        const alertSprite = makeTextSprite(
          '！？ 縄張り異変！',
          'rgba(220, 38, 38, 0.95)',
          '#fef08a',
          '#ffffff',
          300,
          64
        );
        alertSprite.position.set(0, 1.85 * r.scale + 1.15, 0);
        alertSprite.visible = false;
        vis.root.add(alertSprite);
        vis.alertSprite = alertSprite;
      }

      this.rivalVisMap.set(r.id, vis);
    }

    // Ally Koro
    this.koroVis = this.createDogMesh(
      0xf6f1e3,
      '#a8ff78',
      'floppy',
      0.92,
      'コロ (味方)',
      'rgba(22, 101, 52, 0.9)',
      '#bbf7d0'
    );
  }

  private buildPlayerRings(): void {
    // Hold progress ring
    this.playerHoldRing = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1.05, 32),
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    this.playerHoldRing.rotation.x = -Math.PI / 2;
    this.playerHoldRing.position.y = 0.08;
    this.playerHoldRing.visible = false;
    this.scene.add(this.playerHoldRing);

    // Koro speed boost ring
    this.playerBoostRing = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.15, 28),
      new THREE.MeshBasicMaterial({
        color: 0xa8ff78,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    this.playerBoostRing.rotation.x = -Math.PI / 2;
    this.playerBoostRing.position.y = 0.07;
    this.playerBoostRing.visible = false;
    this.scene.add(this.playerBoostRing);

    // Freeze warning ring
    this.playerFreezeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.25, 28),
      new THREE.MeshBasicMaterial({
        color: 0xff2a44,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    this.playerFreezeRing.rotation.x = -Math.PI / 2;
    this.playerFreezeRing.position.y = 0.09;
    this.playerFreezeRing.visible = false;
    this.scene.add(this.playerFreezeRing);
  }

  private buildVisionCones(): void {
    const rayCount = 28;
    for (const r of this.engine.rivals) {
      if (r.level <= this.engine.player.level) continue;

      const geo = new THREE.BufferGeometry();
      const positions = new Float32Array((rayCount + 2) * 3);
      const indices: number[] = [];
      for (let i = 1; i <= rayCount; i++) {
        indices.push(0, i, i + 1);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setIndex(indices);

      const mat = new THREE.MeshBasicMaterial({
        color: 0xff5a5f,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0.08;
      mesh.renderOrder = 4;
      this.scene.add(mesh);
      this.visionMeshes.set(r.id, { mesh, geo, mat });

      // Gaze laser beam when actively spotting player
      const beamGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 1, 0),
      ]);
      const beamMat = new THREE.LineBasicMaterial({
        color: 0xff2244,
        linewidth: 3,
        transparent: true,
        opacity: 0.95,
      });
      const line = new THREE.Line(beamGeo, beamMat);
      line.visible = false;
      line.renderOrder = 15;
      this.scene.add(line);
      this.gazeBeams.set(r.id, line);
    }
  }

  private updateVisionCone(r: RivalDog): void {
    const entry = this.visionMeshes.get(r.id);
    if (!entry) return;

    const rayCount = 28;
    const posAttr = entry.geo.getAttribute('position') as THREE.BufferAttribute;
    posAttr.setXYZ(0, r.x, 0, r.z);

    for (let i = 0; i <= rayCount; i++) {
      const frac = i / rayCount;
      const angle = r.facing - r.visionHalfAngle + frac * (r.visionHalfAngle * 2);
      const dist = castVisionRay(r.x, r.z, angle, r.visionRange, this.engine.map.hedges);
      posAttr.setXYZ(i + 1, r.x + Math.cos(angle) * dist, 0, r.z + Math.sin(angle) * dist);
    }
    posAttr.needsUpdate = true;
    entry.geo.computeBoundingSphere();

    if (r.seeingPlayer) {
      entry.mat.color.setHex(0xff1e38);
      entry.mat.opacity = 0.52;
    } else {
      entry.mat.color.setHex(0xff7b54);
      entry.mat.opacity = 0.25;
    }

    const beam = this.gazeBeams.get(r.id);
    if (beam) {
      beam.visible = r.seeingPlayer;
      if (r.seeingPlayer) {
        const bPos = beam.geometry.getAttribute('position') as THREE.BufferAttribute;
        bPos.setXYZ(0, r.x, 1.0 * r.scale, r.z);
        bPos.setXYZ(1, this.engine.player.x, 0.95, this.engine.player.z);
        bPos.needsUpdate = true;
      }
    }
  }

  private updateTerritoryTexture(): void {
    if (!this.engine.territory.dirty) return;
    this.engine.territory.dirty = false;

    const ctx = this.territoryCtx;
    const w = this.territoryCanvas.width;
    const h = this.territoryCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const cellW = w / TERRITORY_RES;
    const cellH = h / TERRITORY_RES;
    const owners = this.engine.territory.owners;

    for (let gz = 0; gz < TERRITORY_RES; gz++) {
      for (let gx = 0; gx < TERRITORY_RES; gx++) {
        const owner = owners[gz * TERRITORY_RES + gx];
        if (owner === 0) continue;
        ctx.fillStyle = OWNER_COLORS[owner];
        ctx.fillRect(
          gx * cellW - 0.5,
          gz * cellH - 0.5,
          cellW + 1.1,
          cellH + 1.1
        );
      }
    }

    this.territoryTexture.needsUpdate = true;
  }

  private syncFootprints(time: number): void {
    const activeIds = new Set<number>();
    for (const fp of this.engine.footprints) {
      activeIds.add(fp.id);
      let group = this.footprintMeshes.get(fp.id);
      if (!group) {
        group = new THREE.Group();
        const padMat = new THREE.MeshBasicMaterial({
          color: 0xa8ff78,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const mainPad = new THREE.Mesh(new THREE.CircleGeometry(0.28, 10), padMat);
        mainPad.rotation.x = -Math.PI / 2;
        group.add(mainPad);

        const toeOffsets: [number, number][] = [
          [0.32, -0.18],
          [0.38, 0],
          [0.32, 0.18],
        ];
        for (const [tx, tz] of toeOffsets) {
          const toe = new THREE.Mesh(new THREE.CircleGeometry(0.11, 8), padMat);
          toe.rotation.x = -Math.PI / 2;
          toe.position.set(tx, 0, tz);
          group.add(toe);
        }

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.5, 0.62, 16),
          new THREE.MeshBasicMaterial({
            color: 0xa8ff78,
            transparent: true,
            opacity: 0.6,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        group.add(ring);

        group.position.set(fp.x, 0.055, fp.z);
        group.rotation.y = -fp.angle;
        this.scene.add(group);
        this.footprintMeshes.set(fp.id, group);
      }

      // Visual state: unused glows and pulses, used dims to grey
      const pulse = fp.used ? 0.85 : 0.95 + Math.sin(time * 5 + fp.id) * 0.12;
      group.scale.setScalar(pulse);
      group.children.forEach((child) => {
        const mesh = child as THREE.Mesh;
        const mat = mesh.material as THREE.MeshBasicMaterial;
        if (fp.used) {
          mat.color.setHex(0x9ca3af);
          mat.opacity = 0.28;
        } else {
          mat.color.setHex(0xa8ff78);
          mat.opacity = 0.85;
        }
      });
    }

    // Cleanup removed footprints
    for (const [id, mesh] of this.footprintMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.footprintMeshes.delete(id);
      }
    }
  }

  private spawnParticles(dt: number): void {
    while (this.engine.particleEvents.length > 0) {
      const ev = this.engine.particleEvents.shift()!;
      const count = ev.type === 'drink' ? 12 : 10;
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(ev.color) });
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
        const speed = 1.6 + Math.random() * 2.6;
        const mesh = new THREE.Mesh(this.particleGeo, mat);
        mesh.position.set(ev.x, 0.6, ev.z);
        this.scene.add(mesh);
        this.particles.push({
          mesh,
          vx: Math.cos(angle) * speed,
          vy: 2.5 + Math.random() * 2.2,
          vz: Math.sin(angle) * speed,
          life: 0.55 + Math.random() * 0.25,
          maxLife: 0.8,
        });
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 9.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.08, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(Math.max(0.1, p.life / p.maxLife));
    }
  }

  private animateDog(
    vis: DogVisual,
    x: number,
    z: number,
    facing: number,
    walkCycle: number,
    isMoving: boolean,
    isMarking: boolean,
    isFrozen: boolean,
    time: number
  ): void {
    const jitterX = isFrozen ? Math.sin(time * 48) * 0.045 : 0;
    const jitterZ = isFrozen ? Math.cos(time * 42) * 0.045 : 0;
    vis.root.position.set(x + jitterX, 0, z + jitterZ);
    vis.bodyGroup.rotation.y = -facing;
    vis.bodyGroup.position.y = isFrozen ? -0.06 : isMoving ? Math.abs(Math.sin(walkCycle)) * 0.07 : 0;

    // Leg trot animation
    const swing = isMoving && !isFrozen ? Math.sin(walkCycle) * 0.45 : 0;
    vis.legs[0].rotation.z = swing;
    vis.legs[1].rotation.z = -swing;
    vis.legs[2].rotation.z = -swing;
    vis.legs[3].rotation.z = swing;

    // Cute hind-leg lift when marking
    if (isMarking && !isFrozen) {
      vis.legs[3].rotation.x = -0.85;
      vis.legs[3].position.y = 0.34;
    } else {
      vis.legs[3].rotation.x = 0;
      vis.legs[3].position.y = 0.21;
    }

    // Tail wag
    vis.tail.rotation.y = isFrozen ? 0 : Math.sin(time * (isMoving ? 14 : 7)) * 0.35;
  }

  public sync(dt: number): void {
    const time = this.engine.elapsedTime;
    const p = this.engine.player;

    this.updateTerritoryTexture();

    // Animate player
    this.animateDog(
      this.playerVis,
      p.x,
      p.z,
      p.facing,
      p.walkCycle,
      p.isMoving,
      p.holdAction === 'mark' || p.markAnimTimer > 0,
      p.isFrozen,
      time
    );

    // Player ground rings
    this.playerHoldRing.visible = p.holdAction !== 'none' && p.holdProgress > 0;
    if (this.playerHoldRing.visible) {
      this.playerHoldRing.position.set(p.x, 0.09, p.z);
      const s = 0.65 + p.holdProgress * 0.9;
      this.playerHoldRing.scale.setScalar(s);
      (this.playerHoldRing.material as THREE.MeshBasicMaterial).color.setHex(
        p.holdAction === 'drink' ? 0x38bdf8 : 0xffb703
      );
    }

    this.playerBoostRing.visible = p.speedBoostTimer > 0;
    if (this.playerBoostRing.visible) {
      this.playerBoostRing.position.set(p.x, 0.075, p.z);
      this.playerBoostRing.scale.setScalar(1.0 + Math.sin(time * 12) * 0.12);
    }

    this.playerFreezeRing.visible = p.isFrozen;
    if (this.playerFreezeRing.visible) {
      this.playerFreezeRing.position.set(p.x, 0.095, p.z);
      this.playerFreezeRing.scale.setScalar(1.05 + Math.sin(time * 18) * 0.1);
    }

    // Animate rivals + occluded vision cones
    for (const r of this.engine.rivals) {
      const vis = this.rivalVisMap.get(r.id);
      if (!vis) continue;
      this.animateDog(
        vis,
        r.x,
        r.z,
        r.facing,
        r.walkCycle,
        r.state === 'patrol' || r.state === 'flee',
        r.state === 'marking',
        false,
        time
      );
      if (vis.alertSprite) {
        vis.alertSprite.visible = r.alertPopupTimer > 0;
      }
      if (r.level > p.level) {
        this.updateVisionCone(r);
      }
    }

    // Animate ally Koro
    this.animateDog(
      this.koroVis,
      this.engine.koro.x,
      this.engine.koro.z,
      this.engine.koro.facing,
      this.engine.koro.walkCycle,
      true,
      false,
      false,
      time
    );

    // Animate water fountain shimmer
    for (let i = 0; i < this.fountainWaters.length; i++) {
      this.fountainWaters[i].position.y = 1.14 + Math.sin(time * 4 + i) * 0.025;
    }

    this.syncFootprints(time);
    this.spawnParticles(dt);

    // Smooth oblique top-down camera follow
    const desiredX = p.x * 0.88;
    const desiredZ = p.z * 0.88;
    const lerp = Math.min(1, dt * 6.5);
    this.camTarget.x += (desiredX - this.camTarget.x) * lerp;
    this.camTarget.z += (desiredZ - this.camTarget.z) * lerp;

    // Oblique top-down angle (~53 deg elevation)
    this.camera.position.set(this.camTarget.x, 19.5, this.camTarget.z + 14.5);
    this.camera.lookAt(this.camTarget.x, 0.2, this.camTarget.z - 0.5);

    this.renderer.render(this.scene, this.camera);
  }
}
