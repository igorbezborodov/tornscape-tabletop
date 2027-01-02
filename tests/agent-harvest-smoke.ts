import { resourceSwing } from '../src/agent/cardPlan';
import { sectorGoal, twoTurnMargin } from '../src/agent/sectorPlan';
import { guardOpening, guardPriority } from '../src/agent/harvest';
import { crossfire, facingBattery, zealot } from '../src/agent/castilianCover';
import { packPriority } from '../src/agent/pack';
import { objectiveAssignments } from '../src/agent/objectiveAssignments';
import { hexsonOf } from '../src/lib/hex';
import assert from 'node:assert/strict';
import { beginSimulation } from '../scripts/simulationState';
import { harvestTargets, harvestScore, harvestMove } from '../src/agent/harvest';
import { mealCost } from '../src/agent/skillUse';
import { openingScreen, screenedLeader, torres } from '../src/agent/squadOrders';
import { finalMargin } from '../src/agent/scoreForecast';
import { closingMove, extractionSlack } from '../src/agent/positionPlan';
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
// Два отдельных удара способны добить бойца, хотя по одному не смертельны.
{
  const defender = { ...actor, hp: 3, canStep: false, defensePool: { defense: 0, agility: 0 } };
  const attack = { ...axe, damage: 2, pool: { attack: 1, mastery: 0, agility: 0 } };
  const enemy = { ...foe, canStep: false, position: at(8), attackTiles: [attack] };
  const second = { ...enemy, id: 'enemy-two', isLeader: false, position: at(6) };
  const riskScore = (a: boolean, b: boolean) => twoTurnMargin({
    ...s, scenario: 'meetingEngagement', scenarioMarkers: [],
    units: [defender, { ...enemy, activated: a }, { ...second, activated: b }],
  }, defender, at(7), at(7));
  assert.ok(riskScore(false, false) < riskScore(false, true));
  assert.ok(riskScore(false, true) < riskScore(true, true));
  assert.equal(riskScore(false, true), riskScore(true, false));
}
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

{
  const follower = { ...actor, id: 'follow', position: at(8), isLeader: false, activated: false };
  const guard = guarded.units[1]!;
  const board = { ...guarded, units: [...guarded.units, follower] };
  assert.ok(guardOpening(board, actor, guard, 0.8) > 0);
  assert.equal(guardOpening(guarded, actor, guard, 1), 0);
  const closeGuard = { ...guard, position: at(8), hp: 1 };
  const chain = { ...s, activation: null, units: [actor, { ...follower, position: at(10) }, closeGuard] };
  assert.ok(guardPriority(chain, actor) > 0);
  assert.equal(guardPriority({ ...chain, units: [actor, closeGuard] }, actor), 0);
  assert.equal(guardOpening({ ...guarded, units: [...guarded.units, { ...follower, activated: true }] }, actor, guard, 1), 0);
  assert.equal(guardOpening(board, actor, guard, 0), 0);
  const shot = { ...axe, kind: 'rangedAttack' as const, range: 6 };
  const gun = { ...foe, faction: 'krigmark', attackTiles: [shot], position: at(11) };
  const other = { ...gun, isLeader: false, id: 'second', position: at(12) };
  const lanes = { ...s, units: [leader, gun, other] };
  assert.ok(zealot({ ...leader, name: 'Торкемад, Ревнитель Чистоты' }));
  assert.ok(facingBattery(lanes, leader));
  assert.equal(crossfire(lanes, leader).pair.length, 2);
  assert.equal(crossfire({ ...lanes, units: [leader, gun, { ...other, activated: true }] }, leader).pair.length, 1);
  assert.equal(crossfire({ ...lanes, units: [leader, gun, { ...escort, position: at(10) }] }, leader).pair.length, 0);
  const hero = { ...actor, abilities: [{ id: 'chief', name: 'БОЕВОЙ ВОЖАК', text: '', sortOrder: 0 }] };
  const ally = { ...follower, keywords: ['ЗУРБАГ'] };
  const target = { ...foe, position: at(9), hp: 11, maxHp: 11 };
  const pack = { ...s, units: [hero, ally, target], activation: null };
  assert.ok(packPriority(pack, hero) > 0);
  assert.equal(packPriority({ ...pack, units: [hero, { ...ally, activated: true }, target] }, hero), 0);

  const objectives = [at(4), at(14)].map((position, i) => ({ ...marker, kind: 'common' as const,
    id: 'point' + i, owner: null, position: hexsonOf(position, s.hexsonCenters) }));
  const one = { ...follower, id: 'a', position: at(7), movement: 4, runMovement: 6 };
  const two = { ...one, id: 'b', position: at(11) };
  const field = { ...s, scenario: 'source' as const, units: [one, two], scenarioMarkers: objectives };
  const orders = objectiveAssignments(field, actor.player);
  assert.equal(orders.size, 2);
  assert.notEqual(orders.get(one.id), orders.get(two.id));
  assert.equal(objectiveAssignments({ ...field, units: [one, { ...two, activated: true }] }, actor.player).size, 1);
}

{
  const west = { id: 'west' as const, player: actor.player, hexsons: [at(1)] };
  const path = { ...s, scenario: 'exodus' as const, deploymentZones: [west] };
  const runner = { ...actor, movement: 3, runMovement: 6, canRun: true };
  assert.equal(extractionSlack(path, runner, at(7)), 0);
  assert.ok(extractionSlack({ ...path, turn: 6 }, runner, at(7)) < 0);
  assert.ok(extractionSlack(path, { ...runner, canRun: false }, at(7)) < 0);
  assert.equal(extractionSlack({ ...path, scenario: 'rescue' }, runner, at(12)), 0);

  const mine = { ...marker, id: 'mine', kind: 'portable' as const, carrierUnitId: actor.id, isCharge: true };
  const base = { ...marker, kind: 'common' as const, position: actor.position };
  const site = { ...s, scenario: 'sabotage' as const, scenarioMarkers: [base, mine] };
  const neutral = finalMargin({ ...site, scenarioMarkers: [base] }, actor.player);
  assert.equal(finalMargin(site, actor.player), neutral + 3);
  assert.equal(finalMargin({ ...site, scenarioMarkers: [base, mine, { ...mine, id: 'extra' }] }, actor.player), neutral + 3);
  assert.equal(finalMargin({ ...site, units: [{ ...actor, position: at(1) }, foe] }, actor.player), neutral);
  assert.equal(finalMargin({ ...site, scenarioMarkers: [{ ...base, homeOwner: actor.player }, mine] }, actor.player), neutral - 3);
  assert.equal(finalMargin(site, foe.player), -neutral - 3);
  assert.equal(site.stats.player1.enemyMarkersDestroyed, 0);
}

{
  const budget = { ...s, scenario: 'godsHearUs' as const,
    crystals: {player1: 2, player2: 1}, faithMarkers: {player1: 2, player2: 2} };
  assert.equal(resourceSwing(budget, 'player1', 0, 1), 0);
  assert.equal(resourceSwing(budget, 'player1', 1), 3);
  assert.equal(resourceSwing(budget, 'player1', 2, 1), 6);
  assert.equal(resourceSwing({ ...budget, scenario: 'sabotage' }, 'player1', 1), -1);
  const target = { ...marker, kind: 'common' as const, homeOwner: null, owner: null, position: at(9) };
  const branch = { ...s, scenario: 'domination' as const, scenarioMarkers: [target], turn: 4 };
  const snapshot = JSON.stringify(branch);
  assert.ok(Number.isFinite(twoTurnMargin(branch, actor, at(8), at(9))));
  assert.equal(JSON.stringify(branch), snapshot);
  assert.equal(sectorGoal({ ...branch, scenario: 'portals', scenarioMarkers: [
    target, { ...marker, kind: 'portable', isCharge: true }] }, actor, at(9)), undefined);
}
