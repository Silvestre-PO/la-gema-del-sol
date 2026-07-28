// Generates every pixel-art and audio asset for La Gema del Sol procedurally.
// Run with: node tools/generate-assets.mjs
// Output: frontend/public/assets/{tilesets,sprites,audio} plus manifest.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { encodePng } from './lib/png.mjs';
import { encodeWav } from './lib/wav.mjs';
import { drawTileset, TILE_SIZE, TILESET_COLUMNS, TILE_INDEX } from './lib/draw-tiles.mjs';
import {
  drawCharacterSheet,
  CHARACTER_SPECS,
  FRAME_SIZE,
  FRAMES_PER_DIRECTION,
  DIRECTIONS,
} from './lib/draw-characters.mjs';
import { drawIcon, ICON_NAMES, ICON_SIZE } from './lib/draw-icons.mjs';
import { buildSound, SOUND_NAMES, SAMPLE_RATE } from './lib/sounds.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'frontend', 'public', 'assets');

const CHARACTER_ROLES = {
  player: 'Aventurero jugable',
  marin: 'Comerciante Marin',
  aldor: 'Guardia Aldor',
  kaelen: 'Sabio Kaelen',
};

function writeAsset(relativePath, bytes) {
  const target = join(ASSETS, relativePath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
  return { key: relativePath, bytes: bytes.length };
}

function buildAnimations() {
  return DIRECTIONS.reduce((acc, direction, row) => {
    const start = row * FRAMES_PER_DIRECTION;
    acc[`walk-${direction}`] = {
      start,
      end: start + FRAMES_PER_DIRECTION - 1,
      frames: Array.from({ length: FRAMES_PER_DIRECTION }, (_, i) => start + i),
    };
    return acc;
  }, {});
}

function generateTileset() {
  const canvas = drawTileset();
  const file = writeAsset('tilesets/world-tileset.png', encodePng(canvas));
  return {
    key: 'world-tileset',
    path: 'assets/tilesets/world-tileset.png',
    width: canvas.width,
    height: canvas.height,
    tileWidth: TILE_SIZE,
    tileHeight: TILE_SIZE,
    columns: TILESET_COLUMNS,
    tileCount: Object.keys(TILE_INDEX).length,
    margin: 0,
    spacing: 0,
    // 0-based index inside the image. Tiled GID = index + 1 when firstgid is 1.
    tileIndex: TILE_INDEX,
    bytes: file.bytes,
  };
}

function generateSpritesheets() {
  return Object.keys(CHARACTER_SPECS).map((name) => {
    const canvas = drawCharacterSheet(name);
    const path = `sprites/${name}.png`;
    const file = writeAsset(path, encodePng(canvas));
    return {
      key: name,
      role: CHARACTER_ROLES[name],
      path: `assets/${path}`,
      width: canvas.width,
      height: canvas.height,
      frameWidth: FRAME_SIZE,
      frameHeight: FRAME_SIZE,
      frameCount: FRAMES_PER_DIRECTION * DIRECTIONS.length,
      directionOrder: DIRECTIONS,
      framesPerDirection: FRAMES_PER_DIRECTION,
      animations: buildAnimations(),
      bytes: file.bytes,
    };
  });
}

function generateIcons() {
  return ICON_NAMES.map((name) => {
    const canvas = drawIcon(name);
    const path = `sprites/icon-${name}.png`;
    const file = writeAsset(path, encodePng(canvas));
    return {
      key: `icon-${name}`,
      path: `assets/${path}`,
      width: canvas.width,
      height: canvas.height,
      bytes: file.bytes,
    };
  });
}

function generateAudio() {
  return SOUND_NAMES.map((name) => {
    const samples = buildSound(name);
    const path = `audio/${name}.wav`;
    const file = writeAsset(path, encodeWav(samples, SAMPLE_RATE));
    return {
      key: name,
      path: `assets/${path}`,
      format: 'wav',
      channels: 1,
      bitsPerSample: 16,
      sampleRate: SAMPLE_RATE,
      durationMs: Math.round((samples.length / SAMPLE_RATE) * 1000),
      bytes: file.bytes,
    };
  });
}

function main() {
  const manifest = {
    generatedBy: 'tools/generate-assets.mjs',
    license: 'MIT (original procedural work, no third-party attribution required)',
    note: 'Functional placeholders. Swap for a licensed art pack without changing keys, frame sizes or tile indices.',
    iconSize: ICON_SIZE,
    tilesets: [generateTileset()],
    spritesheets: generateSpritesheets(),
    icons: generateIcons(),
    audio: generateAudio(),
  };
  writeFileSync(join(ASSETS, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  const total = [
    ...manifest.tilesets,
    ...manifest.spritesheets,
    ...manifest.icons,
    ...manifest.audio,
  ];
  console.log(`Generated ${total.length} assets + manifest.json in frontend/public/assets`);
  for (const asset of total) console.log(`  ${asset.path ?? asset.key} (${asset.bytes} bytes)`);
}

main();
