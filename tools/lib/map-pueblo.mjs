// Pueblo layout: central plaza, Marin's shop to the west, closed iron gate to the north.
// Reference: docs/mockups/village_ui.jpg
import { buildMap, createGrid, fillAll, fillBorder, fillRect, point, rect } from './tiled.mjs';

export const PUEBLO = {
  key: 'pueblo',
  width: 40,
  height: 30,
  // Tile coordinates of every landmark, reused by the object layer.
  gate: { x: 19, y: 0, w: 2, h: 2 },
  gateZone: { x: 19, y: 1, w: 2, h: 2 },
  shop: { x: 5, y: 5, w: 7, h: 4 },
  plaza: { x: 14, y: 12, w: 12, h: 8 },
  spawn: { x: 20, y: 22 },
  marin: { x: 8, y: 10 },
  aldor: { x: 21, y: 3 },
};

export function buildPueblo(tileset) {
  const { width, height } = PUEBLO;
  const size = tileset.tileWidth;

  const ground = createGrid(width, height);
  fillAll(ground, tileset.gid('grass'));

  const decoration = createGrid(width, height);
  const path = tileset.gid('path');
  const { plaza, gate, shop } = PUEBLO;
  fillRect(decoration, plaza.x, plaza.y, plaza.w, plaza.h, path); // plaza pavement
  fillRect(decoration, gate.x, 2, 2, plaza.y - 1, path); // road plaza -> gate
  fillRect(decoration, gate.x, plaza.y + plaza.h, 2, 8, path); // road plaza -> spawn
  fillRect(decoration, shop.x + 4, 10, 6, 2, path); // road shop -> plaza
  fillRect(decoration, shop.x + 2, 9, 3, 1, path); // shop doorstep

  const collision = createGrid(width, height);
  const wall = tileset.gid('wall');
  fillBorder(collision, wall, { top: 2 });
  fillRect(collision, shop.x, shop.y, shop.w, shop.h, tileset.gid('shop'));
  fillRect(collision, 28, 6, 5, 3, wall); // stone house, east side of the plaza
  fillRect(collision, 4, 20, 4, 3, wall); // storehouse, south west
  fillRect(collision, 30, 20, 5, 3, wall); // storehouse, south east
  fillRect(collision, gate.x, gate.y, gate.w, gate.h, tileset.gid('gateClosed'));

  const zone = PUEBLO.gateZone;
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
      point('spawn', PUEBLO.spawn.x, PUEBLO.spawn.y, size),
      point('npc-marin', PUEBLO.marin.x, PUEBLO.marin.y, size),
      point('npc-aldor', PUEBLO.aldor.x, PUEBLO.aldor.y, size),
      rect('gate-transition', zone.x, zone.y, zone.w, zone.h, size),
    ],
  });
}
