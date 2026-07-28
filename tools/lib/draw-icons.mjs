// 32x32 HUD / notification icons.
import { Canvas } from './canvas.mjs';
import { VILLAGE as V, DUNGEON as D, ICONS as I } from './palette.mjs';

export const ICON_SIZE = 32;

function drawGate(icon) {
  icon.fill(4, 4, 24, 25, V.ironDark);
  icon.outline(4, 4, 24, 25, I.outline);
  for (const x of [8, 13, 18, 23]) {
    icon.vLine(x, 6, 21, V.iron);
    icon.vLine(x + 1, 6, 21, V.ironLight);
  }
  icon.hLine(5, 10, 22, V.iron);
  icon.hLine(5, 20, 22, V.iron);
  icon.hLine(4, 28, 24, V.ironLight);
}

function drawAltar(icon) {
  icon.fill(5, 16, 22, 9, D.altar);
  icon.outline(5, 16, 22, 9, I.outline);
  icon.fill(3, 25, 26, 4, D.altarDark);
  icon.outline(3, 25, 26, 4, I.outline);
  icon.hLine(6, 16, 20, D.altarLight);
  icon.diamond(16, 10, 5, D.glow);
  icon.diamond(16, 10, 2, D.altarLight);
  icon.hLine(11, 20, 10, D.altarDark);
}

function drawGem(icon) {
  icon.diamond(16, 16, 11, I.gemDark);
  icon.diamond(16, 16, 9, I.gem);
  icon.diamond(15, 14, 4, I.gemLight);
  icon.set(13, 12, I.gemLight);
  for (let y = -11; y <= 11; y += 1) {
    const span = 11 - Math.abs(y);
    icon.set(16 - span, 16 + y, I.outline);
    icon.set(16 + span, 16 + y, I.outline);
  }
  icon.vLine(16, 7, 18, I.gemDark);
}

function drawTorch(icon) {
  icon.fill(14, 14, 4, 15, V.wood);
  icon.outline(14, 14, 4, 15, I.outline);
  icon.vLine(15, 15, 13, V.woodLight);
  icon.fill(12, 11, 8, 4, V.stoneDark);
  icon.disc(16, 8, 5, V.torchFlame);
  icon.disc(16, 7, 3, V.torchFlameLight);
  icon.set(16, 2, V.torchFlame);
  icon.set(16, 3, V.torchFlameLight);
}

function drawCoin(icon) {
  icon.disc(16, 16, 12, I.outline);
  icon.disc(16, 16, 11, I.goldDark);
  icon.disc(16, 16, 9, I.gold);
  icon.disc(14, 13, 4, I.goldLight);
  icon.fill(14, 11, 4, 11, I.goldDark);
  icon.fill(15, 12, 2, 9, I.goldLight);
}

const DRAWERS = {
  gate: drawGate,
  altar: drawAltar,
  gem: drawGem,
  torch: drawTorch,
  coin: drawCoin,
};

export const ICON_NAMES = Object.keys(DRAWERS);

/** Builds a single 32x32 icon canvas. */
export function drawIcon(name) {
  const draw = DRAWERS[name];
  if (!draw) throw new Error(`Unknown icon: ${name}`);
  const canvas = new Canvas(ICON_SIZE, ICON_SIZE);
  draw(canvas.region(0, 0));
  return canvas;
}
