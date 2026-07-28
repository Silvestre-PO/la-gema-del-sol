// Mazmorra layout: enclosed stone room, altar with the gem to the north, entry to the south.
// Reference: docs/mockups/dungeon_ui.jpg
import { buildMap, createGrid, fillAll, fillBorder, fillRect, point } from './tiled.mjs';

export const MAZMORRA = {
  key: 'mazmorra',
  width: 32,
  height: 24,
  altar: { x: 15, y: 3, w: 2, h: 2 },
  pillars: [
    { x: 6, y: 6 },
    { x: 6, y: 16 },
    { x: 24, y: 6 },
    { x: 24, y: 16 },
  ],
  entry: { x: 16, y: 21 },
  kaelen: { x: 16, y: 6 },
};

export function buildMazmorra(tileset) {
  const { width, height, altar } = MAZMORRA;
  const size = tileset.tileWidth;

  const ground = createGrid(width, height);
  fillAll(ground, tileset.gid('dungeonFloor'));

  const decoration = createGrid(width, height);
  const path = tileset.gid('path');
  fillRect(decoration, 15, 6, 2, 16, path); // aisle entry -> altar
  fillRect(decoration, 13, 5, 6, 2, path); // dais in front of the altar

  const collision = createGrid(width, height);
  const dungeonWall = tileset.gid('dungeonWall');
  fillBorder(collision, dungeonWall, { top: 2 });
  for (const pillar of MAZMORRA.pillars) fillRect(collision, pillar.x, pillar.y, 2, 2, dungeonWall);
  fillRect(collision, altar.x, altar.y, altar.w, altar.h, tileset.gid('altar'));

  return buildMap({
    width,
    height,
    tileset,
    tileLayers: [
      { name: 'ground', grid: ground },
      { name: 'decoration', grid: decoration },
      { name: 'collision', grid: collision },
    ],
    objects: [
      point('entry', MAZMORRA.entry.x, MAZMORRA.entry.y, size),
      point('npc-kaelen', MAZMORRA.kaelen.x, MAZMORRA.kaelen.y, size),
    ],
  });
}
