// 16x16 tileset: 4 columns x 2 rows. Tile index = row * 4 + column (0-based),
// Tiled GID = index + 1 with firstgid 1.
import { Canvas, mulberry32 } from './canvas.mjs';
import { VILLAGE as V, DUNGEON as D } from './palette.mjs';

export const TILE_SIZE = 16;
export const TILESET_COLUMNS = 4;

export const TILE_INDEX = {
  grass: 0,
  path: 1,
  wall: 2,
  shop: 3,
  gateClosed: 4,
  dungeonFloor: 5,
  dungeonWall: 6,
  altar: 7,
};

function speckle(tile, seed, colors, density) {
  const random = mulberry32(seed);
  for (let y = 0; y < TILE_SIZE; y += 1) {
    for (let x = 0; x < TILE_SIZE; x += 1) {
      if (random() < density) tile.set(x, y, colors[Math.floor(random() * colors.length)]);
    }
  }
}

function drawGrass(tile) {
  tile.fill(0, 0, TILE_SIZE, TILE_SIZE, V.grass);
  speckle(tile, 11, [V.grassDark, V.grassLight], 0.22);
  // Tufts of grass with more natural variation
  for (const [x, y] of [
    [2, 3], [7, 2], [12, 5], [4, 10], [9, 12], [14, 9], [1, 14], [11, 14],
  ]) {
    tile.vLine(x, y, 2, V.grassDark);
    tile.set(x, y, V.grassLight);
    tile.set(x + 1, y + 1, V.grassDark);
  }
  // Subtle shadow patches for depth
  tile.set(5, 7, V.grassDark);
  tile.set(6, 7, V.grassDark);
  tile.set(10, 3, V.grassDark);
  tile.set(11, 3, V.grassDark);
}

function drawPath(tile) {
  tile.fill(0, 0, TILE_SIZE, TILE_SIZE, V.path);
  speckle(tile, 22, [V.pathDark, V.pathLight], 0.15);
  // Cobblestone pattern: rounded stones with mortar lines
  tile.hLine(0, 4, TILE_SIZE, V.pathDark);
  tile.hLine(0, 8, TILE_SIZE, V.pathDark);
  tile.hLine(0, 12, TILE_SIZE, V.pathDark);
  for (const x of [4, 10]) tile.vLine(x, 0, 4, V.pathDark);
  for (const x of [2, 7, 13]) tile.vLine(x, 5, 3, V.pathDark);
  for (const x of [5, 11]) tile.vLine(x, 9, 3, V.pathDark);
  for (const x of [3, 8, 14]) tile.vLine(x, 13, 3, V.pathDark);
  // Highlights on top of each stone
  tile.hLine(1, 1, 3, V.pathLight);
  tile.hLine(5, 1, 4, V.pathLight);
  tile.hLine(11, 1, 4, V.pathLight);
  tile.hLine(3, 5, 3, V.pathLight);
  tile.hLine(8, 5, 4, V.pathLight);
  tile.hLine(1, 9, 3, V.pathLight);
  tile.hLine(6, 9, 4, V.pathLight);
  tile.hLine(12, 9, 3, V.pathLight);
}

function drawWall(tile) {
  tile.fill(0, 0, TILE_SIZE, TILE_SIZE, V.stone);
  speckle(tile, 33, [V.stoneDark, V.stoneLight], 0.1);
  tile.hLine(0, 0, TILE_SIZE, V.stoneLight);
  tile.hLine(0, 5, TILE_SIZE, V.stoneDark);
  tile.hLine(0, 10, TILE_SIZE, V.stoneDark);
  tile.hLine(0, 15, TILE_SIZE, V.stoneDark);
  tile.vLine(7, 1, 4, V.stoneDark);
  tile.vLine(3, 6, 4, V.stoneDark);
  tile.vLine(11, 6, 4, V.stoneDark);
  tile.vLine(7, 11, 4, V.stoneDark);
}

function drawShop(tile) {
  tile.fill(0, 0, TILE_SIZE, TILE_SIZE, V.wood);
  speckle(tile, 44, [V.woodLight], 0.08);
  // Striped awning on top, shuttered window below.
  for (let x = 0; x < TILE_SIZE; x += 1) {
    const stripe = Math.floor(x / 2) % 2 === 0 ? V.awning : V.awningLight;
    tile.vLine(x, 0, 4, stripe);
  }
  tile.hLine(0, 4, TILE_SIZE, V.stoneDark);
  tile.fill(3, 7, 10, 6, V.window);
  tile.outline(3, 7, 10, 6, V.stoneDark);
  tile.vLine(8, 7, 6, V.wood);
  tile.hLine(0, 15, TILE_SIZE, V.stoneDark);
}

function drawGateClosed(tile) {
  tile.fill(0, 0, TILE_SIZE, TILE_SIZE, V.ironDark);
  // Vertical bars with rivets, framed by lighter iron.
  for (const x of [3, 7, 11]) {
    tile.vLine(x, 1, 14, V.iron);
    tile.vLine(x + 1, 1, 14, V.ironLight);
    tile.set(x, 4, V.ironLight);
    tile.set(x, 11, V.ironLight);
  }
  tile.hLine(0, 0, TILE_SIZE, V.ironLight);
  tile.hLine(0, 5, TILE_SIZE, V.iron);
  tile.hLine(0, 10, TILE_SIZE, V.iron);
  tile.hLine(0, 15, TILE_SIZE, V.ironLight);
}

function drawDungeonFloor(tile) {
  tile.fill(0, 0, TILE_SIZE, TILE_SIZE, D.floor);
  speckle(tile, 55, [D.floorDark, D.floorLight], 0.14);
  tile.hLine(0, 0, TILE_SIZE, D.floorDark);
  tile.vLine(0, 0, TILE_SIZE, D.floorDark);
  tile.hLine(1, 8, 14, D.floorDark);
  tile.vLine(8, 1, 7, D.floorDark);
}

function drawDungeonWall(tile) {
  tile.fill(0, 0, TILE_SIZE, TILE_SIZE, D.wall);
  speckle(tile, 66, [D.wallDark, D.wallLight], 0.1);
  tile.hLine(0, 0, TILE_SIZE, D.wallLight);
  tile.hLine(0, 6, TILE_SIZE, D.wallDark);
  tile.hLine(0, 12, TILE_SIZE, D.wallDark);
  tile.vLine(5, 1, 5, D.wallDark);
  tile.vLine(10, 7, 5, D.wallDark);
  tile.hLine(0, 15, TILE_SIZE, D.wallDark);
}

function drawAltar(tile) {
  tile.fill(0, 0, TILE_SIZE, TILE_SIZE, D.floorDark);
  tile.fill(2, 5, 12, 10, D.altar);
  tile.fill(1, 12, 14, 3, D.altarDark);
  tile.hLine(2, 5, 12, D.altarLight);
  tile.vLine(2, 5, 10, D.altarLight);
  tile.fill(5, 8, 6, 3, D.altarDark);
  tile.diamond(8, 4, 3, D.glow);
  tile.diamond(8, 4, 1, D.altarLight);
  tile.hLine(4, 15, 8, D.altarDark);
}

const DRAWERS = [
  drawGrass,
  drawPath,
  drawWall,
  drawShop,
  drawGateClosed,
  drawDungeonFloor,
  drawDungeonWall,
  drawAltar,
];

/** Builds the full tileset canvas. */
export function drawTileset() {
  const rows = Math.ceil(DRAWERS.length / TILESET_COLUMNS);
  const canvas = new Canvas(TILESET_COLUMNS * TILE_SIZE, rows * TILE_SIZE);
  DRAWERS.forEach((draw, index) => {
    const column = index % TILESET_COLUMNS;
    const row = Math.floor(index / TILESET_COLUMNS);
    draw(canvas.region(column * TILE_SIZE, row * TILE_SIZE));
  });
  return canvas;
}
