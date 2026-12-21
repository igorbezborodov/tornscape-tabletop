import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardActionToTile } from '../src/lib/rosterRules';
import { useGameStore as store, activeActions, summonSlot } from '../src/store/gameStore';
import { chooseReaction } from '../src/agent/reactionChoice';
import { leapScore, summonScore } from '../src/agent/skillUse';
import { assaultOrder, agentRoute, hammerRisk, crossesFlame } from '../src/agent/tactics';
import { unitFootprint } from '../src/lib/footprint';
import { hexKey } from '../src/lib/hex';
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

const setup = (subject: string, foe = 'guardsman_musketeer', support?: string) => {
  const own = [roster(subject)];
  if (support) own.push(roster(support));
  store.getState().startGameWithRosters(own, [roster(foe)], { scenario: 'meetingEngagement', hazard: 'none' });
  const units = store.getState().units.map((u,i) => ({ ...u, deployed: true, reserve: false,
    activated: false, position: u.player === 'player2' ? { q: 6, r: -2 } : { q: i, r: 0 } }));
  const pools = { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 };
  store.setState({ setupStage: 'complete', currentPlayer: 'player1', phase: 'activation', units,
    activation: null, terrain: new Map(), whirlwinds: [], godHand: {player1: [], player2: []},
    smokeCharges: [], poisonClouds: [], matchFinished: false, selectionStack: [],
    faithByDomain: { player1: { ...pools }, player2: { ...pools } } });
  return store.getState();
};
for (const name of ['khargal','aent','gabrielit_monk','brammn_hero']) {
  const s = setup(name);
  const unit = s.units[0]!;
  const tile = unit.attackTiles.find(t => t.kind === 'summon')!;
  const slot = summonSlot(s, unit, tile);
  assert.ok(slot, name);
  assert.ok(!unitFootprint(unit, s.hexsonCenters).hexes.some(h => hexKey(h) === hexKey(slot)));
  store.getState().beginActivation(unit.id);
  assert.ok(activeActions(store.getState()).some(t => t.id === tile.id));
  store.getState().selectAction(tile.id);
  const after = store.getState();
  const added = after.units.find(u => u.summoned?.sourceUnitId === unit.id);
  assert.ok(added, name);
  assert.equal(added.activated, false);
  assert.equal(summonSlot(after, unit, { ...tile, summon: { ...tile.summon!, limit: 1 } }), null);
}

const gates = setup('gabrielit_monk');
const monk = gates.units[0]!;
const gateValue = (kind: string, q: number) => summonScore({ ...gates,
  units: [monk, { ...gates.units[1]!, position: { q, r: -2 } }] }, monk,
  monk.attackTiles.find(t => t.summon?.kind === kind)!);
assert.ok(gateValue('marauder', 3) > gateValue('succubus', 3));
assert.ok(gateValue('succubus', 8) > gateValue('marauder', 8));

const bard = setup('boyd','guardsman_musketeer','guardsman_musketeer');
const [singer, friend, enemy] = bard.units as [Unit, Unit, Unit];
const defense = singer.attackTiles.find(t => t.kind === 'defend')!;
const response = (ally: Unit) => chooseReaction({ ...bard, units: [singer, ally, enemy], activeUnitId: enemy.id },
  singer, singer.attackTiles, defense);
assert.equal(response(friend), defense);
assert.equal(response({ ...friend, hp: 1 })?.name, 'ИСЦЕЛЯЮЩАЯ МЕЛОДИЯ');
assert.equal(response({ ...friend, stateMarkers: ['panic'] })?.name, 'ПЕСНЬ ОБОДРЕНИЯ');

for (const name of ['zurbag_butcher', 'kefer_modification_c']) {
  const s = setup(name);
  const target = { ...s.units[0]!, hp: 1 };
  const attacker = { ...s.units[1]!, position: { q: 1, r: 0 } };
  const blow = { ...attacker.attackTiles.find(t => t.kind === 'meleeAttack')!,
    damage: 4, pool: { attack: 8, mastery: 2, agility: 0 } };
  attacker.attackTiles = [blow];
  store.setState({ units: [target, attacker], currentPlayer: attacker.player,
    deploymentZones: s.deploymentZones.map(z => ({ ...z, player: z.id === 'east' ? target.player : attacker.player })) });
  store.getState().beginActivation(attacker.id);
  const active = store.getState();
  const danger = { ...active, activation: { ...active.activation!, selectedActionId: blow.id } };
  const tiles = target.attackTiles;
  const guard = tiles.find(t => t.kind === 'defend');
  assert.equal(chooseReaction(danger, target, tiles, guard)?.name,
    name === 'zurbag_butcher' ? 'БЕГСТВО' : 'ВЗРЫВ', name);
  if (name === 'kefer_modification_c') {
    const ally = { ...target, id: 'ally', position: { q: -1, r: 0 } };
    assert.equal(chooseReaction({ ...danger, units: [...danger.units, ally] }, target, tiles, guard), guard);
  }
}

const jump = setup('shadowstep_thief');
const thief = jump.units[0]!;
store.setState({ units: [thief, { ...jump.units[1]!, position: { q: 1, r: 0 } }] });
store.getState().beginActivation(thief.id);
const leap = thief.attackTiles.find(t => t.kind === 'leap')!;
store.getState().selectAction(leap.id);
assert.equal(store.getState().pendingFreeAttackPlan, null);
assert.ok(store.getState().activation?.reachable.length);
assert.ok(Number.isFinite(leapScore(store.getState(), thief, leap)));

for (const name of ['drazzgl', 'qwarrn']) {
  const s = setup(name);
  const jumper = s.units[0]!;
  const tile = jumper.attackTiles.find(t => t.kind === 'leap')!;
  const wall = new Map(s.grid.filter(h => h.q === 2).map(h =>
    [hexKey(h), { type: 'ruins' as const, coverBonus: 0 }]));
  store.setState({ terrain: wall });
  store.getState().beginActivation(jumper.id);
  const value = leapScore(store.getState(), jumper, tile);
  assert.ok(value > 5, name + ' ' + value);
  store.getState().selectAction(tile.id);
  assert.ok(store.getState().activation?.reachable.some(h => h.q > 2), name);
}

const duel = setup('richard_first_knight', 'taorgas_hammer');
const knight = { ...duel.units[0]!, isLeader: true };
const brute = { ...duel.units[1]!, position: { q: 6, r: -2 }, timeMarkers: 0 };
const battlefield = { ...duel, units: [knight, brute] };
const advancing = hammerRisk(battlefield, knight);
assert.ok(advancing > 0, 'Угроза после Шага');
assert.equal(hammerRisk({ ...duel, units: [knight, { ...brute, activated: true }] }, knight), 0);
assert.equal(hammerRisk({ ...duel, units: [knight, { ...brute, noStepRunUntilActivation: true }] }, knight), 0);
assert.ok(hammerRisk({ ...duel, units: [knight, { ...brute, position: { q: 3, r: -1 } }] }, knight) > advancing);

const shield = { ...knight, id: 'shield', isLeader: false, position: { q: 3, r: -1 } };
assert.ok(hammerRisk({ ...duel, units: [knight, shield, brute] }, knight) > 0,
  'Пехоту Таоргас может вытолкнуть');
const ruins = new Map([[hexKey(shield.position), { type: 'ruins' as const, coverBonus: 0 }]]);
assert.equal(hammerRisk({ ...battlefield, terrain: ruins }, knight), 0,
  'Руины перекрывают точку для Шага с ударом');

const fire = setup('richard_first_knight');
const walker = { ...fire.units[0]!, isLeader: true };
const flame = { q: 1, r: 0 };
store.setState({ units: [walker, fire.units[1]!], terrain: new Map([[hexKey(flame), { type: 'flame', coverBonus: 0 }]]) });
store.getState().beginActivation(walker.id);
store.getState().selectAction('step');
const crossing = store.getState();
const route = agentRoute(crossing, { q: 2, r: 0 });
assert.ok(route && route.path.length === 4 && route.risk === 0);
assert.ok(route.path.every(h => !crossesFlame(crossing, walker, h)));
const forced = agentRoute(crossing, { q: 3, r: 0 });
assert.ok(forced && forced.risk > 0);
const alreadyHit = { ...crossing, activation: { ...crossing.activation!, hazardsTriggered: ['flame' as const] } };
assert.equal(agentRoute(alreadyHit, { q: 3, r: 0 })?.risk, 0);

const flying = { ...walker, flightLevel: 2 as const };
const over = agentRoute({ ...crossing, units: [flying, fire.units[1]!] }, { q: 2, r: 0 });
assert.ok(over && over.path.length === 3 && over.risk === 0);
const pair = setup('richard_first_knight', 'possessed_rider_hand_mortar', 'guardsman_musketeer');
const commander = { ...pair.units[0]!, isLeader: true };
const battery = { ...pair.units[2]!, hp: 1 };
const team = { ...pair, units: [commander, pair.units[1]!, battery] };
const order = assaultOrder(team, 'player1');
assert.equal(order?.gun.id, battery.id);
assert.equal(order?.hit.actor.id, pair.units[1]!.id);
assert.equal(assaultOrder({ ...team, units: [commander, pair.units[1]!] }, 'player1'), null);
console.log('OK: призыв, выбор ауры, прыжок, обход огня и защита Ричарда от молота');
