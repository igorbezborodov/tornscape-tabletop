import assert from 'node:assert/strict';
import { createEmptySelection, rosterReadyForStart } from '../src/lib/rosterRules';

const empty = createEmptySelection(300);
assert.equal(rosterReadyForStart(empty), false);
assert.equal(rosterReadyForStart({ ...empty, heroSlug: 'leader' }), false);
// Устаревший аргумент из прежней версии не должен обходить проверку.
for (const mode of ['auto', 'fill']) {
  assert.equal(Reflect.apply(rosterReadyForStart, null, [empty, mode]), false);
}
