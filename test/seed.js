// Seeds the engine's random source for this test file, so a failure can be replayed exactly.
// A failing file prints its seed; rerun with e.g.  SEED=12345 node --test test/rules.test.js
import { afterEach, after } from 'node:test';
import { seedRandom, rand } from '../server/game/util.js';

export const SEED = process.env.SEED ? Number(process.env.SEED) : Math.floor(Math.random() * 2 ** 31);
seedRandom(SEED);

let failed = false;
afterEach((t) => { if (!t.passed) failed = true; });
after(() => { if (failed) console.log(`# reproduce with: SEED=${SEED} node --test ${process.argv[1]?.replace(process.cwd() + '/', '') ?? ''}`); });
export { rand };
