import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardActionToTile } from '../src/lib/rosterRules';
import { useGameStore as store } from '../src/store/gameStore';
import { specialActionTargets, supportOrigins } from '../src/lib/specialActions';
import { AgentRunner } from '../src/agent/runner';
import { supportFogRisk, supportPosition } from '../src/agent/support';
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
  [roster('alchemist'), roster('homunculus'), roster('untoten_1')],
  [roster('guardsman_musketeer')], { scenario: 'meetingEngagement', hazard: 'none' },
);
const units = store.getState().units.map((u, i) => ({
  ...u, deployed: true, reserve: false, activated: i >= 2,
  linkGroupId: i < 2 ? 'pair' : undefined,
  linkRole: i === 0 ? 'leader' as const : i === 1 ? 'member' as const : undefined,
  position: { q: [4, 6, 10, 17][i]!, r: 0 }, hp: i === 2 ? 1 : u.hp,
}));
store.setState({ setupStage: 'complete', currentPlayer: 'player1', phase: 'activation', units,
  activation: null, terrain: new Map(), whirlwinds: [], godHand: {player1: [], player2: []},
  smokeCharges: [], poisonClouds: [], matchFinished: false, selectionStack: [] });
const initial = store.getState();
const [owner, helper, target] = units;
const heal = owner!.attackTiles.find(t => t.name === 'ЛЕЧЕНИЕ НЕ-ЖИЗНИ')!;
assert.equal(specialActionTargets(initial, owner!, heal).length, 0);
const edge = { ...helper!, position: initial.deploymentZones[0]!.hexsons[0]! };
assert.equal(supportFogRisk(initial, edge), 0);
const fog = { ...initial, scenario: 'embraceOfDeath' as const };
assert.ok(supportFogRisk({ ...fog, turn: 1 }, edge) > 0);
assert.ok(supportFogRisk({ ...fog, turn: 2 }, edge) > supportFogRisk({ ...fog, turn: 1 }, edge));
const near = { ...helper!, position: { q: 9, r: 0 } };
const second = { ...near, id: 'second', position: { q: 10, r: 1 } };
const doubled = { ...initial, units: [...units, second] };
assert.ok(supportPosition(initial, near)! > supportPosition(doubled, near)!);
assert.ok(specialActionTargets(doubled, owner!, heal).some(t => t.id === target!.id));

const runner = new AgentRunner({ controllers: {
  player1: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 7 },
  player2: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 8 },
} });
const original = Math.random;
try {
  Math.random = () => 0;
  for (let i = 0; i < 24; i++) {
    if (!runner.step()) break;
    const state = store.getState();
    if (state.units.find(u => u.id === target!.id)!.hp > 1 || state.currentPlayer !== 'player1') break;
  }
} finally {
  Math.random = original;
}
const end = store.getState();
assert.ok(end.units.find(u => u.id === target!.id)!.hp > 1, 'Нет лечения через помощника');
assert.deepEqual(end.units.find(u => u.id === owner!.id)!.position, owner!.position);

const engineer = { ...owner!, keywords: ['Инженер', 'Кригмарк'] };
const mechanic = { ...helper!, abilities: [{ name: 'ПОМОЩНИК ИНЖЕНЕРА', text: '' }] };
const origins = (q: number) => supportOrigins({
  ...initial, units: [engineer, { ...mechanic, position: { q, r: 0 } }],
}, engineer, 'repair');
assert.equal(origins(6).length, 2);
assert.equal(origins(17).length, 1);
console.log('OK: дистанционное лечение, второй помощник и дистанция инженера');
