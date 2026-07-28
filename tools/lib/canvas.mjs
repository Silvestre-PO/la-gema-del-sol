// Tiny RGBA pixel canvas with the drawing primitives the asset generator needs.

/** Deterministic PRNG so regenerating assets is byte-reproducible. */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Parses '#rrggbb' or '#rrggbbaa' into [r, g, b, a]. */
export function color(hex) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  const a = value.length >= 8 ? parseInt(value.slice(6, 8), 16) : 255;
  return [r, g, b, a];
}

export class Canvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
  }

  /** Alpha-composites a single pixel; out-of-bounds writes are ignored. */
  set(x, y, rgba) {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return;
    const [r, g, b, a = 255] = rgba;
    const i = (py * this.width + px) * 4;
    if (a >= 255) {
      this.data[i] = r;
      this.data[i + 1] = g;
      this.data[i + 2] = b;
      this.data[i + 3] = 255;
      return;
    }
    const src = a / 255;
    const dst = (this.data[i + 3] / 255) * (1 - src);
    const out = src + dst;
    if (out === 0) return;
    this.data[i] = Math.round((r * src + this.data[i] * dst) / out);
    this.data[i + 1] = Math.round((g * src + this.data[i + 1] * dst) / out);
    this.data[i + 2] = Math.round((b * src + this.data[i + 2] * dst) / out);
    this.data[i + 3] = Math.round(out * 255);
  }

  fill(x, y, w, h, rgba) {
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) this.set(x + dx, y + dy, rgba);
    }
  }

  outline(x, y, w, h, rgba) {
    for (let dx = 0; dx < w; dx += 1) {
      this.set(x + dx, y, rgba);
      this.set(x + dx, y + h - 1, rgba);
    }
    for (let dy = 0; dy < h; dy += 1) {
      this.set(x, y + dy, rgba);
      this.set(x + w - 1, y + dy, rgba);
    }
  }

  hLine(x, y, length, rgba) {
    this.fill(x, y, length, 1, rgba);
  }

  vLine(x, y, length, rgba) {
    this.fill(x, y, 1, length, rgba);
  }

  disc(cx, cy, radius, rgba) {
    for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y += 1) {
      for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x += 1) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= radius * radius) this.set(x, y, rgba);
      }
    }
  }

  /** Draws a filled diamond (used for gems and altar glyphs). */
  diamond(cx, cy, radius, rgba) {
    for (let y = -radius; y <= radius; y += 1) {
      const span = radius - Math.abs(y);
      for (let x = -span; x <= span; x += 1) this.set(cx + x, cy + y, rgba);
    }
  }

  /** Returns a sub-canvas view helper that offsets every draw call. */
  region(offsetX, offsetY) {
    const parent = this;
    return {
      set: (x, y, rgba) => parent.set(offsetX + x, offsetY + y, rgba),
      fill: (x, y, w, h, rgba) => parent.fill(offsetX + x, offsetY + y, w, h, rgba),
      outline: (x, y, w, h, rgba) => parent.outline(offsetX + x, offsetY + y, w, h, rgba),
      hLine: (x, y, length, rgba) => parent.hLine(offsetX + x, offsetY + y, length, rgba),
      vLine: (x, y, length, rgba) => parent.vLine(offsetX + x, offsetY + y, length, rgba),
      disc: (cx, cy, radius, rgba) => parent.disc(offsetX + cx, offsetY + cy, radius, rgba),
      diamond: (cx, cy, radius, rgba) =>
        parent.diamond(offsetX + cx, offsetY + cy, radius, rgba),
    };
  }
}
