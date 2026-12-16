import * as THREE from 'three';
import { Side } from './chess.models';

/**
 * Staunton-style pieces, modelled in millimetres from a reference photo of a standard set
 * and then scaled to board units. The king is 102 mm tall with its cross; the others follow
 * the usual proportions: queen 79 mm, bishop 72, knight 66, rook 57, pawn 48.
 */

/** Board units per millimetre: the king is 2 squares tall with its cross, as on a real set. */
const SCALE = 2.0 / 102;

/** Profile as [radius, height] pairs in millimetres, from the base up. */
type Profile = [number, number][];

const PROFILES: Record<string, Profile> = {
  k: [
    [0, 0], [19, 0], [19, 2], [18, 6], [16.8, 12], [14.3, 18], [12.2, 22.5], [11.6, 27], [9.2, 29],
    [7.3, 37.7], [6.1, 51], [6.1, 55.6], [12.2, 58], [13.9, 61], [12.2, 65], [9.2, 69], [10.3, 72.4],
    [11.2, 80.6], [13, 85.7], [13, 87.2], [4.7, 88.7], [0, 88.7],
  ],
  q: [
    [0, 0], [16.5, 0], [16.5, 2], [15.5, 5], [14, 9], [12.5, 14], [11, 18], [10.5, 22], [9, 24],
    [7, 31], [6, 40], [6, 46], [11, 48], [12.5, 52], [12, 55], [11, 60], [12, 63], [12.5, 68],
    [13.5, 72], [13.5, 74], [4, 76], [0, 76],
  ],
  b: [
    [0, 0], [16, 0], [16, 2], [15, 5], [13, 9], [11.5, 14], [9.5, 19], [8.5, 25], [9, 35], [11.5, 44],
    [12.5, 52], [10, 56], [6.5, 60], [6.5, 63], [9, 67], [10, 69], [7, 71], [3, 72], [0, 72],
  ],
  r: [
    [0, 0], [15, 0], [15, 2], [14, 5], [12, 9], [10.5, 14], [10.5, 40], [11.5, 42], [12.5, 44],
    [13.5, 47], [13.5, 48], [0, 48],
  ],
  p: [
    [0, 0], [14, 0], [14, 2], [13, 5], [10, 8], [8, 11], [7, 16], [7, 22], [11, 26], [11, 29],
    [6, 31], [5, 33], [9, 37], [10, 41], [9, 45], [5, 47], [0, 48],
  ],
  // The knight's base; the horse's head is added on top.
  n: [
    [0, 0], [16, 0], [16, 2], [15, 5], [13, 9], [11, 14], [9.5, 18], [9.5, 22], [0, 22],
  ],
};

/** Carved flutes on the turned stems: count of grooves, depth as a fraction of radius, and the height band. */
const FLUTES: Record<string, { count: number; depth: number; band: [number, number] }> = {
  k: { count: 16, depth: 0.035, band: [28, 60] },
  q: { count: 16, depth: 0.035, band: [24, 52] },
  b: { count: 12, depth: 0.04, band: [24, 52] },
  r: { count: 12, depth: 0.04, band: [14, 40] },
};

/** Cuts grooves into a lathe geometry: radius is modulated by angle within a height band. */
function fluteGeometry(geo: THREE.LatheGeometry, count: number, depth: number, band: [number, number]): void {
  const pos = geo.attributes['position'];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < band[0] || y > band[1] || Math.hypot(x, z) < 1e-6) {
      continue;
    }
    const angle = Math.atan2(z, x);
    // Grooves are shallow and tapered toward the band edges, so the flutes fade out cleanly.
    const edge = Math.min(1, (y - band[0]) / 3, (band[1] - y) / 3);
    const m = 1 + depth * edge * Math.cos(count * angle);
    pos.setXYZ(i, x * m, y, z * m);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

/** Gold bands as [height, radius] in millimetres. */
const BANDS: Record<string, [number, number][]> = {
  k: [[27, 11.6], [57.8, 12.2]],
  q: [[24, 10.5], [52, 12.5]],
  b: [[25, 8.5], [52, 12.5]],
  r: [[38, 10.5], [46, 13.5]],
  p: [[22, 7], [41, 10]],
  n: [[22, 9.5]],
};

export interface PieceBuild {
  group: THREE.Group;
  /** Every material owned by this piece, disposed when the piece is removed. */
  materials: THREE.Material[];
  /** The finish used for the body, so shards can match it. */
  body: THREE.Material;
}

export type PieceSetName = 'ivory' | 'marble';

export const PIECE_SETS: { name: PieceSetName; label: string }[] = [
  { name: 'ivory', label: 'Ivory & Ebony' },
  { name: 'marble', label: 'Marble & Gold' },
];

let grainCache: THREE.CanvasTexture | null = null;

/** Fine stone grain used as a bump map, so the ivory reads as carved rather than plastic. */
function grainTexture(): THREE.CanvasTexture {
  if (grainCache) {
    return grainCache;
  }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  let seed = 3;
  for (let i = 0; i < size * size; i++) {
    seed = (seed * 16807) % 2147483647;
    const v = 128 + ((seed / 2147483647) - 0.5) * 60;
    image.data[i * 4] = v;
    image.data[i * 4 + 1] = v;
    image.data[i * 4 + 2] = v;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  grainCache = new THREE.CanvasTexture(canvas);
  grainCache.wrapS = THREE.RepeatWrapping;
  grainCache.wrapT = THREE.RepeatWrapping;
  return grainCache;
}

const marbleCache = new Map<string, THREE.CanvasTexture>();

/** Veined stone texture for the marble set. Cached, because every piece of a side shares it. */
function marbleTexture(side: Side): THREE.CanvasTexture {
  const cached = marbleCache.get(side);
  if (cached) {
    return cached;
  }
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const base = side === 'WHITE' ? '#f2efe9' : '#1c1e21';
  const vein = side === 'WHITE' ? '#9c9a96' : '#d9d6cf';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  let seed = side === 'WHITE' ? 11 : 29;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 28; i++) {
    ctx.strokeStyle = vein;
    ctx.globalAlpha = 0.1 + rand() * 0.22;
    ctx.lineWidth = 0.8 + rand() * 2.6;
    const x = rand() * size;
    const y = rand() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(
      x + (rand() - 0.5) * 300, y + (rand() - 0.5) * 300,
      x + (rand() - 0.5) * 300, y + (rand() - 0.5) * 300,
      x + (rand() - 0.5) * 340, y + (rand() - 0.5) * 340,
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  marbleCache.set(side, tex);
  return tex;
}

function finish(side: Side, set: PieceSetName): THREE.MeshPhysicalMaterial {
  if (set === 'marble') {
    return new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: marbleTexture(side),
      roughness: 0.14,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    });
  }
  return side === 'WHITE'
    ? new THREE.MeshPhysicalMaterial({
        color: 0xf3ead6,
        roughness: 0.3,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        sheen: 0.2,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color(0xfff4e0),
        bumpMap: grainTexture(),
        bumpScale: 0.4,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0x2a2019,
        roughness: 0.3,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        bumpMap: grainTexture(),
        bumpScale: 0.3,
      });
}

function gold(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color: 0xd9b26a, metalness: 1, roughness: 0.2, clearcoat: 0.4 });
}

/**
 * The knight's horse head in millimetres, in side profile facing +x: a smooth outline
 * (throat, jaw, muzzle, brow, ear, mane) extruded and bevelled to a solid head.
 */
function knightHead(): THREE.BufferGeometry {
  // Traced from a Staunton knight photo, in millimetres: the head faces +x, the mane is on -x.
  // Starts at the collar and runs over the ears, down the mane, and back into the collar.
  const outline: [number, number][] = [
    [-10, 20], [10, 20], [12.9, 23.3], [13.6, 28.7], [13.2, 34.1], [11.0, 39.5], [7.4, 44.0],
    [3.4, 48.5], [2.9, 51.4], [6.5, 53.4], [10.5, 54.7], [13.6, 55.4], [14.1, 56.5], [13.9, 58.3],
    [14.6, 60.1], [14.1, 61.2], [11.0, 62.1], [5.3, 62.6], [-0.7, 63.3], [-3.8, 65.1], [-5.2, 66.1],
    [-7.5, 65.1], [-10.6, 64.6], [-14.4, 63.7], [-15.3, 61.9], [-14.8, 57.4], [-13.2, 51.1],
    [-12.3, 44.3], [-13.4, 37.6], [-14.5, 31.3], [-14.7, 25.9], [-14.0, 22.8], [-10, 20],
  ];
  const curve = new THREE.SplineCurve(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const shape = new THREE.Shape(curve.getPoints(260));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 9,
    bevelEnabled: true,
    bevelThickness: 1.0,
    bevelSize: 0.9,
    bevelSegments: 4,
    curveSegments: 24,
  });
  geo.translate(0, 0, -4.5);
  return geo;
}

const templateCache = new Map<string, PieceBuild>();

/**
 * Builds one piece at the origin, standing on its base. Each type, side and finish is
 * built once and cached; every piece on the board is a clone that shares the geometry and
 * materials, so rebuilding a set is cheap. Cloned pieces own no assets and must not dispose them.
 */
export function buildPiece(type: string, side: Side, set: PieceSetName = 'ivory'): PieceBuild {
  const key = `${type}|${side}|${set}`;
  let template = templateCache.get(key);
  if (!template) {
    template = buildTemplate(type, side, set);
    templateCache.set(key, template);
  }
  return { group: template.group.clone(true), materials: [], body: template.body };
}

function buildTemplate(type: string, side: Side, set: PieceSetName): PieceBuild {
  const group = new THREE.Group();
  // The millimetre geometry lives in a child scaled to board units, so the outer group stays free for animation.
  const root = new THREE.Group();
  root.scale.setScalar(SCALE);
  group.add(root);

  const body = finish(side, set);
  const materials: THREE.Material[] = [body];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };

  // A smooth spline through the profile gives the flowing curves of a turned piece.
  const profile = PROFILES[type] ?? PROFILES['p'];
  const curve = new THREE.SplineCurve(profile.map(([r, h]) => new THREE.Vector2(r, h)));
  const points = curve
    .getPoints(profile.length * 8)
    .map((p) => new THREE.Vector2(Math.max(0, p.x), Math.max(0, p.y)));
  const turned = new THREE.LatheGeometry(points, 128);
  const flute = FLUTES[type];
  if (flute) {
    fluteGeometry(turned, flute.count, flute.depth, flute.band);
  }
  add(turned, body);

  // Gold bands, as on a premium set.
  const bandMat = gold();
  materials.push(bandMat);
  for (const [h, r] of BANDS[type] ?? []) {
    const band = add(new THREE.TorusGeometry(r, 0.45, 12, 72), bandMat, 0, h, 0);
    band.rotation.x = Math.PI / 2;
  }

  // Felt pad under the base, so the piece sits on the board like a real set.
  const felt = new THREE.MeshStandardMaterial({ color: 0x3a2e28, roughness: 1 });
  materials.push(felt);
  add(new THREE.CylinderGeometry(18.6, 18.6, 0.6, 48), felt, 0, 0.3, 0);

  // Carved bead rings on the body, in the body finish.
  const bead = (h: number, r: number, tube = 0.7) => {
    const ring = add(new THREE.TorusGeometry(r, tube, 14, 72), body, 0, h, 0);
    ring.rotation.x = Math.PI / 2;
  };
  const goldAccent = (): THREE.MeshPhysicalMaterial => {
    const m = gold();
    materials.push(m);
    return m;
  };

  if (type === 'p') {
    bead(33, 6.4, 0.6);
    bead(41, 9.6, 0.7);
  }

  if (type === 'n') {
    // Horse head: the extruded silhouette, a mane ridge along the neck, eye and ears.
    add(knightHead(), body);
    // Mane: dense serrated ridges down the back of the neck, in two offset rows as on the photo.
    const ridge = new THREE.ConeGeometry(1.1, 3.6, 6);
    for (let y = 26; y <= 60; y += 2.1) {
      const row = Math.round((y - 26) / 2.1) % 2;
      const t = add(ridge, body, -14.4 + (row ? 0.9 : 0) - (y > 52 ? 0.5 : 0), y, row ? 1.6 : -1.6);
      t.rotation.z = Math.PI / 2 + 0.3;
      const t2 = add(ridge, body, -14.4 + (row ? 0.9 : 0) - (y > 52 ? 0.5 : 0), y, 0);
      t2.rotation.z = Math.PI / 2 + 0.3;
    }
    // Carved grooves on the head: jaw, cheek, neck muscle and brow, drawn on the front face.
    const grooveMat = new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 0.6 });
    materials.push(grooveMat);
    const groove = (pts: [number, number][], radius = 0.45) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 4.7)));
      add(new THREE.TubeGeometry(curve, 24, radius, 6, false), grooveMat);
    };
    groove([[12.2, 54.8], [9.0, 53.9], [6.2, 52.6]]);                 // mouth line
    groove([[9.0, 57.8], [8.2, 52.0], [7.6, 46.0], [9.4, 41.6], [10.8, 38.0]]); // cheek
    groove([[7.4, 46.0], [5.0, 40.0], [3.6, 33.5], [3.2, 27.0]]);      // neck muscle
    groove([[8.6, 40.0], [7.2, 34.0], [7.0, 28.5]], 0.38);             // second neck line
    groove([[8.0, 61.4], [4.2, 60.2], [0.2, 58.4]], 0.4);              // brow
    // Ear: a small inner hollow near the tip.
    add(new THREE.SphereGeometry(1.1, 10, 8), grooveMat, -2.9, 63.7, 3.4);
    // Glossy dark eye with a socket ring, and a nostril near the muzzle.
    const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x0a0806, roughness: 0.1, clearcoat: 1 });
    materials.push(eyeMat);
    add(new THREE.SphereGeometry(1.5, 14, 10), eyeMat, 11.0, 59.5, 4.8);
    add(new THREE.SphereGeometry(0.9, 12, 8), eyeMat, 13.6, 58.6, 3.0);
    // Neck collar, where the head meets the turned base.
    add(new THREE.CylinderGeometry(9.6, 10.5, 3, 48), body, 0, 21, 0);
  }

  if (type === 'r') {
    // Battlements on a beaded crown.
    bead(36, 13.4, 0.7);
    bead(47, 13.6, 0.8);
    const merlon = new THREE.BoxGeometry(5, 9, 5);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      add(merlon, body, Math.cos(a) * 9.5, 52.5, Math.sin(a) * 9.5);
    }
    const gem = goldAccent();
    add(new THREE.SphereGeometry(1.4, 12, 10), gem, 0, 44, 13.2);
  }

  if (type === 'b') {
    // Beaded mitre with a gold finial and the traditional diagonal slit.
    bead(62, 9.8, 0.6);
    bead(69, 7.5, 0.5);
    const slitMat = new THREE.MeshStandardMaterial({ color: 0x0c0907, roughness: 0.5 });
    materials.push(slitMat);
    const slit = add(new THREE.BoxGeometry(1.4, 10, 6), slitMat, 0, 64, 0);
    slit.rotation.z = 0.5;
    add(new THREE.SphereGeometry(2.6, 16, 12), goldAccent(), 0, 73.5, 0);
  }

  if (type === 'q') {
    // Layered crown: a bead ring, eight gold balls with spikes between them, and a finial.
    bead(72, 13.4, 0.7);
    const gem = goldAccent();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      add(new THREE.SphereGeometry(2.8, 18, 14), gem, Math.cos(a) * 9, 78, Math.sin(a) * 9);
      const sa = a + Math.PI / 8;
      add(new THREE.ConeGeometry(1.5, 7, 10), gem, Math.cos(sa) * 9.2, 80, Math.sin(sa) * 9.2);
    }
    add(new THREE.SphereGeometry(4.5, 20, 16), gem, 0, 80, 0);
    add(new THREE.SphereGeometry(2.2, 14, 10), gem, 0, 86, 0);
  }

  if (type === 'k') {
    // Beaded crown ring under a gold cross with finials at each end.
    bead(88.5, 13, 0.8);
    bead(9, 15.4, 0.7);
    bead(14, 13.2, 0.6);
    const gem = goldAccent();
    add(new THREE.BoxGeometry(3.5, 13, 3.5), gem, 0, 95.5, 0);
    add(new THREE.BoxGeometry(16, 3.5, 3.5), gem, 0, 94.5, 0);
    add(new THREE.SphereGeometry(1.6, 12, 10), gem, 0, 102, 0);
    add(new THREE.SphereGeometry(1.6, 12, 10), gem, 8, 94.5, 0);
    add(new THREE.SphereGeometry(1.6, 12, 10), gem, -8, 94.5, 0);
  }

  return { group, materials, body };
}
