// Limited pixel-art palette: warm earthy tones for the village (village_ui.jpg),
// cold desaturated blues and greys for the dungeon (dungeon_ui.jpg).
import { color } from './canvas.mjs';

export const VILLAGE = {
  grassDark: color('#3c6b34'),
  grass: color('#4d8340'),
  grassLight: color('#649a4c'),
  soil: color('#6b4b2f'),
  pathDark: color('#8a7452'),
  path: color('#a68f68'),
  pathLight: color('#c2ac83'),
  stoneDark: color('#6b5a47'),
  stone: color('#8b7862'),
  stoneLight: color('#a89279'),
  wood: color('#7a4f2a'),
  woodLight: color('#a06c38'),
  awning: color('#b8492c'),
  awningLight: color('#d4653c'),
  window: color('#e8bf62'),
  ironDark: color('#2b2f36'),
  iron: color('#4a505b'),
  ironLight: color('#6b737f'),
  torchFlame: color('#f0a836'),
  torchFlameLight: color('#f7d774'),
};

export const DUNGEON = {
  floorDark: color('#262c35'),
  floor: color('#333b46'),
  floorLight: color('#414b58'),
  wallDark: color('#1b2027'),
  wall: color('#2c333d'),
  wallLight: color('#3d4653'),
  altarDark: color('#414c5c'),
  altar: color('#58657a'),
  altarLight: color('#71809a'),
  glow: color('#7fd6e8'),
  glowSoft: color('#7fd6e880'),
};

export const CHARACTERS = {
  player: {
    skin: color('#e0a878'),
    skinShade: color('#c38a5e'),
    hair: color('#5a3620'),
    body: color('#3f7a4f'),
    bodyShade: color('#2e5c3b'),
    trim: color('#d8c070'),
    boots: color('#4a3421'),
    outline: color('#20161c'),
  },
  marin: {
    skin: color('#e8b485'),
    skinShade: color('#c9925f'),
    hair: color('#6d4a25'),
    body: color('#8a4b8f'),
    bodyShade: color('#6b3670'),
    trim: color('#e0954a'),
    boots: color('#5a3a22'),
    outline: color('#241a24'),
  },
  aldor: {
    skin: color('#d9a071'),
    skinShade: color('#b7814f'),
    hair: color('#3b3b42'),
    body: color('#8d949e'),
    bodyShade: color('#6a717b'),
    trim: color('#b8452e'),
    boots: color('#3f3a38'),
    outline: color('#1d2026'),
  },
  kaelen: {
    skin: color('#cfae8e'),
    skinShade: color('#a98a6c'),
    hair: color('#d8d8e0'),
    body: color('#2f4a7a'),
    bodyShade: color('#233a60'),
    trim: color('#7fd6e8'),
    boots: color('#2a2f3d'),
    outline: color('#151b28'),
  },
};

export const ICONS = {
  gold: color('#e8b833'),
  goldLight: color('#f7dc7a'),
  goldDark: color('#a87c18'),
  gem: color('#ffd24a'),
  gemLight: color('#fff2b0'),
  gemDark: color('#c98a12'),
  outline: color('#1b1620'),
};
