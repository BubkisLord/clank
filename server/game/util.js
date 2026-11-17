// One shared random source for the game engine and bots. It is Math.random unless seeded,
// so tests (and simulations) can replay a run exactly with seedRandom(seed).
export function makeRng(seed) {
  // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
let source = Math.random;
export const rand = () => source();
export function seedRandom(seed) { source = seed == null ? Math.random : makeRng(seed); }

let counter = 0;
export function uid(prefix = 'c') {
  counter += 1;
  return `${prefix}${counter.toString(36)}${rand().toString(36).slice(2, 6)}`;
}

export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function randomCode(len = 4) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}
