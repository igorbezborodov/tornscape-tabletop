import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardActionToTile } from '../src/lib/rosterRules';
import { useGameStore as store, activeActions } from '../src/store/gameStore';
import { linkedPlan, linkedPosition } from '../src/agent/linkedPlan';
import { scoreForecast } from '../src/agent/scoreForecast';
import { supportFogRisk } from '../src/agent/support';
import type { RosterUnitInput } from '../src/types/game';

const cards = ['unit', 'hero'].flatMap(kind =>
  JSON.parse(readFileSync('data/' + kind + '-cards.json', 'utf8')).units);
const roster = (slug: string, id = slug): RosterUnitInput => {
  const c = cards.find((x: { slug: string }) => x.slug === slug);
  return { id, slug, name: c.name, factionSlug: 'test', size: c.size, maxHp: c.health,
    defensePool: { defense: c.defenseDice ?? 0, agility: c.agilityDice ?? 0 },
    movement: c.moveStep, runMovement: c.moveRun, points: 20,
    keywords: c.keywords, abilities: c.abilities,
    attackTiles: c.actions.map((a: Parameters<typeof cardActionToTile>[0], i: number) =>
      ({ ...cardActionToTile(a), id: id + '-' + i })),
  };
};

store.getState().startGameWithRosters(
  [roster('hundmeister'), roster('stahlhund', 'dog1'), roster('stahlhund', 'dog2')],
  [roster('guardsman_musketeer')], { scenario: 'meetingEngagement', hazard: 'none' },
);
const units = store.getState().units.map((u, i) => ({
  ...u, deployed: true, reserve: false, activated: false,
  linkGroupId: i < 3 ? 'dogs' : undefined,
  linkRole: i === 0 ? 'leader' as const : i < 3 ? 'member' as const : undefined,
  position: { q: [5, 8, 10, 9][i]!, r: 0 },
}));
store.setState({ setupStage: 'complete', currentPlayer: 'player1', phase: 'activation', units,
  activation: null, terrain: new Map(), whirlwinds: [], godHand: {player1: [], player2: []},
  smokeCharges: [], poisonClouds: [], matchFinished: false, selectionStack: [] });
const board = store.getState();
const [handler, dog, other, foe] = units;
const orders = linkedPlan(board, dog!)!;
assert.equal(orders.order[0], handler!.id);
assert.equal(orders.target?.id, foe!.id);
assert.equal(linkedPosition(board, dog!), 5);
const escape = (state: typeof board) => activeActions({ ...state, activeUnitId: foe!.id })
  .some(t => t.kind === 'step' || t.kind === 'run');
assert.equal(escape(board), false);
assert.equal(escape({ ...board, units: units.filter(u => u !== other) }), true);
board.beginActivation(handler!.id);
for (const hound of [dog!, other!]) {
  const active = store.getState().units.find(u => u.id === hound.id)!;
  assert.equal(active.movementBonus, (hound.movementBonus ?? 0) + 2);
  assert.equal(active.runBonus, (hound.runBonus ?? 0) + 2);
  assert.equal(active.meleeMasteryBonusUntilActivation, 1);
}
const edge = { ...dog!, position: board.deploymentZones[0]!.hexsons[0]! };
const fog = { ...board, scenario: 'embraceOfDeath' as const };
assert.ok(supportFogRisk({ ...fog, turn: 1 }, edge) > 0);
const domination = { ...board, scenario: 'domination' as const, turn: 1,
  units: units.map(u => u === handler || u === foe ? { ...u, isLeader: true } : u),
  scenarioMarkers: [{ id: 'm', name: 'M', kind: 'common' as const, owner: null, position: handler!.position }] };
const prediction = scoreForecast(domination);
assert.equal(prediction.next.player1, prediction.current.player1 + 1);
assert.equal(board.stats.player1.dominationPoints, 0);
console.log('OK: команды до активации псов, хватка, туман, очки Доминации');
