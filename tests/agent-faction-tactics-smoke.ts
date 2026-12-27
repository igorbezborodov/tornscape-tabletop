import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardActionToTile } from '../src/lib/rosterRules';
import { useGameStore as store, type GameState } from '../src/store/gameStore';
import { approachDistance } from '../src/agent/approach';
import { factionTactics } from '../src/agent/factionTactics';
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
const [body, ally, foe] = base.units.map(u => ({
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
const move = (s: GameState, q: number, r = 0) =>
  factionTactics(s, prompt, { type: 'move', to: at(q, r) });

const center = [...base.hexsonCenters].map(k => k.split(',').map(Number))
  .find(([q, r]) => base.hexsonCenters.has((q! + 3) + ',' + (r! - 1)))!;
const a = at(center[0]!, center[1]!);
const b = at(a.q + 3, a.r - 1);
const worm = state([{ ...body!, underground: true }, { ...ally!, position: a }, { ...foe!, position: b }]);
const surface = (p: typeof a) => factionTactics(worm, { ...prompt, kind: 'surface' },
  { type: 'promptOption', optionId: p.q + ',' + p.r });
assert.ok(surface(b) > 0 && surface(a) < 0, 'Линдвурм различает своих и врагов');

const rush = state([{ ...ally!, position: a }]);
rush.scenario = 'breakthrough';
rush.deploymentZones = [{ id: 'east', player: 'player2', hexsons: [b], label: 'Восток' }];
assert.ok(move(rush, b.q, b.r) > 0);
assert.ok(factionTactics(rush, prompt, { type: 'selectAction', actionId: 'run' }) > 0);
rush.units = [{ ...ally!, position: b }];
assert.ok(move(rush, a.q, a.r) < 0, 'Не бросать уже занятую зону');
rush.scenario = 'domination';
rush.scenarioMarkers = [{ kind: 'common', id: 'm', owner: null, position: a, carrierUnitId: null }];
assert.ok(move(rush, a.q, a.r) > move(rush, b.q, b.r));
rush.scenarioMarkers[0]!.owner = 'player1';
assert.equal(move(rush, a.q, a.r), 0);

for (const faction of ['engeln', 'galiath', 'test']) {
  const guard = state([
    { ...ally!, hp: 5, position: at(4) },
    { ...ally!, id: 'leader', faction, position: at(5), isLeader: true, hp: 5 },
    { ...foe!, position: at(8) },
  ]);
  assert.equal(move(guard, 7) > move(guard, 3), faction !== 'test', faction);
  assert.equal(move(guard, 7), factionTactics(guard, prompt, { type: 'promptOption', optionId: '7,0' }));
}

const shooter = state([
  { ...foe!, player: 'player1', faction: 'galiath', position: at(4), id: 'shooter',
    attackTiles: foe!.attackTiles.map(t => ({ ...t, range: 2 })) },
  { ...ally!, player: 'player2', position: at(10), attackTiles: [] },
]);
shooter.terrain = new Map();
assert.ok(move(shooter, 6) > move(shooter, 0), 'Стрелок выбирает позицию в пределах дальности');

const sniper = state([
  { ...foe!, player: 'player1', faction: 'galiath', isLeader: true, position: at(4), id: 'sniper' },
  { ...ally!, player: 'player2', position: at(10), attackTiles: [] },
]);
sniper.terrain = new Map();
assert.ok(move(sniper, 6) > move(sniper, 9), 'Дальнобойный командир сохраняет дистанцию');

const burrow = body!.attackTiles.find(t => t.kind === 'burrow')!;
const dive = (s: GameState) => factionTactics(s, prompt, { type: 'selectAction', actionId: burrow.id });
const chase = state([{ ...body!, position: at(4) }, { ...foe!, position: at(16) }]);
assert.ok(dive(chase) > 0, 'Уходить под землю, если до противника не дотянуться');
assert.ok(dive({ ...chase, turn: 6 }) < 0, 'В последний ход выхода уже не будет');
assert.ok(dive({ ...chase, scenarioMarkers: [{ id: 'm', kind: 'portable', owner: 'player1',
  position: at(4), carrierUnitId: body!.id }] }) < 0, 'Не бросать переносимый маркер');
const ready = state([{ ...body!, position: a, burrowOrigin: a, underground: true }, { ...foe!, position: b }]);
const priority = (s: GameState) => factionTactics(s, prompt, { type: 'beginActivation', unitId: s.units[0]!.id });
assert.ok(priority(ready) > 0, 'Выйти до ухода цели из радиуса');

const courier = { ...ally!, position: a, faction: 'galiath' };
for (const [from, to] of [[a, b], [b, a]] as const) {
  const race = state([{ ...courier, position: from }]);
  race.scenario = 'breakthrough';
  race.deploymentZones = [
    { id: 'west', player: 'player1', hexsons: [from] },
    { id: 'east', player: 'player2', hexsons: [to] },
  ];
  race.terrain = new Map();
  assert.ok(approachDistance(race, courier, from) > approachDistance(race, courier, to));
  assert.ok(move(race, to.q, to.r) > move(race, from.q, from.r));
}
const general = { ...ally!, hp: 3, isLeader: true, position: at(8), faction: 'engeln' };
const threatened = state([general, { ...foe!, position: at(12) },
  { ...foe!, id: 'second', position: at(13) }]);
threatened.terrain = new Map();
const single = { ...threatened, units: threatened.units.slice(0, 2) };
assert.ok(priority(threatened) > priority(single), 'Учитывать вторую атаку на командира');
assert.equal(priority({ ...threatened, units: [...single.units,
  { ...threatened.units[2]!, activated: true }] }), priority(single));

const node = state([{ ...ally!, faction: 'engeln', position: b, points: 15 },
  { ...foe!, position: a, points: 10, attackTiles: [] }]);
node.scenario = 'source';
node.scenarioMarkers = [{ kind: 'common', id: 'node', owner: null, position: a, carrierUnitId: null }];
assert.ok(move(node, a.q, a.r) > move(node, b.q, b.r), 'Занять узел при перевесе по очкам');
const outmatched = { ...node, units: [{ ...node.units[0]!, points: 5 }, node.units[1]!] };
assert.equal(move(outmatched, a.q, a.r), 0, 'Не считать меньшую стоимость захватом');

const backup = state([{ ...courier, id: 'backup', position: a, runMovement: 4 },
  { ...courier, id: 'front', position: a, runMovement: 8, activated: true }]);
backup.scenario = 'breakthrough';
backup.deploymentZones = [{ id: 'east', player: 'player2', hexsons: [b] }];
const runScore = (turn: number) => factionTactics({ ...backup, turn }, prompt,
  { type: 'selectAction', actionId: 'run' });
assert.equal(runScore(2), 0);
assert.ok(runScore(5) > 0, 'Подстраховать уже активированного передового бойца');
backup.units[1]!.position = b;
assert.equal(runScore(5), 0, 'Зона уже занята');

const well = state([{ ...ally!, faction: 'engeln', position: b, carriedCrystals: 1 }]);
well.scenario = 'etherWells';
well.scenarioMarkers = [{ kind: 'common', id: 'well', isWell: true, owner: null, position: a, carrierUnitId: null }];
assert.ok(move(well, a.q, a.r) > move(well, b.q, b.r));
well.units[0]!.carriedCrystals = 0;
assert.equal(move(well, a.q, a.r), 0);

const mortar = { ...foe!, faction: 'castilla', isLeader: true, position: at(9),
  attackTiles: foe!.attackTiles.map(t => t.kind === 'rangedAttack' ? { ...t, area: 'region' as const } : t) };
const archer = { ...foe!, player: 'player1' as const, id: 'archer', position: at(6), faction: 'engeln' };
const counterFire = state([archer, mortar]);
counterFire.terrain = new Map();
counterFire.activation!.selectedActionId = archer.attackTiles.find(t => t.kind === 'rangedAttack')!.id;
const gunScore = () => factionTactics(counterFire, prompt, { type: 'selectAttackTarget', targetId: mortar.id });
assert.ok(gunScore() > 0, 'Учитывать шанс подавить орудие до выстрела');
mortar.activated = true;
assert.equal(gunScore(), 0);
