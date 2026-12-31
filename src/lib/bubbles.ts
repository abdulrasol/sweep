/** A bubble in the disk map: center and radius, in pixels. */
export interface Bubble { x: number; y: number; r: number }

const GAP = 8;
const ROUNDS = 260;
const TRIES = 5;
/** Smaller than this is hard to see or click. */
const MIN_R = 15;

/** Small seeded generator, so one folder always gets the same picture. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pushes overlapping circles apart until none touch, or gives up. */
function settle(radii: number[], w: number, h: number, seed: number): Bubble[] | null {
  const next = random(seed);
  const out = radii.map(r => ({ r, x: r + next() * (w - 2 * r), y: r + next() * (h - 2 * r) }));
  for (let round = 0; round < ROUNDS; round++) {
    const pull = round < ROUNDS * 0.65 ? 0.008 : 0;
    let worst = 0;
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      a.x += (w / 2 - a.x) * pull;
      a.y += (h / 2 - a.y) * pull;
      for (let j = 0; j < i; j++) {
        const b = out[j];
        const dx = a.x - b.x || 0.01;
        const dy = a.y - b.y;
        const d = Math.hypot(dx, dy);
        const overlap = a.r + b.r + GAP - d;
        if (overlap <= 0) continue;
        worst = Math.max(worst, overlap);
        // The lighter bubble moves more.
        const mass = a.r * a.r + b.r * b.r;
        const moveA = (overlap * b.r * b.r) / mass;
        const moveB = (overlap * a.r * a.r) / mass;
        a.x += (dx / d) * moveA;
        a.y += (dy / d) * moveA;
        b.x -= (dx / d) * moveB;
        b.y -= (dy / d) * moveB;
      }
    }
    for (const c of out) {
      c.x = Math.min(Math.max(c.x, c.r), w - c.r);
      c.y = Math.min(Math.max(c.y, c.r), h - c.r);
    }
    if (pull === 0 && worst < 0.5) {
      // The walls may have pushed two back together: accept only a clean result.
      const clean = out.every((a, i) =>
        out.every((b, j) => j >= i || Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 0.5));
      if (clean) return out;
    }
  }
  return null;
}

/**
 * Places one bubble per size inside a `w` by `h` box, areas in proportion to the sizes.
 * Sizes must be positive and sorted largest first. Shrinks everything until it fits.
 */
export function layoutBubbles(sizes: number[], w: number, h: number): Bubble[] {
  if (sizes.length === 0 || w < 60 || h < 60) return [];
  const total = sizes.reduce((a, b) => a + b, 0);
  const biggest = Math.min(w, h) / 2 - 2;
  for (let filled = 0.68; filled > 0.04; filled *= 0.9) {
    const k = Math.sqrt((w * h * filled) / (Math.PI * total));
    if (k * Math.sqrt(sizes[0]) > biggest) {
      if (sizes.length > 1) continue;
      return [{ x: w / 2, y: h / 2, r: biggest * 0.9 }];
    }
    const radii = sizes.map(s => Math.max(MIN_R, k * Math.sqrt(s)));
    for (let seed = 1; seed <= TRIES; seed++) {
      const placed = settle(radii, w, h, seed);
      if (placed) return placed;
    }
  }
  return [];
}
