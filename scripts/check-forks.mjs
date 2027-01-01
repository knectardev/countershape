import { readGamesFolder } from '../server/local.js';
import { forkTurns } from '../lib/fork.js';
import { checkChain, createKeys, publicKey } from '../lib/ledger.js';
import { growAll, finished } from '../lib/rules.js';
import { renderDrawing } from '../lib/drawing.js';
import assert from 'node:assert/strict';
const keys = await createKeys(), key = await publicKey(keys);
for (const [id, source] of Object.entries(await readGamesFolder('.'))) {
  if (source[0].v === 1) { console.log('browser',id); continue; }
  try {
    const copy = await forkTurns(source,'abcdefghij',{keys,key},'Copy',new Date().toISOString());
    assert.equal(await checkChain(copy), null);
    assert(!finished(copy));
    const before = growAll(source), after = growAll(copy);
    assert.equal(before.territories.length, after.territories.length);
    for (const [i,t] of before.territories.entries()) {
      assert.equal(t.seed,after.territories[i].seed);
      assert(t.phi.every((v,j)=>v===after.territories[i].phi[j]));
    }
    assert(renderDrawing(copy,'c',after).includes('<svg'));
    console.log('ok',id);
  } catch(e) { console.error(id,e.stack.slice(0,400)); process.exitCode=1; }
}
