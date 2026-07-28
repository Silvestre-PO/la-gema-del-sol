// 32x32 character frames. Sheet layout: 3 columns (walk frames) x 4 rows.
// Row order is down, left, right, up -> frame number = row * 3 + column.
import { Canvas } from './canvas.mjs';
import { CHARACTERS } from './palette.mjs';

export const FRAME_SIZE = 32;
export const FRAMES_PER_DIRECTION = 3;
export const DIRECTIONS = ['down', 'left', 'right', 'up'];

const CENTER = 16;

function drawHead(cell, p, direction, top, headgear) {
  cell.fill(CENTER - 4, top, 8, 8, p.skin);
  cell.outline(CENTER - 4, top, 8, 8, p.outline);
  if (direction === 'up') {
    cell.fill(CENTER - 3, top + 1, 6, 5, p.hair);
  } else {
    cell.fill(CENTER - 3, top + 1, 6, 2, p.hair);
    if (direction === 'down') {
      cell.set(CENTER - 2, top + 4, p.outline);
      cell.set(CENTER + 1, top + 4, p.outline);
      cell.hLine(CENTER - 1, top + 6, 2, p.skinShade);
    } else {
      const side = direction === 'left' ? -1 : 1;
      cell.set(CENTER + side * 2, top + 4, p.outline);
      cell.vLine(CENTER - side * 3, top + 1, 5, p.hair);
      cell.set(CENTER + side * 3, top + 5, p.skinShade);
    }
  }
  if (headgear === 'hat') {
    cell.fill(CENTER - 7, top, 14, 2, p.trim);
    cell.fill(CENTER - 4, top - 3, 8, 3, p.body);
    cell.hLine(CENTER - 4, top - 3, 8, p.bodyShade);
  }
  if (headgear === 'helmet') {
    cell.fill(CENTER - 5, top - 2, 10, 5, p.body);
    cell.hLine(CENTER - 5, top - 2, 10, p.bodyShade);
    cell.fill(CENTER - 1, top - 5, 2, 3, p.trim);
    if (direction !== 'up') cell.hLine(CENTER - 4, top + 3, 8, p.bodyShade);
  }
  if (headgear === 'hood') {
    cell.fill(CENTER - 5, top - 2, 10, 6, p.body);
    cell.hLine(CENTER - 5, top - 2, 10, p.trim);
    if (direction !== 'up') cell.fill(CENTER - 3, top + 2, 6, 4, p.skin);
    if (direction === 'down') {
      cell.set(CENTER - 2, top + 4, p.outline);
      cell.set(CENTER + 1, top + 4, p.outline);
    }
  }
}

function drawTorso(cell, p, build, top) {
  const width = build === 'slim' ? 8 : build === 'wide' ? 12 : 10;
  const x = CENTER - Math.floor(width / 2);
  cell.fill(x, top, width, 8, p.body);
  cell.outline(x, top, width, 8, p.outline);
  cell.vLine(x + width - 2, top + 1, 6, p.bodyShade);
  cell.hLine(x + 1, top + 5, width - 2, p.trim);
  if (build === 'broad') {
    cell.fill(x - 2, top, width + 4, 2, p.body);
    cell.outline(x - 2, top, width + 4, 2, p.outline);
  }
  return { x, width };
}

function drawArms(cell, p, torso, top, direction, frame) {
  const swing = frame === 0 ? 0 : frame === 1 ? 1 : -1;
  if (direction === 'left' || direction === 'right') {
    const side = direction === 'left' ? -1 : 1;
    cell.fill(CENTER + side * 3, top + swing, 2, 5, p.bodyShade);
    cell.set(CENTER + side * 3, top + 5 + swing, p.skin);
    return;
  }
  cell.fill(torso.x - 2, top + Math.max(0, swing), 2, 5, p.body);
  cell.fill(torso.x + torso.width, top + Math.max(0, -swing), 2, 5, p.bodyShade);
  cell.set(torso.x - 2, top + 5 + Math.max(0, swing), p.skin);
  cell.set(torso.x + torso.width + 1, top + 5 + Math.max(0, -swing), p.skin);
}

function drawLegs(cell, p, top, direction, frame) {
  const lift = frame === 0 ? [0, 0] : frame === 1 ? [1, 0] : [0, 1];
  if (direction === 'left' || direction === 'right') {
    const side = direction === 'left' ? -1 : 1;
    const stride = frame === 0 ? 0 : frame === 1 ? 2 : -2;
    cell.fill(CENTER - 3 + side * stride, top, 3, 6 - lift[0], p.bodyShade);
    cell.fill(CENTER, top, 3, 6 - lift[1], p.body);
    cell.fill(CENTER - 3 + side * stride, top + 6 - lift[0], 3, 2, p.boots);
    cell.fill(CENTER, top + 6 - lift[1], 3, 2, p.boots);
    return;
  }
  cell.fill(CENTER - 4, top, 3, 6 - lift[0], p.bodyShade);
  cell.fill(CENTER + 1, top, 3, 6 - lift[1], p.body);
  cell.fill(CENTER - 4, top + 6 - lift[0], 3, 2, p.boots);
  cell.fill(CENTER + 1, top + 6 - lift[1], 3, 2, p.boots);
}

function drawRobe(cell, p, top, frame) {
  // Kaelen: flared robe replaces visible legs; the hem shifts with the walk cycle.
  const sway = frame === 0 ? 0 : frame === 1 ? 1 : -1;
  for (let row = 0; row < 8; row += 1) {
    const width = 8 + Math.floor(row * 0.75);
    const x = CENTER - Math.floor(width / 2) + (row > 4 ? sway : 0);
    cell.fill(x, top + row, width, 1, row % 3 === 2 ? p.bodyShade : p.body);
  }
  cell.hLine(CENTER - 6 + sway, top + 7, 12, p.trim);
}

function drawProp(cell, p, prop, direction, frame) {
  if (prop === 'spear') {
    const x = direction === 'left' ? 9 : 22;
    cell.vLine(x, 4, 22, p.boots);
    cell.diamond(x, 4, 2, p.body);
    return;
  }
  if (prop === 'staff') {
    const x = direction === 'left' ? 9 : 22;
    cell.vLine(x, 6, 21, p.boots);
    cell.disc(x, 5, 2, p.trim);
    if (frame !== 0) cell.set(x, 4, p.trim);
    return;
  }
  if (prop === 'satchel') {
    const x = direction === 'left' ? 8 : 21;
    cell.fill(x, 18, 4, 4, p.trim);
    cell.outline(x, 18, 4, 4, p.outline);
  }
}

function drawFrame(cell, spec, direction, frame) {
  const p = spec.palette;
  const bob = frame === 0 ? 0 : -1;
  const headTop = spec.build === 'tall' ? 4 + bob : 6 + bob;
  const torsoTop = headTop + 8;
  drawProp(cell, p, spec.prop, direction, frame);
  const torso = drawTorso(cell, p, spec.build, torsoTop);
  if (spec.robe) drawRobe(cell, p, torsoTop + 8, frame);
  else drawLegs(cell, p, torsoTop + 8, direction, frame);
  drawArms(cell, p, torso, torsoTop + 1, direction, frame);
  drawHead(cell, p, direction, headTop, spec.headgear);
  // Contact shadow keeps the sprite readable over the dungeon floor.
  cell.fill(CENTER - 5, 30, 10, 1, [0, 0, 0, 70]);
}

export const CHARACTER_SPECS = {
  player: {
    palette: CHARACTERS.player,
    build: 'normal',
    headgear: 'none',
    prop: 'none',
    robe: false,
  },
  marin: {
    palette: CHARACTERS.marin,
    build: 'wide',
    headgear: 'hat',
    prop: 'satchel',
    robe: false,
  },
  aldor: {
    palette: CHARACTERS.aldor,
    build: 'broad',
    headgear: 'helmet',
    prop: 'spear',
    robe: false,
  },
  kaelen: {
    palette: CHARACTERS.kaelen,
    build: 'tall',
    headgear: 'hood',
    prop: 'staff',
    robe: true,
  },
};

/** Builds a 96x128 walk spritesheet for one character. */
export function drawCharacterSheet(name) {
  const spec = CHARACTER_SPECS[name];
  if (!spec) throw new Error(`Unknown character: ${name}`);
  const canvas = new Canvas(FRAMES_PER_DIRECTION * FRAME_SIZE, DIRECTIONS.length * FRAME_SIZE);
  DIRECTIONS.forEach((direction, row) => {
    for (let frame = 0; frame < FRAMES_PER_DIRECTION; frame += 1) {
      drawFrame(canvas.region(frame * FRAME_SIZE, row * FRAME_SIZE), spec, direction, frame);
    }
  });
  return canvas;
}
