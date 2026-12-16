import * as THREE from 'three';

export type BoardThemeName = 'walnut' | 'marble' | 'ebony' | 'emerald';
export type PieceFinish = 'ivory' | 'marble';

/** Colours of the room around the board. They change with the board finish. */
export interface RoomPalette {
  /** Backdrop gradient: centre, middle and edge. */
  backA: string;
  backB: string;
  backC: string;
  /** Table under the board: centre, middle and edge. */
  tableA: string;
  tableB: string;
  tableC: string;
  /** Soft light pool on the table. */
  pool: string;
  /** Accent for the interface: buttons, labels and highlights. */
  accent: string;
  accentHi: string;
  accentRgb: string;
  /** Colour of the page's drifting glow. */
  aurora: string;
}

export interface BoardTheme {
  name: BoardThemeName;
  label: string;
  light: string;
  dark: string;
  frame: string;
  grain: 'wood' | 'marble';
  veins: string;
  roughness: number;
  clearcoat: number;
  room: RoomPalette;
}

export const BOARD_THEMES: BoardTheme[] = [
  {
    name: 'walnut',
    label: 'Walnut & Maple',
    light: '#dcbc8a',
    dark: '#5a3620',
    frame: '#3b2316',
    grain: 'wood',
    veins: '#2a1609',
    roughness: 0.38,
    clearcoat: 0.6,
    room: {
      backA: '#4a3322',
      backB: '#1d1511',
      backC: '#070504',
      tableA: '#3a2719',
      tableB: '#22160e',
      tableC: '#100a07',
      pool: '#ffd6a0',
      accent: '#c9a46a',
      accentHi: '#f0d28a',
      accentRgb: '201, 164, 106',
      aurora: '#8a5a2b',
    },
  },
  {
    name: 'marble',
    label: 'Carrara & Black Marble',
    light: '#efebe3',
    dark: '#202326',
    frame: '#2a2c30',
    grain: 'marble',
    veins: '#ffffff',
    roughness: 0.2,
    clearcoat: 1,
    room: {
      backA: '#33404e',
      backB: '#171c23',
      backC: '#07090c',
      tableA: '#2a313b',
      tableB: '#1a1f26',
      tableC: '#0b0e12',
      pool: '#dfe9ff',
      accent: '#b9c6d8',
      accentHi: '#eef3fb',
      accentRgb: '185, 198, 216',
      aurora: '#4d6a8c',
    },
  },
  {
    name: 'ebony',
    label: 'Ebony & Ivory',
    light: '#ebe0c6',
    dark: '#171210',
    frame: '#120d0b',
    grain: 'wood',
    veins: '#050302',
    roughness: 0.22,
    clearcoat: 1,
    room: {
      backA: '#3a3530',
      backB: '#15120f',
      backC: '#060505',
      tableA: '#2a2622',
      tableB: '#171412',
      tableC: '#0b0a09',
      pool: '#fff1d6',
      accent: '#e8dcc0',
      accentHi: '#fff6e2',
      accentRgb: '232, 220, 192',
      aurora: '#6b5c44',
    },
  },
  {
    name: 'emerald',
    label: 'Emerald & Cream',
    light: '#f1e8d2',
    dark: '#2d6a50',
    frame: '#1f4a37',
    grain: 'marble',
    veins: '#e9f5ee',
    roughness: 0.26,
    clearcoat: 0.9,
    room: {
      backA: '#18463a',
      backB: '#0b2620',
      backC: '#03100c',
      tableA: '#153a2f',
      tableB: '#0c2620',
      tableC: '#06140f',
      pool: '#bff5d6',
      accent: '#7fd1a6',
      accentHi: '#c4f5da',
      accentRgb: '127, 209, 166',
      aurora: '#2f8a68',
    },
  },
];

/** Light and accent for each piece finish. Pieces tint the beam, the dust and the accent. */
export const PIECE_LIGHT: Record<PieceFinish, { beam: string; dust: string; accent?: string; accentRgb?: string }> = {
  ivory: { beam: '#ffe2b0', dust: '#ffd9a0' },
  marble: { beam: '#fff3cf', dust: '#ffe08a', accent: '#f2d27a', accentRgb: '242, 210, 122' },
};

/** Draws an 8x8 board texture with grain (wood) or veining (marble). Row 0 of the canvas is rank 8. */
export function boardTexture(theme: BoardTheme): THREE.CanvasTexture {
  const size = 1024;
  const cell = size / 8;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const light = (file + rank) % 2 === 1;
      ctx.fillStyle = light ? theme.light : theme.dark;
      ctx.fillRect(file * cell, (7 - rank) * cell, cell, cell);
    }
  }

  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  if (theme.grain === 'wood') {
    // Long, soft grain lines running across the board.
    for (let i = 0; i < 420; i++) {
      const y = rand() * size;
      const x = rand() * size;
      const len = 120 + rand() * 360;
      ctx.strokeStyle = `rgba(0,0,0,${0.03 + rand() * 0.07})`;
      ctx.lineWidth = 0.6 + rand() * 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + len * 0.3, y + (rand() - 0.5) * 10, x + len * 0.6, y + (rand() - 0.5) * 10, x + len, y);
      ctx.stroke();
    }
  } else {
    // Veins that wander across the squares.
    for (let i = 0; i < 46; i++) {
      const x = rand() * size;
      const y = rand() * size;
      ctx.strokeStyle = theme.veins;
      ctx.globalAlpha = 0.08 + rand() * 0.14;
      ctx.lineWidth = 0.8 + rand() * 3.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(
        x + (rand() - 0.5) * 380,
        y + (rand() - 0.5) * 380,
        x + (rand() - 0.5) * 380,
        y + (rand() - 0.5) * 380,
        x + (rand() - 0.5) * 420,
        y + (rand() - 0.5) * 420,
      );
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
