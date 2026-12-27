import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardActionToTile } from '../src/lib/rosterRules';
import { useGameStore as store, type GameState } from '../src/store/gameStore';
import { squadOrders } from '../src/agent/squadOrders';
import type { AgentPrompt } from '../src/agent/types';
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
  [roster('lindwurm_blackthorn'), roster('alraune_blackthorn')],
  [roster('guardsman_musketeer')], { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const [, ally, foe] = base.units.map(u => ({
  ...u, deployed: true, reserve: false, faction: 'blackthorn',
}));
const at = (q: number, r = 0) => ({ q, r });
const prompt: AgentPrompt = {
  id: 'test', player: 'player1', kind: 'movement', title: '', options: [], required: true,
  payload: { purpose: 'moveDestination' },
};
const state = (units: GameState['units']): GameState => ({
  ...base, turn: 2, units, activation: { unitId: units[0]!.id, usage: { actionIds: [], attackUsed: false, timeSpent: 0 } } as GameState['activation'],
});

const soldier = { ...ally!, id: 'guard', position: at(7), points: 12, activated: false };
const enemy = { ...foe!, position: at(10), activated: false };
const allyGun = { ...enemy, id: 'gun', player: 'player1' as const, position: at(6), timeMarkers: 3 };
const field = (...units: GameState['units']) => ({ ...state(units), terrain: new Map() });
const move = (s: GameState, q: number) => squadOrders(s, prompt, { type: 'move', to: at(q) });
const activate = (s: GameState) => squadOrders(s, prompt, { type: 'beginActivation', unitId: s.units[0]!.id });

const chief = { ...soldier, faction: 'galiath', isLeader: true, hp: 2 };
const danger = field(chief, { ...enemy, faction: 'krigmark', isLeader: true });
assert.ok(activate(danger) > 0);
assert.ok(move(danger, 9) < move(danger, 4), 'Не оставлять командира перед стрелком');
assert.equal(activate(field(chief, { ...enemy, activated: true })), 0);

const front = { ...soldier, faction: 'galiath', position: at(10), id: 'front', hp: 6 };
const race = field({ ...soldier, faction: 'galiath' }, front, { ...enemy, position: at(12) });
race.scenario = 'breakthrough';
race.deploymentZones = [{ id: 'east', player: 'player2', hexsons: [at(10)] }];
assert.ok(move(race, 11) > move(race, 5), 'Второй боец связывает перехватчика');

const swarm = field({ ...allyGun, faction: 'engeln' },
  { ...enemy, isLeader: true, faction: 'chasm' }, { ...enemy, id: 'imp', position: at(11) });
assert.ok(move(swarm, 8) < move(swarm, 4));

const shot = allyGun.attackTiles.find(t => t.kind === 'rangedAttack' && !t.reaction)!;
const fire = (s: GameState) => {
  s.activation!.selectedActionId = shot.id;
  return squadOrders(s, prompt, { type: 'selectAttackTarget', targetId: enemy.id });
};
const victim = { ...enemy, hp: 1, defensePool: { defense: 0, agility: 0 } };
const fallen = { ...soldier, dead: true, hp: 0, points: 40 };
assert.equal(fire(field(allyGun, victim)), 0);
assert.ok(fire(field(allyGun, victim, fallen)) > 0, 'После потери бойца выбираем добивание');
assert.equal(fire(field(allyGun, victim, { ...fallen, points: 10 })), 0);

const guard = { ...soldier, id: 'second', position: at(11) };
assert.ok(move(field({ ...soldier, faction: 'chasm' }, enemy), 9) > 0);
assert.equal(move(field({ ...soldier, faction: 'chasm' }, enemy, guard), 9), 0);
assert.ok(move(field({ ...soldier, faction: 'priory_of_hope' }, enemy, guard), 9) > 0);
assert.ok(move(field({ ...soldier, faction: 'broomgar_horde', linkGroupId: 'group' },
  enemy, { ...guard, linkGroupId: 'group' }), 8) > 0);
assert.ok(move(field({ ...soldier, faction: 'krigmark' }, { ...enemy, stateMarkers: ['poisoned'] }), 9) > 0);
assert.ok(move(field({ ...allyGun, faction: 'keld' }, { ...victim, attackTiles: [] }), 6) > 0);
const cannon = { ...allyGun, faction: 'castilla', attackTiles: [{ ...shot, area: 'region' as const }] };
assert.ok(move(field(cannon, enemy), 9) < 0);

const engelnLeader = { ...chief, faction: 'engeln', hp: 4 };
const castillaGun = { ...victim, isLeader: true, faction: 'castilla', attackTiles: [{ ...shot, area: 'region' as const }] };
const exposedLeader = field(engelnLeader, castillaGun);
assert.ok(move(exposedLeader, 8) < move(exposedLeader, 9), 'Лидер не подставляется под свободную мортиру');
assert.equal(move(field(engelnLeader, { ...castillaGun, activated: true }), 8), 0);
assert.ok(fire(field({ ...allyGun, faction: 'engeln', isLeader: true }, castillaGun)) > 0);
assert.equal(fire(field({ ...allyGun, faction: 'engeln', isLeader: true }, { ...castillaGun, activated: true })), 0);
assert.ok(move(field({ ...soldier, id: 'escort', faction: 'engeln' }, engelnLeader, castillaGun), 8) < 0);
assert.ok(activate(field({ ...engelnLeader, hp: 1 }, castillaGun)) > 0);
assert.equal(activate(field({ ...engelnLeader, hp: 1 }, { ...castillaGun, activated: true })), 0);
assert.equal(move(field(engelnLeader, { ...soldier, id: 'protector', position: at(9) }, castillaGun), 8), 0);
const interceptor = { ...soldier, id: 'interceptor', faction: 'engeln', hp: 12 };
const rearLeader = { ...engelnLeader, position: at(4) };
const secondGun = { ...castillaGun, id: 'second-mortar', isLeader: false, position: at(13) };
assert.ok(move(field(interceptor, rearLeader, castillaGun), 9) > 0);
assert.equal(move(field(interceptor, rearLeader, castillaGun, secondGun), 9), 0,
  'Не дублировать поощрение перехвата под второй свободной мортирой');
