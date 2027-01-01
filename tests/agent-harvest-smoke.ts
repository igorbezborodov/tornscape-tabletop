import assert from 'node:assert/strict';
import { beginSimulation } from '../scripts/simulationState';
import { harvestTargets, harvestScore, harvestMove } from '../src/agent/harvest';
import { mealCost } from '../src/agent/skillUse';
import { openingScreen, screenedLeader, torres } from '../src/agent/squadOrders';
import { closingMove } from '../src/agent/positionPlan';
import { useGameStore as store, type GameState } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const random = Math.random, now = Date.now;
let start = 0;
for (let i = 0; i < 2; i++) {
  const restore = beginSimulation(() => 0.25);
  try {
    assert.equal(Math.random(), 0.25);
    if (!i) start = Date.now();
    else assert.equal(Date.now(), start);
    assert.equal(store.getState().turn, store.getInitialState().turn);
    store.setState({ turn: 6 });
  } finally { restore(); }
  assert.equal(Math.random, random);
  assert.equal(Date.now, now);
}
store.setState(store.getInitialState(), true);
const axe: ActionTile = { id: 'axe', name: 'Удар', kind: 'meleeAttack', timeCost: 1,
  range: 2, reaction: false, damage: 4, pool: { attack: 3, mastery: 1, agility: 0 } };
const roster = [{ id: 'leader', name: 'Курош Хан', isLeader: true, points: 90,
  movement: 3, maxHp: 10, defensePool: { defense: 1, agility: 0 }, attackTiles: [axe] }];
store.getState().startGameWithRosters(roster, roster, { scenario: 'otraaksHarvest', hazard: 'none' });
const state = store.getState();
const at = (q: number) => ({ q, r: 0 });
const unit = (id: Unit['player'], q: number): Unit => ({
  ...state.units.find(u => u.player === id)!, position: at(q), deployed: true, reserve: false,
  activated: false, isLeader: true, size: 'infantry', timeMarkers: 1, attackTiles: [axe],
});
const actor = unit('player1', 7), foe = unit('player2', 13);
const marker = { ...state.scenarioMarkers.find(m => m.kind === 'bound')!,
  id: 'bound-test', kind: 'bound' as const, homeOwner: foe.player, hp: 4, defense: 1, position: at(9) };
const s: GameState = { ...state, turn: 5, terrain: new Map(), scenarioMarkers: [marker],
  units: [actor, foe], activation: { unitId: actor.id, usage: { actionIds: [], attackUsed: false,
    timeSpent: 0 } } as GameState['activation'] };
assert.deepEqual(harvestTargets(s, actor, axe), [marker]);
assert.deepEqual(harvestTargets(s, actor, { ...axe, range: 1 }), []);
assert.deepEqual(harvestTargets({ ...s, scenarioMarkers: [{ ...marker, homeOwner: actor.player }] }, actor, axe), []);
const guarded = { ...s, units: [actor, { ...foe, position: at(10) }] };
assert.ok(harvestScore(s, actor, axe, marker) > harvestScore(guarded, actor, axe, marker));
assert.ok(harvestMove(s, { ...actor, position: at(5) }, actor) > 0);
const food: ActionTile = { ...axe, id: 'food', kind: 'itemAction', name: 'Запас еды' };
assert.ok(mealCost(s, actor, food) > 0);
assert.equal(mealCost(s, { ...actor, timeMarkers: 2 }, food), 0);
assert.equal(closingMove({ ...s, turn: 4 }, actor, at(8)), 0);
const leader = { ...actor, name: 'Карлос Торрес', faction: 'castilla' };
assert.ok(torres(leader));
assert.ok(screenedLeader({ ...leader, name: 'Торкемад', maxHp: 5, attackTiles: [{ ...axe, kind: 'rangedAttack' }] }));
const escort = { ...actor, id: 'escort', isLeader: false, position: at(8) };
assert.ok(openingScreen(leader, [escort], at(14)) > openingScreen(leader, [escort], at(1)));
