import assert from 'node:assert/strict';
import { legalCommandsFor } from '../src/agent/legal';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { createWhirlwind } from '../src/lib/whirlwinds';
import { reservePlacementOptions, useGameStore as store } from '../src/store/gameStore';
import type { TerrainData, RosterUnitInput } from '../src/types/game';

const unit = (id: string): RosterUnitInput => ({
  id, name: id, size: 'infantry', maxHp: 10, movement: 3, runMovement: 6,
  canStep: true, canRun: true, defensePool: { defense: 1, agility: 0 },
  attackTiles: [], points: 40, isLeader: false, keywords: [], abilities: [], equipment: [],
});
store.getState().startGameWithRosters([unit('reserve')], [unit('enemy')], {
  scenario: 'meetingEngagement', hazard: 'none',
});
const base = store.getState();
const reserve = {
  ...base.units.find(unit => unit.player === 'player1')!,
  reserve: true, deployed: false, activated: false, size: 'infantry' as const,
  hp: 10, maxHp: 10, abilities: [], keywords: [], equipment: [],
};
const enemy = {
  ...base.units.find(unit => unit.player === 'player2')!,
  activated: false, deployed: true, hp: 10, position: base.grid.at(-1)!,
};
const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)) &&
  hexNeighbors(hex).every(n => base.grid.some(cell => hexKey(cell) === hexKey(n))))!;
const cells = [center, ...hexNeighbors(center)];
const zone = { id: 'west' as const, label: 'Зона', player: 'player1' as const, hexsons: [center] };
const prepare = (type: TerrainData['type'], count: number) => {
  const terrain = new Map<string, TerrainData>();
  for (const hex of cells.slice(0, count)) terrain.set(hexKey(hex), { type, coverBonus: 0 });
  store.setState({
    ...base, terrain, units: [reserve, enemy], deploymentZones: [zone],
    setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
    activeUnitId: null, activation: null, whirlwinds: [], scenarioMarkers: [],
    matchFinished: false, firstFinishedPlayer: null,
  });
};
const options = () => reservePlacementOptions(store.getState(), reserve);
const commands = () => legalCommandsFor(store.getState(), 'player1');

prepare('flame', 1);
assert.equal(options().anchors.length, 6);
assert.equal(options().canSkip, false);
assert.equal(store.getState().activateFromReserve(reserve.id, center), false);
assert.equal(store.getState().skipReserveDeployment(reserve.id), false);
assert.equal(commands().filter(c => c.type === 'activateFromReserve').length, 6);
assert.ok(!commands().some(c => c.type === 'skipReserveDeployment'));

prepare('swamp', 7);
assert.equal(options().anchors.length, 7);
assert.ok(commands().some(c => c.type === 'skipReserveDeployment'));
assert.ok(store.getState().skipReserveDeployment(reserve.id));
assert.equal(store.getState().currentPlayer, 'player2');
assert.equal(store.getState().firstFinishedPlayer, 'player1');
assert.ok(store.getState().units[0].activated && store.getState().units[0].reserve);
store.setState({ currentPlayer: 'player1' });
assert.equal(store.getState().activateFromReserve(reserve.id, center), false);
assert.equal(store.getState().skipReserveDeployment(reserve.id), false);

prepare('ruins', 7);
assert.deepEqual(options(), { anchors: [], canSkip: true });
assert.ok(commands().some(c => c.type === 'skipReserveDeployment'));
store.setState({ units: [reserve, { ...enemy, activated: true }] });
assert.ok(store.getState().activateFromReserve(reserve.id, center));
assert.equal(store.getState().phase, 'whirlwindMovement');

prepare('flame', 0);
store.setState({ whirlwinds: [createWhirlwind(center)] });
assert.ok(options().canSkip);
assert.equal(options().anchors.length, 7);

prepare('quicksand', 0);
const large = { ...reserve, size: 'big' as const };
store.setState({ units: [large, enemy], terrain: new Map([
  [hexKey(cells[1]), { type: 'quicksand', coverBonus: 0 }],
]) });
assert.ok(reservePlacementOptions(store.getState(), large).canSkip);
assert.ok(store.getState().activateFromReserve(large.id, center));
assert.deepEqual(store.getState().activation?.hazardsTriggered, ['quicksand']);

// Одна свободная клетка для Лидера не позволяет выставить связку из двух фигур.
prepare('ruins', 6);
const leader = { ...reserve, linkGroupId: 'pair', linkRole: 'leader' as const };
const member = { ...leader, id: 'member', linkRole: 'member' as const };
store.setState({ units: [leader, member, enemy] });
assert.deepEqual(reservePlacementOptions(store.getState(), leader), { anchors: [], canSkip: true });
assert.equal(store.getState().skipReserveDeployment(member.id), false);
assert.ok(store.getState().skipReserveDeployment(leader.id));
assert.ok(store.getState().units.slice(0, 2).every(unit => unit.activated && unit.reserve));
assert.equal(store.getState().currentPlayer, 'player2');
