// Minimal Tiled (JSON, format 1.10) map builder. No third-party dependencies.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const EMPTY = 0;

export function createGrid(width, height, fill = EMPTY) {
  return { width, height, data: new Array(width * height).fill(fill) };
}

export function setTile(grid, x, y, gid) {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return;
  grid.data[y * grid.width + x] = gid;
}

export function getTile(grid, x, y) {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return EMPTY;
  return grid.data[y * grid.width + x];
}

export function fillRect(grid, x, y, width, height, gid) {
  for (let ty = y; ty < y + height; ty += 1) {
    for (let tx = x; tx < x + width; tx += 1) setTile(grid, tx, ty, gid);
  }
}

export function fillAll(grid, gid) {
  grid.data.fill(gid);
}

// Solid ring around the map. `top` allows a thicker northern wall for visual mass.
export function fillBorder(grid, gid, { top = 1 } = {}) {
  fillRect(grid, 0, 0, grid.width, top, gid);
  fillRect(grid, 0, grid.height - 1, grid.width, 1, gid);
  fillRect(grid, 0, 0, 1, grid.height, gid);
  fillRect(grid, grid.width - 1, 0, 1, grid.height, gid);
}

/** Reads the generated asset manifest so tile GIDs never drift from the tileset. */
export function loadTileset(assetsDir, { firstgid = 1, mapDir = 'tilemaps' } = {}) {
  const manifest = JSON.parse(readFileSync(join(assetsDir, 'manifest.json'), 'utf8'));
  const entry = manifest.tilesets[0];
  const fromAssetsRoot = entry.path.replace(/^assets\//, '');
  return {
    firstgid,
    name: entry.key,
    // Relative to assets/<mapDir>/, so the path also resolves outside Phaser (e.g. in Tiled).
    image: `${'../'.repeat(mapDir.split('/').length)}${fromAssetsRoot}`,
    imageWidth: entry.width,
    imageHeight: entry.height,
    tileWidth: entry.tileWidth,
    tileHeight: entry.tileHeight,
    columns: entry.columns,
    tileCount: entry.tileCount,
    margin: entry.margin,
    spacing: entry.spacing,
    gid(tileName) {
      const index = entry.tileIndex[tileName];
      if (index === undefined) throw new Error(`Unknown tile "${tileName}" in manifest tileset`);
      return firstgid + index;
    },
  };
}

export function tileCenter(tileX, tileY, tileSize) {
  return { x: tileX * tileSize + tileSize / 2, y: tileY * tileSize + tileSize / 2 };
}

export function point(name, tileX, tileY, tileSize) {
  const { x, y } = tileCenter(tileX, tileY, tileSize);
  return { height: 0, name, point: true, rotation: 0, type: '', visible: true, width: 0, x, y };
}

export function rect(name, tileX, tileY, tilesWide, tilesHigh, tileSize) {
  return {
    height: tilesHigh * tileSize,
    name,
    rotation: 0,
    type: '',
    visible: true,
    width: tilesWide * tileSize,
    x: tileX * tileSize,
    y: tileY * tileSize,
  };
}

function tilesetRef(tileset) {
  return {
    columns: tileset.columns,
    firstgid: tileset.firstgid,
    image: tileset.image,
    imageheight: tileset.imageHeight,
    imagewidth: tileset.imageWidth,
    margin: tileset.margin,
    name: tileset.name,
    spacing: tileset.spacing,
    tilecount: tileset.tileCount,
    tileheight: tileset.tileHeight,
    tilewidth: tileset.tileWidth,
  };
}

export function buildMap({ width, height, tileset, tileLayers, objects }) {
  const layers = tileLayers.map((layer, index) => ({
    data: layer.grid.data.slice(),
    height,
    id: index + 1,
    name: layer.name,
    opacity: 1,
    type: 'tilelayer',
    visible: layer.visible !== false,
    width,
    x: 0,
    y: 0,
  }));
  layers.push({
    draworder: 'index',
    id: layers.length + 1,
    name: 'objects',
    objects: objects.map((object, index) => ({ id: index + 1, ...object })),
    opacity: 1,
    type: 'objectgroup',
    visible: true,
    x: 0,
    y: 0,
  });
  return {
    compressionlevel: -1,
    height,
    infinite: false,
    layers,
    nextlayerid: layers.length + 1,
    nextobjectid: objects.length + 1,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.10.2',
    tileheight: tileset.tileHeight,
    tilesets: [tilesetRef(tileset)],
    tilewidth: tileset.tileWidth,
    type: 'map',
    version: '1.10',
    width,
  };
}
