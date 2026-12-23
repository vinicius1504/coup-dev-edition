import * as THREE from 'three';
import { CHARACTERS } from '@/engine/constants';
import type { Character, GameEvent, GameView, PlayerId } from '@/engine/types';
import { SPRITES, SPRITE_SIZE } from '../sprites';
import { Voxels, characterVoxels, monitorVoxels, rackVoxels, tableVoxels } from './voxel';

/**
 * Mesa em 3D com voxels. Bots são monitores com rosto, as cartas e fichas
 * ficam sobre a mesa e, quando alguém alega um personagem, ele aparece em
 * holograma voxel. Nomes, tokens e balões são HTML posicionado por cima
 * (via `setAnchor`), para o texto continuar legível.
 */

export interface TableSceneData {
  view: GameView;
  thinking: PlayerId | null;
  targets: PlayerId[];
}

export interface TableScene {
  update: (d: TableSceneData) => void;
  events: (events: GameEvent[]) => void;
  /** Elemento HTML que segue um ponto da cena: id de jogador, 'treasury' ou 'hand'. */
  setAnchor: (key: string, el: HTMLElement | null) => void;
  dispose: () => void;
}

interface Options {
  onPick: (id: PlayerId) => void;
  reducedMotion: boolean;
}

const TABLE_VOX = 24;
const VOX = 0.2;
const MONITOR_R = 4.25;
/** Distância do centro até as cartas de cada jogador. */
const CARD_R = 3.0;
const CARD_W = 0.62;
const CARD_D = 0.86;
const CARD_T = 0.03;
const ACCENTS = ['#39ff14', '#4fc3f7', '#ff5c8a', '#f5c542', '#b388ff', '#ff8a50'];

type Face = 'idle' | 'think' | 'talk' | 'shock' | 'sad' | 'dead' | 'win';
type HoloKind = 'claim' | 'proved' | 'lost';

interface CardObj {
  key: string;
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  top: THREE.MeshLambertMaterial;
  faceUp: boolean;
  /** Animação atual: virar (flip) ou cair na mesa (drop). */
  anim: { kind: 'flip' | 'drop'; start: number; from: number; to: number } | null;
}

interface Holo {
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
  ring: THREE.Mesh;
  kind: HoloKind;
  start: number;
}

interface Seat {
  id: PlayerId;
  human: boolean;
  theta: number;
  radial: THREE.Vector3;
  /** Direção "da esquerda para a direita" de quem olha para o assento a partir do centro. */
  side: THREE.Vector3;
  accent: string;
  monitor?: THREE.Group;
  body?: THREE.Group;
  screen?: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; drawn: string };
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  cards: Map<string, CardObj>;
  chips: THREE.Group;
  chipCount: number;
  face: { state: Face; until: number };
  blinkAt: number;
  shakeUntil: number;
  holo: Holo | null;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function pixelTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function drawCardFront(g: CanvasRenderingContext2D, c: Character, dead: boolean): void {
  const def = CHARACTERS[c];
  g.fillStyle = '#0f141c';
  g.fillRect(0, 0, 96, 132);
  g.fillStyle = def.color;
  g.fillRect(0, 0, 96, 4);
  g.fillRect(0, 128, 96, 4);
  g.fillRect(0, 0, 4, 132);
  g.fillRect(92, 0, 4, 132);
  g.globalAlpha = 0.18;
  g.fillRect(4, 4, 88, 88);
  g.globalAlpha = 1;
  const sp = SPRITES[c];
  sp.rows.forEach((row, y) => {
    for (let x = 0; x < SPRITE_SIZE; x++) {
      const col = sp.palette[row[x] ?? '.'];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(16 + x * 4, 18 + y * 4, 4, 4);
    }
  });
  g.fillStyle = def.color;
  g.font = 'bold 13px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(def.name, 48, 110);
  if (dead) {
    const img = g.getImageData(0, 0, 96, 132);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = (d[i]! * 0.3 + d[i + 1]! * 0.59 + d[i + 2]! * 0.11) * 0.55;
      d[i] = d[i + 1] = d[i + 2] = l;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = '#ff4d6d';
    g.font = 'bold 12px monospace';
    g.fillText('[REVELADA]', 48, 124);
  }
}

function drawCardBack(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#0f141c';
  g.fillRect(0, 0, 96, 132);
  g.strokeStyle = '#2b3648';
  g.lineWidth = 4;
  g.strokeRect(2, 2, 92, 128);
  g.fillStyle = '#16301c';
  for (let y = 12; y < 124; y += 8) g.fillRect(8, y, 80, 1);
  g.fillStyle = '#39ff14';
  g.font = 'bold 24px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('</>', 48, 66);
}

function drawFace(g: CanvasRenderingContext2D, face: Face, accent: string, tick: number, blink: boolean): void {
  g.fillStyle = face === 'dead' ? '#1f4fd1' : '#05080d';
  g.fillRect(0, 0, 32, 24);
  const r = (x: number, y: number, w: number, h: number) => g.fillRect(x, y, w, h);
  g.fillStyle = face === 'dead' ? '#ffffff' : accent;
  switch (face) {
    case 'dead':
      r(5, 5, 2, 2);
      r(5, 10, 2, 2);
      r(11, 4, 1, 1);
      r(10, 5, 1, 7);
      r(11, 12, 1, 1);
      r(15, 6, 12, 1);
      r(15, 9, 9, 1);
      r(4, 17, 24, 1);
      r(4, 20, 16, 1);
      break;
    case 'think':
      r(8, 5, 4, 3);
      r(20, 5, 4, 3);
      for (let i = 0; i <= tick % 4; i++) r(11 + i * 3, 16, 2, 2);
      break;
    case 'talk':
      r(8, 7, 4, 4);
      r(20, 7, 4, 4);
      if (tick % 2) r(13, 15, 6, 4);
      else r(13, 16, 6, 2);
      break;
    case 'shock':
      r(7, 4, 6, 6);
      r(19, 4, 6, 6);
      g.fillStyle = '#05080d';
      r(9, 6, 2, 2);
      r(21, 6, 2, 2);
      g.fillStyle = accent;
      r(14, 14, 4, 6);
      g.fillStyle = '#05080d';
      r(15, 15, 2, 4);
      break;
    case 'sad':
      r(7, 5, 2, 1);
      r(9, 6, 2, 1);
      r(23, 5, 2, 1);
      r(21, 6, 2, 1);
      r(8, 9, 4, 2);
      r(20, 9, 4, 2);
      r(12, 17, 8, 1);
      r(11, 18, 1, 2);
      r(20, 18, 1, 2);
      break;
    case 'win':
      for (const ox of [8, 20]) {
        r(ox, 9, 1, 1);
        r(ox + 1, 8, 1, 1);
        r(ox + 2, 7, 1, 1);
        r(ox + 3, 8, 1, 1);
        r(ox + 4, 9, 1, 1);
      }
      r(10, 14, 1, 2);
      r(11, 16, 10, 1);
      r(21, 14, 1, 2);
      break;
    default:
      if (blink) {
        r(8, 9, 4, 1);
        r(20, 9, 4, 1);
      } else {
        r(8, 7, 4, 4);
        r(20, 7, 4, 4);
      }
      r(13, 16, 6, 1);
  }
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 0; y < 24; y += 2) r(0, y, 32, 1);
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export function mountTable(cv: HTMLCanvasElement, host: HTMLElement, { onPick, reducedMotion }: Options): TableScene {
  // resolução cheia, com antialiasing (sem o filtro de pixels grandes)
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#07090d');
  scene.fog = new THREE.Fog('#07090d', 15, 32);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
  const lookAt = new THREE.Vector3(0, 0, 0.2);
  const camBase = new THREE.Vector3(0, 8.4, 9.6);

  scene.add(new THREE.AmbientLight('#7d8cc0', 1.9));
  scene.add(new THREE.HemisphereLight('#a8bcff', '#20140a', 0.9));
  const lamp = new THREE.PointLight('#ffd7a0', 80, 22, 2);
  lamp.position.set(0, 6.4, 0);
  scene.add(lamp);
  const key = new THREE.DirectionalLight('#ffffff', 0.7);
  key.position.set(3, 9, 7);
  scene.add(key);

  // ── materiais e geometrias compartilhados ──
  const voxMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const disposables: { dispose: () => void }[] = [voxMat];
  const keep = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const voxMesh = (v: Voxels, size: number, center = true) => new THREE.Mesh(keep(v.geometry(size, center)), voxMat);

  const textures = new Map<string, THREE.CanvasTexture>();
  const cardTex = (k: string): THREE.CanvasTexture => {
    let t = textures.get(k);
    if (!t) {
      const [c, g] = canvas(96, 132);
      if (k === 'back') drawCardBack(g);
      else drawCardFront(g, k.replace('-d', '') as Character, k.endsWith('-d'));
      t = keep(pixelTexture(c));
      textures.set(k, t);
    }
    return t;
  };
  const cardGeo = keep(new THREE.BoxGeometry(CARD_W, CARD_T, CARD_D));
  const cardSide = keep(new THREE.MeshLambertMaterial({ color: '#1a2230' }));
  const cardBack = keep(new THREE.MeshLambertMaterial({ map: cardTex('back') }));
  const chipGeo = keep(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 10));
  const chipMat = keep(new THREE.MeshLambertMaterial({ color: '#f5c542', emissive: '#3a2a00' }));
  const chipEdge = keep(new THREE.MeshLambertMaterial({ color: '#b8860b' }));
  const ringGeo = keep(new THREE.RingGeometry(0.62, 0.76, 28));
  const dashGeo = keep(new THREE.BoxGeometry(0.07, 0.02, 0.17));
  const holoGeos = new Map<Character, THREE.BufferGeometry>();
  const holoGeo = (c: Character) => {
    let g = holoGeos.get(c);
    if (!g) {
      g = keep(characterVoxels(c).geometry(0.085));
      holoGeos.set(c, g);
    }
    return g;
  };

  // ── cenário ──
  const table = voxMesh(tableVoxels(TABLE_VOX), VOX, false);
  table.position.set(-VOX / 2, 0, -VOX / 2);
  scene.add(table);

  const [fc, fg] = canvas(32, 32);
  fg.fillStyle = '#0b0e14';
  fg.fillRect(0, 0, 32, 32);
  fg.fillStyle = '#121824';
  fg.fillRect(0, 0, 32, 1);
  fg.fillRect(0, 0, 1, 32);
  const floorTex = keep(pixelTexture(fc));
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(30, 30);
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(48, 48)), keep(new THREE.MeshLambertMaterial({ map: floorTex })));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -3.0;
  scene.add(floor);

  const shade = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.35, 0.9, 0.45, 8, 1, true)), keep(new THREE.MeshLambertMaterial({ color: '#232733', side: THREE.DoubleSide, flatShading: true })));
  shade.position.set(0, 6.8, 0);
  const bulb = new THREE.Mesh(keep(new THREE.BoxGeometry(0.3, 0.12, 0.3)), keep(new THREE.MeshBasicMaterial({ color: '#ffe2b0' })));
  bulb.position.set(0, 6.6, 0);
  const cord = new THREE.Mesh(keep(new THREE.BoxGeometry(0.04, 4, 0.04)), keep(new THREE.MeshBasicMaterial({ color: '#111' })));
  cord.position.set(0, 9.0, 0);
  scene.add(shade, bulb, cord);

  // tesouro: rack de servidor com LEDs piscando
  const rack = voxMesh(rackVoxels(), 0.1);
  rack.position.set(1.1, 0, -0.2);
  scene.add(rack);
  const leds: THREE.Mesh[] = [];
  const ledOn = keep(new THREE.MeshBasicMaterial({ color: '#39ff14' }));
  const ledOff = keep(new THREE.MeshBasicMaterial({ color: '#0e3a12' }));
  const ledGeo = keep(new THREE.BoxGeometry(0.05, 0.05, 0.02));
  for (let i = 0; i < 8; i++) {
    const led = new THREE.Mesh(ledGeo, ledOff);
    led.position.set(1.1 + (i % 2 ? 0.13 : -0.13), 0.15 + Math.floor(i / 2) * 0.2, -0.2 + 0.31);
    leds.push(led);
    scene.add(led);
  }

  const deck = new THREE.Group();
  deck.position.set(-1.0, 0, 0.05);
  deck.rotation.y = 0.12;
  scene.add(deck);
  let deckCount = -1;

  const arrows = new THREE.Group();
  scene.add(arrows);
  let arrowKey = '';
  let arrowDefs: { a: THREE.Vector3; b: THREE.Vector3; dashes: THREE.Mesh[] }[] = [];

  // ── assentos ──
  let seats = new Map<PlayerId, Seat>();
  let seatKey = '';
  const anchors = new Map<string, HTMLElement>();
  let data: TableSceneData | null = null;
  const now = () => performance.now();

  const cardPlace = (seat: Seat, j: number, m: number) => {
    const scale = seat.human ? 1.3 : 1;
    const gap = (CARD_W + 0.1) * scale;
    const radius = seat.human ? CARD_R + 0.15 : CARD_R;
    const p = seat.radial.clone().multiplyScalar(radius).addScaledVector(seat.side, (j - (m - 1) / 2) * gap);
    p.y = CARD_T / 2 + 0.002;
    // carta do jogador com o topo para o centro; dos outros, com o topo para o dono
    const c = Math.cos(seat.theta);
    const s = Math.sin(seat.theta);
    const rotY = seat.human ? Math.atan2(c, s) : Math.atan2(-c, -s);
    return { p, rotY, scale };
  };

  function buildSeats(view: GameView): void {
    for (const s of seats.values()) {
      if (s.monitor) scene.remove(s.monitor);
      scene.remove(s.ring, s.chips);
      for (const c of s.cards.values()) scene.remove(c.pivot);
      if (s.holo) scene.remove(s.holo.group);
    }
    seats = new Map();
    const n = view.players.length;
    const meIdx = view.players.findIndex((p) => p.id === view.viewer);
    view.players.forEach((p, i) => {
      const offset = (i - meIdx + n) % n;
      const theta = Math.PI / 2 + (2 * Math.PI * offset) / n;
      const radial = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
      const side = new THREE.Vector3(Math.sin(theta), 0, -Math.cos(theta));
      const human = p.id === view.viewer;
      const accent = ACCENTS[i % ACCENTS.length]!;
      const ringMat = keep(new THREE.MeshBasicMaterial({ color: '#39ff14', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(radial).multiplyScalar(human ? CARD_R + 1.0 : MONITOR_R);
      ring.position.y = 0.012;
      scene.add(ring);
      const chips = new THREE.Group();
      scene.add(chips);
      const seat: Seat = {
        id: p.id, human, theta, radial, side, accent, ring, ringMat, cards: new Map(), chips, chipCount: -1,
        face: { state: 'idle', until: 0 }, blinkAt: now() + 1000 + Math.random() * 3000, shakeUntil: 0, holo: null,
      };
      if (!human) {
        const monitor = new THREE.Group();
        const body = new THREE.Group();
        const frame = voxMesh(monitorVoxels(accent), 0.1);
        const [c, g] = canvas(32, 24);
        drawFace(g, 'idle', accent, 0, false);
        const tex = keep(pixelTexture(c));
        const screen = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.2, 0.7)), keep(new THREE.MeshBasicMaterial({ map: tex })));
        screen.position.set(0, 0.85, 0.105);
        body.add(frame, screen);
        monitor.add(body);
        monitor.position.copy(radial).multiplyScalar(MONITOR_R);
        // vira um pouco para o lado do jogador, para o rosto aparecer mesmo nos assentos laterais
        monitor.lookAt(0, 0, 3.6);
        monitor.traverse((o) => (o.userData.playerId = p.id));
        scene.add(monitor);
        seat.monitor = monitor;
        seat.body = body;
        seat.screen = { ctx: g, tex, drawn: '' };
      }
      seats.set(p.id, seat);
    });
  }

  function syncCards(seat: Seat, view: GameView): void {
    const p = view.players.find((x) => x.id === seat.id)!;
    const ids = new Set(p.influences.map((i) => i.cardId));
    for (const [id, c] of seat.cards) {
      if (!ids.has(id)) {
        scene.remove(c.pivot);
        seat.cards.delete(id);
      }
    }
    const m = p.influences.length;
    p.influences.forEach((inf, j) => {
      const key = inf.character ? `${inf.character}${inf.revealed ? '-d' : ''}` : 'back';
      const faceUp = inf.revealed || (seat.human && !!inf.character);
      const { p: pos, rotY, scale } = cardPlace(seat, j, m);
      let c = seat.cards.get(inf.cardId);
      if (!c) {
        const top = keep(new THREE.MeshLambertMaterial({ map: cardTex(key) }));
        const mesh = new THREE.Mesh(cardGeo, [cardSide, cardSide, top, cardBack, cardSide, cardSide]);
        const pivot = new THREE.Group();
        pivot.add(mesh);
        scene.add(pivot);
        c = { key, pivot, mesh, top, faceUp, anim: reducedMotion ? null : { kind: 'drop', start: now() + j * 90, from: 1.4, to: 0 } };
        mesh.rotation.z = faceUp ? 0 : Math.PI;
        seat.cards.set(inf.cardId, c);
      } else {
        if (c.key !== key) {
          c.top.map = cardTex(key);
          c.top.needsUpdate = true;
          c.key = key;
        }
        if (c.faceUp !== faceUp) {
          c.faceUp = faceUp;
          const to = faceUp ? 0 : Math.PI;
          if (reducedMotion) c.mesh.rotation.z = to;
          else c.anim = { kind: 'flip', start: now(), from: c.mesh.rotation.z, to };
        }
      }
      c.pivot.position.copy(pos);
      c.pivot.rotation.y = rotY;
      c.pivot.scale.setScalar(scale);
    });
  }

  function syncChips(seat: Seat, tokens: number, cards: number): void {
    if (seat.chipCount === tokens) return;
    seat.chipCount = tokens;
    seat.chips.clear();
    const scale = seat.human ? 1.3 : 1;
    const shown = Math.min(tokens, 20);
    const start = (cards / 2) * (CARD_W + 0.1) * scale + 0.3;
    for (let i = 0; i < shown; i++) {
      const stack = Math.floor(i / 5);
      const chip = new THREE.Mesh(chipGeo, [chipEdge, chipMat, chipMat]);
      const pos = seat.radial
        .clone()
        .multiplyScalar(seat.human ? CARD_R + 0.15 : CARD_R)
        .addScaledVector(seat.side, start + stack * 0.3)
        .addScaledVector(seat.radial, (stack % 2) * 0.12);
      chip.position.set(pos.x, 0.025 + (i % 5) * 0.052, pos.z);
      chip.rotation.y = i * 0.7;
      seat.chips.add(chip);
    }
  }

  function syncDeck(count: number): void {
    if (count === deckCount) return;
    deckCount = count;
    deck.clear();
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(cardGeo, [cardSide, cardSide, cardBack, cardBack, cardSide, cardSide]);
      mesh.position.y = CARD_T / 2 + i * (CARD_T + 0.004);
      mesh.rotation.y = ((i * 37) % 7) * 0.012;
      deck.add(mesh);
    }
  }

  const arrowPoint = (id: PlayerId) => {
    const s = seats.get(id);
    return s ? s.radial.clone().multiplyScalar(s.human ? CARD_R + 0.55 : CARD_R + 0.5).setY(0.04) : null;
  };

  function syncArrows(view: GameView): void {
    const pa = view.phase.kind === 'gameOver' ? null : view.pending;
    const list: { from: PlayerId; to: PlayerId; kind: 'attack' | 'block' }[] = [];
    if (pa?.target) list.push({ from: pa.actor, to: pa.target, kind: 'attack' });
    if (pa?.block && pa.block.blocker !== pa.target) list.push({ from: pa.block.blocker, to: pa.actor, kind: 'block' });
    const k = JSON.stringify(list);
    if (k === arrowKey) return;
    arrowKey = k;
    arrows.clear();
    arrowDefs = [];
    for (const a of list) {
      const from = arrowPoint(a.from);
      const to = arrowPoint(a.to);
      if (!from || !to) continue;
      const mat = keep(new THREE.MeshBasicMaterial({ color: a.kind === 'attack' ? '#ff4d6d' : '#7fd4ff' }));
      const dashes: THREE.Mesh[] = [];
      const n = Math.max(6, Math.round(from.distanceTo(to) / 0.3));
      for (let i = 0; i < n; i++) {
        const d = new THREE.Mesh(dashGeo, mat);
        d.lookAt(to.clone().sub(from));
        arrows.add(d);
        dashes.push(d);
      }
      // ponta da seta
      const tip = new THREE.Mesh(keep(new THREE.ConeGeometry(0.16, 0.36, 4)), mat);
      tip.position.copy(to).addScaledVector(from.clone().sub(to).normalize(), 0.25);
      tip.position.y = 0.06;
      tip.lookAt(to.x, 0.06, to.z);
      tip.rotateX(Math.PI / 2);
      arrows.add(tip);
      arrowDefs.push({ a: from, b: to, dashes });
    }
  }

  function showHolo(id: PlayerId, character: Character, kind: HoloKind): void {
    const seat = seats.get(id);
    if (!seat) return;
    if (seat.holo) scene.remove(seat.holo.group);
    const color = new THREE.Color(kind === 'lost' ? '#8a8f99' : kind === 'proved' ? '#ffffff' : CHARACTERS[character].color).lerp(new THREE.Color('#ffffff'), kind === 'claim' ? 0.45 : 0);
    const material = keep(new THREE.MeshBasicMaterial({ vertexColors: true, color, transparent: true, opacity: 0.9, depthWrite: false }));
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(holoGeo(character), material);
    const ring = new THREE.Mesh(ringGeo, keep(new THREE.MeshBasicMaterial({ color: CHARACTERS[character].color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })));
    ring.rotation.x = -Math.PI / 2;
    ring.scale.setScalar(0.75);
    group.add(mesh, ring);
    group.position.copy(seat.radial).multiplyScalar(seat.human ? 1.75 : 1.95);
    group.position.y = 0.02;
    scene.add(group);
    seat.holo = { group, material, ring, kind, start: now() };
  }

  const setFace = (id: PlayerId, state: Face, ms: number) => {
    const s = seats.get(id);
    if (s) s.face = { state, until: now() + ms };
  };

  // ── HTML por cima ──
  const anchorWorld = (k: string): THREE.Vector3 | null => {
    if (k === 'treasury') return new THREE.Vector3(1.1, 1.15, -0.2);
    if (k === 'hand') {
      const s = data && seats.get(data.view.viewer);
      return s ? s.radial.clone().multiplyScalar(CARD_R + 0.15) : null;
    }
    const s = seats.get(k);
    if (!s) return null;
    return s.human ? s.radial.clone().multiplyScalar(CARD_R + 1.45).setY(0) : s.radial.clone().multiplyScalar(MONITOR_R).setY(1.5);
  };

  const tmp = new THREE.Vector3();
  function placeAnchors(w: number, h: number): void {
    // primeiro todas as leituras de layout, depois as escritas (evita recalcular a página a cada nome)
    const half = new Map<string, number>();
    for (const [k, el] of anchors) half.set(k, ((el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0) / 2);
    for (const [k, el] of anchors) {
      const p = anchorWorld(k);
      if (!p) {
        el.style.visibility = 'hidden';
        continue;
      }
      tmp.copy(p).project(camera);
      let x = ((tmp.x + 1) / 2) * w;
      let y = ((1 - tmp.y) / 2) * h;
      if (k === 'hand' && data) {
        // a área da mão acompanha o tamanho das cartas na tela (para o destaque do tutorial)
        const s = seats.get(data.view.viewer)!;
        const a = p.clone().addScaledVector(s.side, -1.05).project(camera);
        const b = p.clone().addScaledVector(s.side, 1.05).project(camera);
        const bw = Math.abs(b.x - a.x) * (w / 2);
        const bh = bw * 0.62;
        el.style.width = `${Math.round(bw)}px`;
        el.style.height = `${Math.round(bh)}px`;
        x -= bw / 2;
        y -= bh / 2;
      }
      // nomes dos assentos laterais não podem sair da mesa (telas estreitas)
      if (k !== 'hand' && k !== 'treasury') {
        const m = (half.get(k) ?? 0) + 4;
        x = Math.min(w - m, Math.max(m, x));
      }
      el.style.visibility = 'visible';
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
  }

  // ── laço ──
  let width = 0;
  let height = 0;
  const resize = () => {
    width = host.clientWidth;
    height = host.clientHeight;
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    camera.aspect = width / Math.max(1, height);
    // em telas estreitas a câmera recua para a mesa inteira caber
    const k = Math.min(1.7, Math.max(1, 1.12 / camera.aspect));
    // em retrato a mesa sobraria no alto: mira um pouco mais ao fundo
    lookAt.z = camera.aspect < 1 ? -0.8 : 0.3;
    camera.position.copy(lookAt).add(camBase.clone().sub(lookAt).multiplyScalar(k));
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  const raycaster = new THREE.Raycaster();
  const pickAt = (e: PointerEvent): PlayerId | null => {
    const r = cv.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const monitors = [...seats.values()].flatMap((s) => (s.monitor ? [s.monitor] : []));
    const hit = raycaster.intersectObjects(monitors, true)[0];
    const id = hit?.object.userData.playerId as PlayerId | undefined;
    return id && data?.targets.includes(id) ? id : null;
  };
  const onDown = (e: PointerEvent) => {
    const id = pickAt(e);
    if (id) onPick(id);
  };
  const onMove = (e: PointerEvent) => {
    cv.style.cursor = pickAt(e) ? 'crosshair' : '';
  };
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);

  let raf = 0;
  const camPos = new THREE.Vector3();
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const t = now();
    const sway = reducedMotion ? 0 : 1;
    camPos.copy(camera.position);
    camera.position.x += Math.sin(t / 4100) * 0.12 * sway;
    camera.position.y += Math.sin(t / 3300) * 0.05 * sway;
    camera.lookAt(lookAt);

    lamp.intensity = 80 + Math.sin(t / 900) * 1.5 * sway;
    leds.forEach((l, i) => (l.material = Math.sin(t / (180 + i * 37) + i * 2) > 0.2 ? ledOn : ledOff));

    const view = data?.view;
    const responding = view && ('pending' in view.phase ? view.phase.pending[0] : 'playerId' in view.phase ? view.phase.playerId : null);
    const over = view?.phase.kind === 'gameOver' ? view.phase.winner : null;
    const pulse = 0.55 + 0.35 * Math.sin(t / 160);
    for (const s of seats.values()) {
      const pv = view?.players.find((p) => p.id === s.id);
      // anel: alvo (vermelho), vez (verde), respondendo (azul)
      if (data?.targets.includes(s.id)) {
        s.ringMat.color.set('#ff4d6d');
        s.ringMat.opacity = pulse;
      } else if (view && !over && view.activePlayer === s.id) {
        s.ringMat.color.set('#39ff14');
        s.ringMat.opacity = 0.8;
      } else if (responding === s.id) {
        s.ringMat.color.set('#7fd4ff');
        s.ringMat.opacity = 0.75;
      } else s.ringMat.opacity = 0;

      if (s.screen && s.body && s.monitor) {
        let face: Face = 'idle';
        if (pv?.eliminated) face = 'dead';
        else if (over === s.id) face = 'win';
        else if (s.face.until > t) face = s.face.state;
        else if (data?.thinking === s.id) face = 'think';
        if (t > s.blinkAt + 140) s.blinkAt = t + 2000 + Math.random() * 3500;
        const blink = t > s.blinkAt;
        const tick = Math.floor(t / 260);
        const k = `${face}:${face === 'idle' ? blink : tick}`;
        if (k !== s.screen.drawn) {
          drawFace(s.screen.ctx, face, s.accent, tick, blink);
          s.screen.tex.needsUpdate = true;
          s.screen.drawn = k;
        }
        s.body.rotation.x = pv?.eliminated ? -0.35 : 0;
        const shaking = s.shakeUntil > t && !reducedMotion;
        s.body.position.set(shaking ? Math.sin(t / 22) * 0.06 : 0, 0, 0);
      }

      for (const c of s.cards.values()) {
        const a = c.anim;
        if (!a) continue;
        const dur = a.kind === 'flip' ? 520 : 380;
        const k = Math.min(1, Math.max(0, (t - a.start) / dur));
        if (a.kind === 'flip') {
          c.mesh.rotation.z = a.from + (a.to - a.from) * ease(k);
          c.mesh.position.y = Math.sin(Math.PI * k) * 0.55;
        } else {
          c.mesh.position.y = a.from * (1 - ease(k));
        }
        if (k >= 1) {
          c.mesh.position.y = 0;
          c.anim = null;
        }
      }

      const h = s.holo;
      if (h) {
        const age = t - h.start;
        const life = h.kind === 'lost' ? 2200 : 2700;
        const grow = Math.min(1, age / 260);
        h.group.children[0]!.scale.set(1, reducedMotion ? 1 : grow, 1);
        h.group.lookAt(camera.position.x, h.group.position.y, camera.position.z);
        h.group.children[0]!.rotation.y = reducedMotion ? 0 : Math.sin(t / 700) * 0.35;
        const fade = Math.min(1, Math.max(0, (life - age) / 350));
        h.material.opacity = (h.kind === 'claim' ? 0.72 + 0.18 * Math.sin(t / 60) : 0.95) * fade;
        (h.ring.material as THREE.MeshBasicMaterial).opacity = 0.7 * fade;
        if (h.kind === 'lost' && !reducedMotion) h.group.children[0]!.position.y = -Math.max(0, age - 900) / 1300;
        else if (!reducedMotion) h.group.children[0]!.position.y = 0.08 + Math.sin(t / 400) * 0.05;
        if (age > life) {
          scene.remove(h.group);
          s.holo = null;
        }
      }
    }

    for (const a of arrowDefs) {
      const off = reducedMotion ? 0 : ((t / 900) % 1) / a.dashes.length;
      a.dashes.forEach((d, i) => {
        const k = Math.min(0.92, i / a.dashes.length + off);
        d.position.lerpVectors(a.a, a.b, k);
      });
    }

    renderer.render(scene, camera);
    placeAnchors(width, height);
    camera.position.copy(camPos);
  };
  loop();

  return {
    update(d) {
      data = d;
      const view = d.view;
      const k = view.players.map((p) => p.id).join(',') + view.viewer;
      if (k !== seatKey) {
        seatKey = k;
        buildSeats(view);
      }
      for (const s of seats.values()) {
        const p = view.players.find((x) => x.id === s.id)!;
        syncCards(s, view);
        syncChips(s, p.tokens, p.influences.length);
      }
      syncDeck(view.deckCount);
      syncArrows(view);
    },
    events(list) {
      for (const e of list) {
        switch (e.type) {
          case 'ACTION_DECLARED':
            setFace(e.actor, 'talk', 1400);
            if (e.claim) showHolo(e.actor, e.claim, 'claim');
            break;
          case 'BLOCK_DECLARED':
            setFace(e.blocker, 'talk', 1400);
            showHolo(e.blocker, e.character, 'claim');
            break;
          case 'CHALLENGE_DECLARED':
            setFace(e.challenger, 'talk', 1200);
            setFace(e.claimant, 'shock', 1600);
            break;
          case 'CHALLENGE_RESOLVED':
            if (e.claimHeld) {
              showHolo(e.claimant, e.character, 'proved');
              setFace(e.claimant, 'win', 1600);
              setFace(e.challenger, 'shock', 1600);
            } else setFace(e.claimant, 'sad', 1800);
            break;
          case 'INFLUENCE_LOST': {
            setFace(e.playerId, 'sad', 2200);
            showHolo(e.playerId, e.character, 'lost');
            const s = seats.get(e.playerId);
            if (s) s.shakeUntil = now() + 500;
            break;
          }
          default:
            break;
        }
      }
    },
    setAnchor(k, el) {
      if (el) anchors.set(k, el);
      else anchors.delete(k);
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };
}
