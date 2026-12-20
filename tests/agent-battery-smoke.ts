import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { useGameStore as store, canSeeInState, MAX_TURNS } from '../src/store/gameStore';
import { batteryRisk } from '../src/agent/tactics';
import { cardActionToTile } from '../src/lib/rosterRules';
import type { RosterUnitInput, Unit } from '../src/types/game';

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

store.getState().startGameWithRosters([roster('richard_first_knight')],
  [roster('possessed_rider_hand_mortar')], {scenario: 'meetingEngagement', hazard: 'none'});
const initial = store.getState();
const [hero, gun] = initial.units.map((u,i) => ({
  ...u, deployed: true, reserve: false, activated: false, isLeader: i === 0,
  position: i ? { q: 9, r: -3 } : { q: 0, r: 0 },
})) as [Unit, Unit];
const state = { ...initial, activation: null, units: [hero, gun], terrain: new Map(),
  whirlwinds: [], smokeCharges: [], poisonClouds: [], turn: 2 };
const risk = (enemy: Unit) => batteryRisk({ ...state, units: [hero, enemy] }, hero);
const exposure = risk(gun);
assert.ok(exposure > 0);
assert.equal(risk({ ...gun, canStep: false }), 0);
assert.equal(risk({ ...gun, statuses: ['entangled'] }), 0);
assert.equal(risk({ ...gun, dead: true }), 0);
assert.equal(batteryRisk(state, { ...hero, isLeader: false }), 0);
const used = { ...gun, activated: true };
assert.ok(risk(used) > 0 && risk(used) < exposure);
assert.equal(batteryRisk({ ...state, units: [hero, used], turn: MAX_TURNS }, hero), 0);
assert.equal(risk({ ...gun, attackTiles: [...gun.attackTiles, ...gun.attackTiles] }), exposure);

// Укрытие от исходной позиции не гарантирует защиту после шага.
const sheltered = { ...hero, position: { q: 4, r: -1 } };
const board = { ...state, units: [sheltered, gun],
  terrain: new Map([['5,-2', { type: 'ruins' as const, coverBonus: 0 }]]) };
assert.equal(canSeeInState(board, gun, sheltered).visible, false);
assert.ok(batteryRisk(board, sheltered) > 0);
assert.equal(batteryRisk({ ...board, units: [sheltered, { ...gun, canStep: false }] }, sheltered), 0);
console.log('OK: угроза мобильной батареи и обход укрытия');
