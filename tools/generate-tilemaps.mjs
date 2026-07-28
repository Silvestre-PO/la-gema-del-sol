// Generates the Tiled JSON tilemaps for La Gema del Sol from a code-defined layout.
// Run with: node tools/generate-tilemaps.mjs (after tools/generate-assets.mjs)
// Output: frontend/public/assets/tilemaps/{pueblo,mazmorra}.json + manifest.json "tilemaps".
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadTileset } from './lib/tiled.mjs';
import { buildPueblo } from './lib/map-pueblo.mjs';
import { buildMazmorra } from './lib/map-mazmorra.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'frontend', 'public', 'assets');
const TILEMAPS = join(ASSETS, 'tilemaps');

function describe(key, map) {
  const objects = map.layers.find((layer) => layer.type === 'objectgroup').objects;
  return {
    key,
    path: `assets/tilemaps/${key}.json`,
    format: 'tiled-json',
    version: map.version,
    orientation: map.orientation,
    width: map.width,
    height: map.height,
    tileWidth: map.tilewidth,
    tileHeight: map.tileheight,
    pixelWidth: map.width * map.tilewidth,
    pixelHeight: map.height * map.tileheight,
    tilesetName: map.tilesets[0].name,
    firstgid: map.tilesets[0].firstgid,
    tileLayers: map.layers.filter((l) => l.type === 'tilelayer').map((l) => l.name),
    objectLayer: 'objects',
    objects: objects.map((object) => ({
      name: object.name,
      kind: object.point ? 'point' : 'rectangle',
      x: object.x,
      y: object.y,
      width: object.width,
      height: object.height,
    })),
  };
}

function writeMap(key, map) {
  mkdirSync(TILEMAPS, { recursive: true });
  writeFileSync(join(TILEMAPS, `${key}.json`), `${JSON.stringify(map, null, 2)}\n`);
  return describe(key, map);
}

function main() {
  const tileset = loadTileset(ASSETS);
  const entries = [
    writeMap('pueblo', buildPueblo(tileset)),
    writeMap('mazmorra', buildMazmorra(tileset)),
  ];

  const manifestPath = join(ASSETS, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.tilemaps = entries;
  manifest.generatedBy = 'tools/generate-assets.mjs + tools/generate-tilemaps.mjs';
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  for (const entry of entries) {
    const names = entry.objects.map((object) => object.name).join(', ');
    console.log(
      `${entry.path}: ${entry.width}x${entry.height} tiles (${entry.pixelWidth}x${entry.pixelHeight} px) ` +
        `layers [${entry.tileLayers.join(', ')}] objects [${names}]`,
    );
  }
}

main();
