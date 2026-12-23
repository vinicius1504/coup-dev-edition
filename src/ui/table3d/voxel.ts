import * as THREE from 'three';
import type { Character } from '@/engine/types';

type Paint = string | ((x: number, y: number, z: number) => string | null);

/** Normal, eixos u/v (u × v = normal), deslocamento da base e sombra embutida de cada face. */
const FACES: [n: [number, number, number], u: [number, number, number], v: [number, number, number], shade: number][] = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1], 0.82],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0], 0.74],
  [[0, 1, 0], [0, 0, 1], [1, 0, 0], 1],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1], 0.55],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0], 0.92],
  [[0, 0, -1], [0, 1, 0], [1, 0, 0], 0.66],
];

/** Grade esparsa de voxels coloridos que vira uma malha só com as faces expostas. */
export class Voxels {
  private cells = new Map<string, [number, number, number, string]>();

  set(x: number, y: number, z: number, color: string): this {
    this.cells.set(`${x},${y},${z}`, [x, y, z, color]);
    return this;
  }

  del(x: number, y: number, z: number): this {
    this.cells.delete(`${x},${y},${z}`);
    return this;
  }

  has(x: number, y: number, z: number): boolean {
    return this.cells.has(`${x},${y},${z}`);
  }

  /** Preenche a caixa (limites inclusivos). Uma função como tinta pode devolver null para pular. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, paint: Paint): this {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
          const c = typeof paint === 'string' ? paint : paint(x, y, z);
          if (c) this.set(x, y, z, c);
        }
    return this;
  }

  get size(): number {
    return this.cells.size;
  }

  /**
   * Malha em unidades de `size` por voxel. Com `center`, a base fica em y=0
   * e o modelo centralizado em x/z.
   */
  geometry(size: number, center = true): THREE.BufferGeometry {
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, y, z] of this.cells.values()) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x + 1);
      minY = Math.min(minY, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z + 1);
    }
    const ox = center ? (minX + maxX) / 2 : 0;
    const oy = center ? minY : 0;
    const oz = center ? (minZ + maxZ) / 2 : 0;
    for (const [x, y, z, color] of this.cells.values()) {
      c.set(color);
      for (const [n, u, v, shade] of FACES) {
        if (this.has(x + n[0], y + n[1], z + n[2])) continue;
        const bx = x + Math.max(0, n[0]);
        const by = y + Math.max(0, n[1]);
        const bz = z + Math.max(0, n[2]);
        const corner = (a: number, b: number) => [bx + u[0] * a + v[0] * b, by + u[1] * a + v[1] * b, bz + u[2] * a + v[2] * b];
        const quad = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 0), corner(1, 1), corner(0, 1)];
        // um leve ruído por voxel deixa as superfícies grandes menos chapadas
        const k = shade * (0.94 + 0.06 * (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 7) / 7);
        for (const p of quad) {
          pos.push((p[0]! - ox) * size, (p[1]! - oy) * size, (p[2]! - oz) * size);
          nor.push(n[0], n[1], n[2]);
          col.push(c.r * k, c.g * k, c.b * k);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// ───────── personagens ─────────
// Grade: x 0..9 (largura), y para cima, z 0..5 com a frente em +z.

interface Body {
  skin: string;
  hair: string;
  shirt: Paint;
  pants: Paint;
  shoes: string;
  arms?: Paint;
}

const EYE = '#141414';

function humanoid(b: Body): Voxels {
  const v = new Voxels();
  v.box(2, 0, 1, 3, 0, 3, b.shoes).box(6, 0, 1, 7, 0, 3, b.shoes);
  v.box(2, 1, 1, 3, 5, 3, b.pants).box(6, 1, 1, 7, 5, 3, b.pants);
  v.box(1, 6, 1, 8, 12, 4, b.shirt);
  v.box(0, 7, 2, 0, 12, 3, b.arms ?? b.shirt).box(9, 7, 2, 9, 12, 3, b.arms ?? b.shirt);
  v.box(0, 6, 2, 0, 6, 3, b.skin).box(9, 6, 2, 9, 6, 3, b.skin);
  v.box(2, 13, 0, 7, 18, 5, b.skin);
  v.box(2, 19, 0, 7, 19, 5, b.hair);
  v.box(2, 14, 0, 7, 18, 0, b.hair);
  v.box(2, 17, 1, 2, 18, 4, b.hair).box(7, 17, 1, 7, 18, 4, b.hair);
  v.set(3, 15, 5, EYE).set(6, 15, 5, EYE);
  v.box(4, 13, 5, 5, 13, 5, '#8a4a3a');
  return v;
}

function senior(): Voxels {
  const plaid = (x: number, y: number) => (((x >> 1) + (y >> 1)) % 2 ? '#d9a521' : '#8f6410');
  const v = humanoid({ skin: '#f1c27d', hair: '#b8b8c8', shirt: plaid, pants: '#3b4a6b', shoes: '#2a1d14' });
  // barba, óculos e caneca
  v.box(2, 13, 5, 7, 14, 5, '#dcdce4').box(3, 13, 6, 6, 13, 6, '#dcdce4');
  v.box(2, 15, 6, 7, 15, 6, '#1b1b2b').set(3, 15, 6, '#cfe8ff').set(6, 15, 6, '#cfe8ff');
  v.box(10, 5, 2, 11, 8, 4, '#ffffff').box(10, 8, 3, 11, 8, 3, '#6b3e1e').set(12, 6, 3, '#ffffff').set(12, 7, 3, '#ffffff');
  return v;
}

function hacker(): Voxels {
  const hood = '#1f3a1f';
  const v = humanoid({ skin: '#0b0f0b', hair: hood, shirt: '#2f5a2f', pants: '#1a1a1a', shoes: '#111111' });
  // capuz por cima da cabeça, rosto na sombra e olhos acesos
  v.box(1, 12, 0, 8, 20, 0, hood).box(1, 12, 0, 1, 20, 5, hood).box(8, 12, 0, 8, 20, 5, hood).box(1, 20, 0, 8, 20, 5, hood);
  v.box(2, 19, 1, 7, 19, 5, hood).box(2, 13, 5, 2, 19, 5, hood).box(7, 13, 5, 7, 19, 5, hood);
  v.box(3, 13, 5, 6, 18, 5, '#0b0f0b').set(3, 15, 5, '#39ff14').set(6, 15, 5, '#39ff14');
  // notebook aberto, com a tampa virada para quem olha
  v.box(1, 8, 5, 8, 8, 8, '#3a3f4a').box(1, 9, 8, 8, 13, 8, '#5a6170').box(4, 11, 8, 5, 11, 8, '#39ff14');
  return v;
}

function qa(): Voxels {
  const coat = (x: number, _y: number, z: number) => (z === 4 && (x === 4 || x === 5) ? '#ff5c8a' : '#eeeeee');
  const v = humanoid({ skin: '#c68642', hair: '#4a2c1a', shirt: coat, pants: '#2b3648', shoes: '#222222', arms: '#eeeeee' });
  v.box(2, 13, 1, 2, 16, 4, '#4a2c1a').box(7, 13, 1, 7, 16, 4, '#4a2c1a');
  // lupa
  v.box(12, 4, 3, 12, 7, 3, '#7a4a3a');
  v.box(10, 8, 3, 14, 12, 3, (x, y) => (x > 10 && x < 14 && y > 8 && y < 12 ? '#bfe9ff' : '#ff5c8a'));
  return v;
}

function devops(): Voxels {
  const vest = (_x: number, y: number) => (y === 9 || y === 11 ? '#e8f7ff' : '#2d8fc4');
  const v = humanoid({ skin: '#e0ac69', hair: '#2b2b2b', shirt: vest, pants: '#3a3a3a', shoes: '#1b1b1b', arms: '#2d8fc4' });
  // capacete com aba e chave inglesa
  v.box(1, 19, 0, 8, 20, 5, '#f5d142').box(2, 21, 1, 7, 21, 4, '#f5d142').box(2, 19, 6, 7, 19, 6, '#f5d142');
  v.box(10, 4, 3, 10, 10, 3, '#9aa3ad').box(10, 11, 2, 10, 12, 4, '#9aa3ad').del(10, 12, 3);
  return v;
}

function fullstack(): Voxels {
  const half = (front: string, back: string) => (x: number) => (x <= 4 ? front : back);
  const v = humanoid({ skin: '#f1c27d', hair: '#b388ff', shirt: half('#b388ff', '#1e1e2e'), pants: half('#7e57c2', '#111111'), shoes: '#222222' });
  // headset
  v.box(1, 20, 2, 8, 20, 3, '#222222').box(1, 15, 2, 1, 17, 3, '#333333').box(8, 15, 2, 8, 17, 3, '#333333');
  v.box(8, 14, 4, 8, 14, 5, '#333333').set(7, 14, 6, '#39ff14');
  return v;
}

function ia(): Voxels {
  const v = new Voxels();
  const R = 5;
  for (let x = -R; x <= R; x++)
    for (let y = -R; y <= R; y++)
      for (let z = -R; z <= R; z++) {
        if (x * x + y * y + z * z > R * R + 0.5) continue;
        v.set(x + 5, y + 9, z + 5, y < -2 ? '#d9652e' : y > 2 ? '#ffb38a' : '#ff8a50');
      }
  // rosto: pixels claros na superfície da frente
  const front = (x: number, y: number) => {
    for (let z = 11; z >= 0; z--) if (v.has(x, y, z)) return z;
    return -1;
  };
  for (const [x, y] of [[3, 10], [3, 11], [7, 10], [7, 11], [4, 7], [5, 7], [6, 7]] as [number, number][]) {
    v.set(x, y, front(x, y), '#fff3e0');
  }
  // anel em volta
  for (let x = -8; x <= 8; x++)
    for (let z = -8; z <= 8; z++) {
      const d = Math.sqrt(x * x + z * z);
      if (d >= 7 && d <= 7.9) v.set(x + 5, 9, z + 5, '#ffd2b8');
    }
  return v;
}

const BUILDERS: Record<Character, () => Voxels> = { senior, hacker, qa, devops, fullstack, ia };

export function characterVoxels(c: Character): Voxels {
  return BUILDERS[c]();
}

/** Monitor que representa um bot na mesa (a tela é um plano à parte, com o rosto). */
export function monitorVoxels(accent: string): Voxels {
  const v = new Voxels();
  v.box(0, 4, 0, 13, 12, 1, '#2b2f3a');
  v.box(1, 5, 1, 12, 11, 1, '#11151d');
  v.box(6, 1, 0, 7, 3, 1, '#2b2f3a');
  v.box(3, 0, -1, 10, 0, 2, '#232733');
  v.set(12, 4, 1, accent);
  return v;
}

export function chairVoxels(): Voxels {
  const v = new Voxels();
  v.box(0, 5, 0, 7, 5, 7, '#2a2f3d');
  v.box(0, 6, 0, 7, 13, 1, '#2a2f3d');
  v.box(3, 1, 3, 4, 4, 4, '#14171f');
  v.box(0, 0, 3, 7, 0, 4, '#14171f').box(3, 0, 0, 4, 0, 7, '#14171f');
  return v;
}

/** Mesa redonda: tampo de placa de circuito com borda de madeira, coluna e base. */
export function tableVoxels(radius: number): Voxels {
  const v = new Voxels();
  for (let x = -radius; x <= radius; x++)
    for (let z = -radius; z <= radius; z++) {
      const d = Math.sqrt(x * x + z * z);
      if (d > radius + 0.3) continue;
      let c: string;
      if (d > radius - 1.6) c = '#6b4226';
      else if (d > radius - 2.4) c = '#2e5a3a';
      else if ((x % 6 === 0 || z % 6 === 0) && d < radius - 4) c = '#1f6b43';
      else c = (x + z) & 1 ? '#123524' : '#15392a';
      v.set(x, -1, z, c);
      if (d > radius - 1.6) v.set(x, -2, z, '#4a2d19');
    }
  v.box(-3, -14, -3, 3, -3, 3, (x, _y, z) => (x * x + z * z <= 10 ? '#1a1d26' : null));
  v.box(-7, -15, -7, 7, -15, 7, (x, _y, z) => (x * x + z * z <= 50 ? '#232733' : null));
  return v;
}

/** Rack de servidor (o tesouro), com LEDs como voxels. */
export function rackVoxels(): Voxels {
  const v = new Voxels();
  v.box(0, 0, 0, 5, 9, 4, '#20242e');
  for (let y = 1; y <= 8; y += 2) v.box(1, y, 5, 4, y, 5, '#363c4a');
  return v;
}
