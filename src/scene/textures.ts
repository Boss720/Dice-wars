import * as THREE from 'three';
import type { FaceValue } from '../engine/types';

export interface DieTextureSet {
  active: Record<FaceValue, THREE.CanvasTexture>;
  sinking: Record<FaceValue, THREE.CanvasTexture>;
  rising: Record<FaceValue, THREE.CanvasTexture>;
  dieEmissive: Record<FaceValue, THREE.CanvasTexture>;
  dieAo: Record<FaceValue, THREE.CanvasTexture>;
  dieBump: Record<FaceValue, THREE.CanvasTexture>;
  dieRoughness: Record<FaceValue, THREE.CanvasTexture>;
  dieMetalness: Record<FaceValue, THREE.CanvasTexture>;
  deckTile: THREE.CanvasTexture;
  deckAo: THREE.CanvasTexture;
  deckBump: THREE.CanvasTexture;
  deckRoughness: THREE.CanvasTexture;
  deckMetalness: THREE.CanvasTexture;
  hazardTrim: THREE.CanvasTexture;
  hazardBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

const PIP_LAYOUTS: Record<FaceValue, Array<[number, number]>> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.26, 0.26],
    [0.5, 0.5],
    [0.74, 0.74],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.26, 0.26],
    [0.74, 0.26],
    [0.5, 0.5],
    [0.26, 0.74],
    [0.74, 0.74],
  ],
  6: [
    [0.27, 0.24],
    [0.73, 0.24],
    [0.27, 0.5],
    [0.73, 0.5],
    [0.27, 0.76],
    [0.73, 0.76],
  ],
};

function configureHdTexture(
  tex: THREE.CanvasTexture,
  maxAniso: number,
  isColorMap: boolean,
  repeat = false,
): THREE.CanvasTexture {
  tex.colorSpace = isColorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

let _resScale = 1;

function createHdCanvas(width: number, height = width): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  size: number;
  height: number;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(128, Math.round(width * _resScale));
  canvas.height = Math.max(64, Math.round(height * _resScale));
  const ctx = canvas.getContext('2d')!;
  if (_resScale !== 1) {
    ctx.scale(_resScale, _resScale);
  }
  return { canvas, ctx, size: width, height };
}

interface FaceColorPalette {
  frameLight: string;
  frameMid: string;
  frameDark: string;
  seam: string;
  plateLight: string;
  plateMid: string;
  plateDark: string;
  trim: string;
  boltLight: string;
  boltMid: string;
  pipInner: string;
  pipMid: string;
  pipOuter: string;
  pipEdge: string;
  emissiveInner: string;
  emissiveOuter: string;
}

const FACE_PALETTES: Record<FaceValue, FaceColorPalette> = {
  1: {
    // Crimson Ruby
    frameLight: '#9e1c38',
    frameMid: '#590d1f',
    frameDark: '#21040b',
    seam: '#170207',
    plateLight: '#991b36',
    plateMid: '#631022',
    plateDark: '#2e060f',
    trim: 'rgba(255, 77, 109, 0.85)',
    boltLight: '#d94866',
    boltMid: '#731d31',
    pipInner: '#ffc2cc',
    pipMid: '#ff1f4c',
    pipOuter: '#d90429',
    pipEdge: '#4c0519',
    emissiveInner: '#ffccd5',
    emissiveOuter: '#ff1e4d',
  },
  2: {
    // Electric Sapphire-Cyan
    frameLight: '#0c7bb3',
    frameMid: '#07456b',
    frameDark: '#031c2e',
    seam: '#02121f',
    plateLight: '#0b74ab',
    plateMid: '#084b73',
    plateDark: '#042338',
    trim: 'rgba(56, 209, 255, 0.85)',
    boltLight: '#38bdf8',
    boltMid: '#0e5880',
    pipInner: '#bae6fd',
    pipMid: '#00c8ff',
    pipOuter: '#0284c7',
    pipEdge: '#082f49',
    emissiveInner: '#bae6fd',
    emissiveOuter: '#00c8ff',
  },
  3: {
    // Neon Viridian Emerald
    frameLight: '#0d8a55',
    frameMid: '#074f30',
    frameDark: '#032114',
    seam: '#02140c',
    plateLight: '#0c824f',
    plateMid: '#085433',
    plateDark: '#042919',
    trim: 'rgba(52, 235, 150, 0.85)',
    boltLight: '#34d399',
    boltMid: '#0f6641',
    pipInner: '#bbf7d0',
    pipMid: '#18f085',
    pipOuter: '#059669',
    pipEdge: '#022c22',
    emissiveInner: '#bbf7d0',
    emissiveOuter: '#18f085',
  },
  4: {
    // Solar Amber-Gold
    frameLight: '#a8690a',
    frameMid: '#633c05',
    frameDark: '#261602',
    seam: '#1a0e01',
    plateLight: '#a1630b',
    plateMid: '#6b4006',
    plateDark: '#301b03',
    trim: 'rgba(255, 198, 41, 0.85)',
    boltLight: '#f59e0b',
    boltMid: '#7a4a08',
    pipInner: '#fef08a',
    pipMid: '#ffb703',
    pipOuter: '#d97706',
    pipEdge: '#451a03',
    emissiveInner: '#fef08a',
    emissiveOuter: '#ffae00',
  },
  5: {
    // Royal Ultraviolet Indigo
    frameLight: '#682ec4',
    frameMid: '#3a1675',
    frameDark: '#160730',
    seam: '#0d041f',
    plateLight: '#6129bd',
    plateMid: '#3e187d',
    plateDark: '#1c093b',
    trim: 'rgba(182, 120, 255, 0.85)',
    boltLight: '#a78bfa',
    boltMid: '#4f2299',
    pipInner: '#e9d5ff',
    pipMid: '#a855f7',
    pipOuter: '#7c3aed',
    pipEdge: '#2e1065',
    emissiveInner: '#e9d5ff',
    emissiveOuter: '#a855f7',
  },
  6: {
    // Hyper Magenta-Fuchsia
    frameLight: '#ad1d7d',
    frameMid: '#630e47',
    frameDark: '#26041b',
    seam: '#170210',
    plateLight: '#a31a75',
    plateMid: '#690f4b',
    plateDark: '#2e0621',
    trim: 'rgba(255, 92, 190, 0.85)',
    boltLight: '#f472b6',
    boltMid: '#7d165b',
    pipInner: '#fbcfe8',
    pipMid: '#ff3ba7',
    pipOuter: '#db2777',
    pipEdge: '#500724',
    emissiveInner: '#fbcfe8',
    emissiveOuter: '#ff3ba7',
  },
};

function createDieFaceTexture(
  face: FaceValue,
  variant: 'active' | 'sinking' | 'rising',
  maxAniso: number,
): THREE.CanvasTexture {
  const size = 1024;
  const { canvas, ctx } = createHdCanvas(size);
  const palette = FACE_PALETTES[face];

  // Outer forged anodized titanium-alloy chamfer frame (uniquely tinted per numbered face)
  const frameGrad = ctx.createLinearGradient(0, 0, size, size);
  if (variant === 'active') {
    frameGrad.addColorStop(0, palette.frameLight);
    frameGrad.addColorStop(0.5, palette.frameMid);
    frameGrad.addColorStop(1, palette.frameDark);
  } else if (variant === 'sinking') {
    frameGrad.addColorStop(0, '#f59e0b');
    frameGrad.addColorStop(0.5, '#9a3412');
    frameGrad.addColorStop(1, '#3b1103');
  } else {
    frameGrad.addColorStop(0, '#2dd4bf');
    frameGrad.addColorStop(0.5, '#0f766e');
    frameGrad.addColorStop(1, '#042626');
  }
  ctx.fillStyle = frameGrad;
  ctx.fillRect(0, 0, size, size);

  // Fine CNC anisotropic brushed metal micro-lines on outer bezel
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.lineWidth = 2;
  for (let i = -size; i < size * 2; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - size * 0.42, size);
    ctx.stroke();
  }

  // Deep machined expansion seam around recessed face plate
  const pad = 58;
  ctx.fillStyle =
    variant === 'active' ? palette.seam : variant === 'sinking' ? '#2c0b02' : '#021c1b';
  ctx.beginPath();
  ctx.roundRect(pad - 10, pad - 10, size - (pad - 10) * 2, size - (pad - 10) * 2, 92);
  ctx.fill();

  // Dark anodized metallic armor plate tinted per face so every number has an unmistakable signature hue
  const plateGrad = ctx.createRadialGradient(
    size * 0.34,
    size * 0.32,
    36,
    size * 0.5,
    size * 0.5,
    size * 0.64,
  );
  if (variant === 'active') {
    plateGrad.addColorStop(0, palette.plateLight);
    plateGrad.addColorStop(0.55, palette.plateMid);
    plateGrad.addColorStop(1, palette.plateDark);
  } else if (variant === 'sinking') {
    plateGrad.addColorStop(0, '#d97706');
    plateGrad.addColorStop(0.6, '#9a3412');
    plateGrad.addColorStop(1, '#451a03');
  } else {
    plateGrad.addColorStop(0, '#14b8a6');
    plateGrad.addColorStop(0.6, '#0f766e');
    plateGrad.addColorStop(1, '#064e3b');
  }

  ctx.fillStyle = plateGrad;
  ctx.beginPath();
  ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, 84);
  ctx.fill();

  // Subtle carbon-weave / micro-machined horizontal lines across face plate
  ctx.strokeStyle =
    variant === 'active'
      ? 'rgba(255, 255, 255, 0.045)'
      : variant === 'sinking'
        ? 'rgba(254, 243, 199, 0.09)'
        : 'rgba(204, 251, 241, 0.09)';
  ctx.lineWidth = 2;
  for (let y = pad; y < size - pad; y += 20) {
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(size - pad, y);
    ctx.stroke();
  }

  // Precision double micro-groove telemetry border in the face's signature accent color
  ctx.strokeStyle =
    variant === 'active'
      ? palette.trim
      : variant === 'sinking'
        ? 'rgba(254, 243, 199, 0.7)'
        : 'rgba(204, 251, 241, 0.65)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(pad + 24, pad + 24, size - (pad + 24) * 2, size - (pad + 24) * 2, 62);
  ctx.stroke();

  // Non-color-only state pattern indicators
  if (variant === 'rising') {
    ctx.strokeStyle = '#99f6e4';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [cx, cy] of [
      [164, 164],
      [size - 164, 164],
      [164, size - 164],
      [size - 164, size - 164],
    ]) {
      ctx.beginPath();
      ctx.moveTo(cx - 30, cy + 18);
      ctx.lineTo(cx, cy - 16);
      ctx.lineTo(cx + 30, cy + 18);
      ctx.stroke();
    }
  } else if (variant === 'sinking') {
    ctx.save();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 16;
    ctx.setLineDash([54, 34]);
    ctx.beginPath();
    ctx.roundRect(112, 112, size - 224, size - 224, 48);
    ctx.stroke();
    ctx.restore();
  } else {
    // Active precision torx/hex anodized titanium socket bolts in corners
    for (const [rx, ry] of [
      [134, 134],
      [size - 134, 134],
      [134, size - 134],
      [size - 134, size - 134],
    ]) {
      const boltGrad = ctx.createLinearGradient(rx - 22, ry - 22, rx + 22, ry + 22);
      boltGrad.addColorStop(0, palette.boltLight);
      boltGrad.addColorStop(0.5, palette.boltMid);
      boltGrad.addColorStop(1, palette.frameDark);
      ctx.fillStyle = boltGrad;
      ctx.beginPath();
      ctx.arc(rx, ry, 21, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#05080f';
      ctx.beginPath();
      ctx.arc(rx, ry, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // High-contrast 3D recessed pips transformed into razor-sharp, blazing bright sci-fi light emitters
  const pips = PIP_LAYOUTS[face];
  for (const [px, py] of pips) {
    const x = px * size;
    const y = py * size;
    const radius = face === 1 ? 136 : 82;

    // Deep ambient occlusion crevice around pip housing so the bright light stands out sharply
    ctx.fillStyle = 'rgba(1, 4, 12, 0.92)';
    ctx.beginPath();
    ctx.arc(x, y, radius + 22, 0, Math.PI * 2);
    ctx.fill();

    // Machined dark gunmetal-chrome bezel ring framing the light
    const collarGrad = ctx.createLinearGradient(x - radius, y - radius, x + radius, y + radius);
    collarGrad.addColorStop(0, '#94a3b8');
    collarGrad.addColorStop(0.5, '#334155');
    collarGrad.addColorStop(1, '#050811');
    ctx.fillStyle = collarGrad;
    ctx.beginPath();
    ctx.arc(x, y, radius + 10, 0, Math.PI * 2);
    ctx.fill();

    if (face === 1) {
      // Blazing crimson-white plasma beacon for special Ones rule
      const coreGrad = ctx.createRadialGradient(x, y, 8, x, y, radius);
      coreGrad.addColorStop(0, '#ffffff');
      coreGrad.addColorStop(0.28, palette.pipInner);
      coreGrad.addColorStop(0.62, palette.pipMid);
      coreGrad.addColorStop(0.92, palette.pipOuter);
      coreGrad.addColorStop(1, palette.pipEdge);
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();

      // Luminous laser target reticle ring
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(x, y, radius - 34, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Blazing high-output LED / plasma light lens tinted to match each numbered face
      const pipGrad = ctx.createRadialGradient(x, y, 6, x, y, radius);
      if (variant === 'sinking') {
        pipGrad.addColorStop(0, '#ffffff');
        pipGrad.addColorStop(0.42, '#fef08a');
        pipGrad.addColorStop(0.76, '#facc15');
        pipGrad.addColorStop(0.94, '#d97706');
        pipGrad.addColorStop(1, '#451a03');
      } else if (variant === 'rising') {
        pipGrad.addColorStop(0, '#ffffff');
        pipGrad.addColorStop(0.42, '#a7f3d0');
        pipGrad.addColorStop(0.76, '#34d399');
        pipGrad.addColorStop(0.94, '#0d9488');
        pipGrad.addColorStop(1, '#064e3b');
      } else {
        pipGrad.addColorStop(0, '#ffffff');
        pipGrad.addColorStop(0.32, palette.pipInner);
        pipGrad.addColorStop(0.7, palette.pipMid);
        pipGrad.addColorStop(0.92, palette.pipOuter);
        pipGrad.addColorStop(1, palette.pipEdge);
      }
      ctx.fillStyle = pipGrad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();

      // Incandescent inner filament ring
      ctx.strokeStyle = palette.pipInner;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.54, 0, Math.PI * 2);
      ctx.stroke();

      // Crisp hot center emitter diode
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, true);
}

/**
 * Dedicated HDR emissiveMap texture for each die face:
 * Subtle anodized color rim + tightly focused chromatic pip lenses so every numbered face
 * reads unmistakably by its unique hue and crisp bright pip lights even in moody station shadows.
 */
function createDieFaceEmissiveTexture(face: FaceValue, maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);
  const palette = FACE_PALETTES[face];

  // Pure black base shell
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  // Subtle face-tinted anodized glow across recessed plate & crisp colored telemetry border
  const pad = 58;
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = palette.emissiveOuter;
  ctx.beginPath();
  ctx.roundRect(pad + 18, pad + 18, size - (pad + 18) * 2, size - (pad + 18) * 2, 68);
  ctx.fill();

  ctx.globalAlpha = 0.44;
  ctx.strokeStyle = palette.emissiveOuter;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(pad + 24, pad + 24, size - (pad + 24) * 2, size - (pad + 24) * 2, 62);
  ctx.stroke();
  ctx.restore();

  const pips = PIP_LAYOUTS[face];
  for (const [px, py] of pips) {
    const x = px * size;
    const y = py * size;
    const radius = face === 1 ? 132 : 78;

    // Vividly tinted emissive lens core inside each pip socket (rich color halo around crisp bright center)
    const halo = ctx.createRadialGradient(x, y, radius * 0.12, x, y, radius);
    halo.addColorStop(0, '#ffffff');
    halo.addColorStop(0.34, palette.emissiveInner);
    halo.addColorStop(0.76, palette.emissiveOuter);
    halo.addColorStop(1, '#000000');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, true);
}

/**
 * PBR Ambient Occlusion map (aoMap) for die faces:
 * Darkens recessed expansion seams, corner bolt sockets, and the deep crevice collar around pips,
 * while keeping pip light lenses and numerals at 1.0 (white) so light output is unoccluded.
 */
function createDieFaceAoTexture(face: FaceValue, maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  // Base unoccluded surface
  ctx.fillStyle = '#ebebeb';
  ctx.fillRect(0, 0, size, size);

  // Outer bevel frame shadow
  ctx.strokeStyle = '#525252';
  ctx.lineWidth = 28;
  ctx.strokeRect(14, 14, size - 28, size - 28);

  // Deep recessed expansion channel between outer frame and face plate
  const pad = 58;
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.roundRect(pad - 6, pad - 6, size - (pad - 6) * 2, size - (pad - 6) * 2, 88);
  ctx.stroke();

  // Engraved inner telemetry groove occlusion
  ctx.strokeStyle = '#404040';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(pad + 24, pad + 24, size - (pad + 24) * 2, size - (pad + 24) * 2, 62);
  ctx.stroke();

  // Corner bolt socket occlusion
  for (const [rx, ry] of [
    [134, 134],
    [size - 134, 134],
    [134, size - 134],
    [size - 134, size - 134],
  ]) {
    const boltAo = ctx.createRadialGradient(rx, ry, 6, rx, ry, 28);
    boltAo.addColorStop(0, '#101010');
    boltAo.addColorStop(0.65, '#383838');
    boltAo.addColorStop(1, '#ebebeb');
    ctx.fillStyle = boltAo;
    ctx.beginPath();
    ctx.arc(rx, ry, 28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crevice AO ring around each pip housing (with pure white 1.0 center so pip lights never dim)
  const pips = PIP_LAYOUTS[face];
  for (const [px, py] of pips) {
    const x = px * size;
    const y = py * size;
    const radius = face === 1 ? 142 : 88;
    const ringAo = ctx.createRadialGradient(x, y, radius - 4, x, y, radius + 28);
    ringAo.addColorStop(0, '#ffffff');
    ringAo.addColorStop(0.35, '#181818');
    ringAo.addColorStop(0.7, '#484848');
    ringAo.addColorStop(1, '#ebebeb');
    ctx.fillStyle = ringAo;
    ctx.beginPath();
    ctx.arc(x, y, radius + 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false);
}

/**
 * PBR Ambient Occlusion map (aoMap) for cargo deck tiles:
 * Darkens deep tile perimeter channels, recessed elevator hatch seams, and corner socket bolts.
 */
function createDeckAoTexture(maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  ctx.fillStyle = '#e5e5e5';
  ctx.fillRect(0, 0, size, size);

  // Deep outer tile channel ambient occlusion
  ctx.strokeStyle = '#121212';
  ctx.lineWidth = 42;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  // Recessed elevator hatch seam occlusion
  ctx.strokeStyle = '#242424';
  ctx.lineWidth = 24;
  ctx.strokeRect(104, 104, size - 208, size - 208);

  // Subtle tread groove occlusion
  ctx.strokeStyle = '#787878';
  ctx.lineWidth = 10;
  ctx.save();
  ctx.beginPath();
  ctx.rect(128, 128, size - 256, size - 256);
  ctx.clip();
  for (let i = -size; i < size * 2; i += 76) {
    ctx.beginPath();
    ctx.moveTo(i, 128);
    ctx.lineTo(i - 240, size - 128);
    ctx.stroke();
  }
  ctx.restore();

  // Corner bolt socket occlusion
  for (const [bx, by] of [
    [68, 68],
    [size - 68, 68],
    [68, size - 68],
    [size - 68, size - 68],
  ]) {
    const aoGrad = ctx.createRadialGradient(bx, by, 4, bx, by, 26);
    aoGrad.addColorStop(0, '#0d0d0d');
    aoGrad.addColorStop(0.65, '#363636');
    aoGrad.addColorStop(1, '#e5e5e5');
    ctx.fillStyle = aoGrad;
    ctx.beginPath();
    ctx.arc(bx, by, 26, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false, true);
}

function createDieFaceBumpTexture(face: FaceValue, maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  // Raised outer titanium frame
  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, size, size);

  // Fine brushed metal grooves in outer frame
  ctx.strokeStyle = '#a8a8a8';
  ctx.lineWidth = 3;
  for (let i = -size; i < size * 2; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - size * 0.42, size);
    ctx.stroke();
  }

  // Deep recessed expansion seam
  const pad = 58;
  ctx.fillStyle = '#1c1c1c';
  ctx.beginPath();
  ctx.roundRect(pad - 10, pad - 10, size - (pad - 10) * 2, size - (pad - 10) * 2, 92);
  ctx.fill();

  // Raised smooth armor face plate
  ctx.fillStyle = '#e4e4e4';
  ctx.beginPath();
  ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, 84);
  ctx.fill();

  // Micro-machined horizontal surface texture on plate
  ctx.strokeStyle = '#d4d4d4';
  ctx.lineWidth = 2;
  for (let y = pad; y < size - pad; y += 24) {
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(size - pad, y);
    ctx.stroke();
  }

  // Engraved inner telemetry groove
  ctx.strokeStyle = '#484848';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.roundRect(pad + 24, pad + 24, size - (pad + 24) * 2, size - (pad + 24) * 2, 62);
  ctx.stroke();

  // Corner bolt relief
  for (const [rx, ry] of [
    [134, 134],
    [size - 134, 134],
    [134, size - 134],
    [size - 134, size - 134],
  ]) {
    ctx.fillStyle = '#f4f4f4';
    ctx.beginPath();
    ctx.arc(rx, ry, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#202020';
    ctx.beginPath();
    ctx.arc(rx, ry, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  // Deeply recessed spherical pip cavities with raised chrome collar rims
  const pips = PIP_LAYOUTS[face];
  for (const [px, py] of pips) {
    const x = px * size;
    const y = py * size;
    const radius = face === 1 ? 142 : 88;

    // Raised metallic collar rim
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, radius + 12, 0, Math.PI * 2);
    ctx.fill();

    // Concave pip depth gradient
    const depthGrad = ctx.createRadialGradient(x, y, 6, x, y, radius);
    depthGrad.addColorStop(0, '#040404');
    depthGrad.addColorStop(0.65, '#1e1e1e');
    depthGrad.addColorStop(0.88, '#4a4a4a');
    depthGrad.addColorStop(1, '#969696');
    ctx.fillStyle = depthGrad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false);
}

function createDieFaceRoughnessTexture(face: FaceValue, maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  // Brushed metallic outer frame (low roughness ~0.26 for crisp metallic reflection)
  ctx.fillStyle = '#424242';
  ctx.fillRect(0, 0, size, size);

  // Satin armor face plate (controlled roughness ~0.48 so light diffuses smoothly without blowing out)
  const pad = 58;
  ctx.fillStyle = '#7a7a7a';
  ctx.beginPath();
  ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, 84);
  ctx.fill();

  // Mirror-polished chrome pip collars & glossy optical pip cores
  const pips = PIP_LAYOUTS[face];
  for (const [px, py] of pips) {
    const x = px * size;
    const y = py * size;
    const radius = face === 1 ? 142 : 88;

    // Polished metallic collar (~0.14)
    ctx.fillStyle = '#242424';
    ctx.beginPath();
    ctx.arc(x, y, radius + 12, 0, Math.PI * 2);
    ctx.fill();

    // Glossy optical pip well (~0.10)
    ctx.fillStyle = '#181818';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false);
}

function createDieFaceMetalnessTexture(face: FaceValue, maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  // Outer forged titanium frame is pure metal (~0.94)
  ctx.fillStyle = '#f0f0f0';
  ctx.fillRect(0, 0, size, size);

  // Inner anodized ceramic-titanium composite plate is semi-metallic (~0.28)
  const pad = 58;
  ctx.fillStyle = '#474747';
  ctx.beginPath();
  ctx.roundRect(pad, pad, size - pad * 2, size - pad * 2, 84);
  ctx.fill();

  // Corner titanium bolts are pure metal (1.0)
  for (const [rx, ry] of [
    [134, 134],
    [size - 134, 134],
    [134, size - 134],
    [size - 134, size - 134],
  ]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(rx, ry, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  // Machined pip collars are pure chrome metal (1.0), inner optical lens wells are dielectric glass (~0.12)
  const pips = PIP_LAYOUTS[face];
  for (const [px, py] of pips) {
    const x = px * size;
    const y = py * size;
    const radius = face === 1 ? 142 : 88;

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, radius + 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#202020';
    ctx.beginPath();
    ctx.arc(x, y, radius - 2, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false);
}

function createDeckTileTexture(maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  // Deep machined titanium-steel deck plate gradient
  const bgGrad = ctx.createLinearGradient(0, 0, size, size);
  bgGrad.addColorStop(0, '#27384f');
  bgGrad.addColorStop(0.5, '#192434');
  bgGrad.addColorStop(1, '#0e1520');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, size, size);

  // Fine brushed anisotropic metallic grain
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.024)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(0, (i * 4.3) % size, size, 2);
  }

  // Outer heavy bevel channel
  ctx.strokeStyle = '#05080d';
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, size - 26, size - 26);

  // Machined metallic highlight inner frame
  ctx.strokeStyle = '#476285';
  ctx.lineWidth = 8;
  ctx.strokeRect(38, 38, size - 76, size - 76);

  // Recessed inner elevator hatch perimeter
  const hatchGrad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    40,
    size * 0.5,
    size * 0.5,
    size * 0.45,
  );
  hatchGrad.addColorStop(0, '#182436');
  hatchGrad.addColorStop(1, '#0f1724');
  ctx.fillStyle = hatchGrad;
  ctx.fillRect(104, 104, size - 208, size - 208);

  ctx.strokeStyle = '#4c698f';
  ctx.lineWidth = 10;
  ctx.strokeRect(104, 104, size - 208, size - 208);

  // Precision diamond/ribbed anti-slip metallic tread inside hatch
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 9;
  ctx.save();
  ctx.beginPath();
  ctx.rect(128, 128, size - 256, size - 256);
  ctx.clip();
  for (let i = -size; i < size * 2; i += 76) {
    ctx.beginPath();
    ctx.moveTo(i, 128);
    ctx.lineTo(i - 240, size - 128);
    ctx.stroke();
  }
  ctx.restore();

  // Luminous subtle cyan docking crosshair & magnetic lock ring
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 114, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(size / 2 - 150, size / 2);
  ctx.lineTo(size / 2 - 75, size / 2);
  ctx.moveTo(size / 2 + 75, size / 2);
  ctx.lineTo(size / 2 + 150, size / 2);
  ctx.moveTo(size / 2, size / 2 - 150);
  ctx.lineTo(size / 2, size / 2 - 75);
  ctx.moveTo(size / 2, size / 2 + 75);
  ctx.lineTo(size / 2, size / 2 + 150);
  ctx.stroke();

  // Corner recessed titanium socket bolts
  for (const [bx, by] of [
    [68, 68],
    [size - 68, 68],
    [68, size - 68],
    [size - 68, size - 68],
  ]) {
    ctx.fillStyle = '#070b12';
    ctx.beginPath();
    ctx.arc(bx, by, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6482a8';
    ctx.beginPath();
    ctx.arc(bx - 2, by - 2, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, true, true);
}

function createDeckBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  ctx.fillStyle = '#949494';
  ctx.fillRect(0, 0, size, size);

  // Deep outer channel
  ctx.strokeStyle = '#121212';
  ctx.lineWidth = 28;
  ctx.strokeRect(13, 13, size - 26, size - 26);

  // Raised machined inner rim
  ctx.strokeStyle = '#efefef';
  ctx.lineWidth = 10;
  ctx.strokeRect(38, 38, size - 76, size - 76);

  // Recessed hatch plate
  ctx.fillStyle = '#686868';
  ctx.fillRect(104, 104, size - 208, size - 208);

  ctx.strokeStyle = '#e0e0e0';
  ctx.lineWidth = 10;
  ctx.strokeRect(104, 104, size - 208, size - 208);

  // Raised tread ribs
  ctx.strokeStyle = '#c8c8c8';
  ctx.lineWidth = 10;
  ctx.save();
  ctx.beginPath();
  ctx.rect(128, 128, size - 256, size - 256);
  ctx.clip();
  for (let i = -size; i < size * 2; i += 76) {
    ctx.beginPath();
    ctx.moveTo(i, 128);
    ctx.lineTo(i - 240, size - 128);
    ctx.stroke();
  }
  ctx.restore();

  // Engraved center docking ring
  ctx.strokeStyle = '#303030';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 114, 0, Math.PI * 2);
  ctx.stroke();

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false, true);
}

function createDeckRoughnessTexture(maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  // Outer machined rim is polished metallic (~0.24), inner hatch is brushed satin (~0.52)
  ctx.fillStyle = '#3d3d3d';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#858585';
  ctx.fillRect(104, 104, size - 208, size - 208);

  // Polished tread ribs & docking ring catch specular highlights (~0.20)
  ctx.strokeStyle = '#333333';
  ctx.lineWidth = 14;
  ctx.strokeRect(104, 104, size - 208, size - 208);

  ctx.strokeStyle = '#2e2e2e';
  ctx.lineWidth = 9;
  ctx.save();
  ctx.beginPath();
  ctx.rect(128, 128, size - 256, size - 256);
  ctx.clip();
  for (let i = -size; i < size * 2; i += 76) {
    ctx.beginPath();
    ctx.moveTo(i, 128);
    ctx.lineTo(i - 240, size - 128);
    ctx.stroke();
  }
  ctx.restore();

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false, true);
}

function createDeckMetalnessTexture(maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size } = createHdCanvas(1024, 1024);

  // High metallic titanium outer frame (~0.95)
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(0, 0, size, size);

  // Recessed dark seam non-metallic
  ctx.strokeStyle = '#181818';
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, size - 26, size - 26);

  // Inner hatch plate brushed alloy (~0.82)
  ctx.fillStyle = '#d0d0d0';
  ctx.fillRect(104, 104, size - 208, size - 208);

  // Pure chrome raised tread ribs & rim (1.0)
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 12;
  ctx.strokeRect(104, 104, size - 208, size - 208);

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false, true);
}

function createHazardTrimTexture(maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size, height } = createHdCanvas(1024, 256);

  ctx.fillStyle = '#0b101b';
  ctx.fillRect(0, 0, size, height);

  const stripeGrad = ctx.createLinearGradient(0, 0, 0, height);
  stripeGrad.addColorStop(0, '#f59e0b');
  stripeGrad.addColorStop(0.5, '#d97706');
  stripeGrad.addColorStop(1, '#78350f');
  ctx.fillStyle = stripeGrad;

  for (let x = -256; x < size + 256; x += 192) {
    ctx.beginPath();
    ctx.moveTo(x, height);
    ctx.lineTo(x + 88, height);
    ctx.lineTo(x + 192, 0);
    ctx.lineTo(x + 104, 0);
    ctx.closePath();
    ctx.fill();
  }

  // Top & bottom brushed titanium rail lips
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, size, 26);
  ctx.fillRect(0, height - 26, size, 26);

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, true, true);
}

function createHazardBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const { canvas, ctx, size, height } = createHdCanvas(1024, 256);

  ctx.fillStyle = '#606060';
  ctx.fillRect(0, 0, size, height);

  ctx.fillStyle = '#b8b8b8';
  for (let x = -256; x < size + 256; x += 192) {
    ctx.beginPath();
    ctx.moveTo(x, height);
    ctx.lineTo(x + 88, height);
    ctx.lineTo(x + 192, 0);
    ctx.lineTo(x + 104, 0);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, 26);
  ctx.fillRect(0, height - 26, size, 26);

  return configureHdTexture(new THREE.CanvasTexture(canvas), maxAniso, false, true);
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 16, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(2, 6, 14, 0.88)');
  grad.addColorStop(0.58, 'rgba(2, 6, 14, 0.48)');
  grad.addColorStop(1, 'rgba(2, 6, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createDieTextureSet(renderer: THREE.WebGLRenderer, isSoftwareGl = false): DieTextureSet {
  _resScale = isSoftwareGl ? 0.5 : 1;
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const faces: FaceValue[] = [1, 2, 3, 4, 5, 6];
  const active = {} as Record<FaceValue, THREE.CanvasTexture>;
  const sinking = {} as Record<FaceValue, THREE.CanvasTexture>;
  const rising = {} as Record<FaceValue, THREE.CanvasTexture>;
  const dieEmissive = {} as Record<FaceValue, THREE.CanvasTexture>;
  const dieAo = {} as Record<FaceValue, THREE.CanvasTexture>;
  const dieBump = {} as Record<FaceValue, THREE.CanvasTexture>;
  const dieRoughness = {} as Record<FaceValue, THREE.CanvasTexture>;
  const dieMetalness = {} as Record<FaceValue, THREE.CanvasTexture>;

  for (const f of faces) {
    active[f] = createDieFaceTexture(f, 'active', maxAniso);
    sinking[f] = createDieFaceTexture(f, 'sinking', maxAniso);
    rising[f] = createDieFaceTexture(f, 'rising', maxAniso);
    dieEmissive[f] = createDieFaceEmissiveTexture(f, maxAniso);
    dieAo[f] = createDieFaceAoTexture(f, maxAniso);
    dieBump[f] = createDieFaceBumpTexture(f, maxAniso);
    dieRoughness[f] = createDieFaceRoughnessTexture(f, maxAniso);
    dieMetalness[f] = createDieFaceMetalnessTexture(f, maxAniso);
  }

  const deckTile = createDeckTileTexture(maxAniso);
  const deckAo = createDeckAoTexture(maxAniso);
  const deckBump = createDeckBumpTexture(maxAniso);
  const deckRoughness = createDeckRoughnessTexture(maxAniso);
  const deckMetalness = createDeckMetalnessTexture(maxAniso);
  const hazardTrim = createHazardTrimTexture(maxAniso);
  const hazardBump = createHazardBumpTexture(maxAniso);
  const contactShadow = createContactShadowTexture();

  return {
    active,
    sinking,
    rising,
    dieEmissive,
    dieAo,
    dieBump,
    dieRoughness,
    dieMetalness,
    deckTile,
    deckAo,
    deckBump,
    deckRoughness,
    deckMetalness,
    hazardTrim,
    hazardBump,
    contactShadow,
    dispose: () => {
      for (const f of faces) {
        active[f].dispose();
        sinking[f].dispose();
        rising[f].dispose();
        dieEmissive[f].dispose();
        dieAo[f].dispose();
        dieBump[f].dispose();
        dieRoughness[f].dispose();
        dieMetalness[f].dispose();
      }
      deckTile.dispose();
      deckAo.dispose();
      deckBump.dispose();
      deckRoughness.dispose();
      deckMetalness.dispose();
      hazardTrim.dispose();
      hazardBump.dispose();
      contactShadow.dispose();
    },
  };
}
