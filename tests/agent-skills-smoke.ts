import { createSeededRandom } from '../src/agent/policy/random';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardActionToTile } from '../src/lib/rosterRules';
import { useGameStore as store, type GameState } from '../src/store/gameStore';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { applyAgentCommand, legalCommandsFor } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { promptFor } from '../src/agent/prompts';
import { effectValue, smokeValue, rushScore } from '../src/agent/indirect';
import { formationValue, initiativeChance, leaderDanger } from '../src/agent/tactics';
import { damageLaw, forecast } from '../src/agent/odds';
import type { ActionTile, RosterUnitInput, Unit } from '../src/types/game';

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
const policy = createHeuristicPolicy(4, undefined, 'hard', 'balanced');
const choose = () => {
  const state = store.getState();
  const prompt = promptFor(state)!;
  const decision = policy({ state, prompt, commands: legalCommandsFor(state, prompt.player),
    observation: observationFor(state, prompt.player) })!;
  assert.ok(decision, prompt.kind);
  assert.ok(applyAgentCommand(decision.command));
  return decision.command;
};
const start = (own: RosterUnitInput[]) => {
  store.getState().startGameWithRosters(own, [roster('guardsman_musketeer')], {scenario: 'meetingEngagement', hazard: 'none'});
  const initial = store.getState();
  store.setState({
    setupStage: 'complete', phase: 'activation', currentPlayer: 'player1', activation: null,
    units: initial.units.map((u,i) => ({...u, deployed: true, reserve: false, activated: false,
      position: u.player === 'player1' ? {q:i,r:0} : {q:9,r:-3} })),
    terrain: new Map(), whirlwinds: [], poisonClouds: [], smokeCharges: [], selectionStack: [],
    godHand: {player1:[],player2:[]}, matchFinished: false,
  });
  return store.getState();
};
const state = start([roster('stormtrooper_reaper')]);
const [actor, enemy] = state.units as [Unit, Unit];
const cloud = actor.attackTiles.find(t => t.poisonCloud)!;
const scythe = actor.attackTiles.find(t => t.kind === 'meleeAttack')!;
const rush = actor.attackTiles.find(t => t.kind === 'rush')!;
assert.ok(rush && cloud && scythe);
const expected = (s: GameState, a: Unit, b: Unit, t: ActionTile) =>
  forecast(damageLaw(s, a, b, t), b.hp).dealt;
assert.ok(expected(state, actor, enemy, cloud) > 0);
assert.ok(expected(state, actor, {...enemy, stateMarkers:['poisoned']}, scythe) >
  expected(state, actor, enemy, scythe));
const close = {...enemy, position:{q:3,r:-1}};
const near = {...state, units:[actor,close]};
const friend = {...actor, id:'friend',position:{q:4,r:-1},hp:1};
assert.ok(effectValue(near,actor,close,cloud)>0);
const rampaging: Unit = { ...close, statuses: ['rampage'] };
const beforePreview = store.getState();
assert.ok(effectValue({ ...near, units: [actor, rampaging] }, actor, rampaging, cloud) > 0);
assert.equal(store.getState(), beforePreview, 'Прогноз облака не должен открывать окно Разгула');
assert.ok(!rampaging.stateMarkers.includes('poisoned'));
assert.ok(effectValue({...near,units:[actor,close,friend]},actor,close,cloud)<0);
assert.ok(rushScore(state,actor,rush)>5);
store.getState().beginActivation(actor.id);
const opening = choose();
assert.deepEqual(opening,{type:'selectAction',actionId:rush.id});
assert.equal(choose().type,'promptOption');
const follow = choose();
assert.deepEqual(follow,{type:'selectAction',actionId:'rush:'+rush.id+':'+cloud.id});
assert.deepEqual(choose(), { type: 'promptOption', optionId: enemy.id });

const shot: ActionTile = {...scythe,kind:'rangedAttack',range:7};
const gun = {...enemy,attackTiles:[shot]};
const ally = {...actor,attackTiles:[],isLeader:true};
const board = {...state,units:[ally,gun]};
const smoke = smokeValue(board,'player1',gun.position,actor.id);
assert.ok(smoke>0);
assert.ok(smokeValue(board,'player2',gun.position,'different')<0);
const poor = {...board,poisonClouds:[{id:'p',position:gun.position,owner:'player1' as const,createdTurn:1,level:1 as const}]};
assert.ok(expected(poor,gun,ally,shot)<expected(board,gun,ally,shot));
const area = {...shot,area:'region' as const};
assert.equal(expected(poor,gun,ally,area),expected(board,gun,ally,area));
const optics = {...gun,abilities:[{name:'ОККУЛЯРЫ СУМРАЧНОГО ВЗОРА',text:''}]};
assert.equal(expected(poor,optics,ally,shot),expected(board,optics,ally,shot));
assert.ok(initiativeChance({...board,initiativeBonus:{player1:1,player2:0}},'player1')>0.5);



const shootersAt = (count: number) => ({
  ...board,
  units: [ally, ...Array.from({ length: count }, (_, i) =>
    ({ ...gun, id: 'enemy' + i, position: { q: 5, r: -1 - i } }))],
});
const twoShots = leaderDanger(shootersAt(2), ally)!;
const threeShots = leaderDanger(shootersAt(3), ally)!;
assert.ok(threeShots.kill > twoShots.kill);

// Без дымовой завесы сразу несколько стрелков могут добить лидера.
const fog = start([roster('wavebreaker_swords')]);
const grenadier = { ...fog.units[0]!, isLeader: true, hp: 2 };
const spotter = { ...fog.units[1]!, position: { q: 3, r: -1 } };
const shooters = [-2, -1, 0, 1, 2].map(i => ({
  ...spotter, id: 'sniper' + i, position: { q: 5, r: -2 + i },
  attackTiles: spotter.attackTiles.map(t => ({ ...t, range: 8 })),
}));
store.setState({ units: [grenadier, spotter, ...shooters] });
store.getState().beginActivation(grenadier.id);
const grenade = grenadier.attackTiles.find(t => t.smokeCharge)!;
assert.deepEqual(choose(), { type: 'selectAction', actionId: grenade.id });

const link = start([roster('hadram'), roster('scarab')]);
assert.ok(formationValue(link, link.units[0]!) > 0);
assert.equal(formationValue(link, { ...link.units[1]!, position: { q: 10, r: -5 } }), 0);

const members: Record<string,string> = {
  stingray_captain:'stingray_seeman_1', officer_priory_of_hope:'gerrilyas_musketeer',
  coast_guard_officer:'coast_guard_musket', guardsman_officer:'guardsman_musketeer',
  hoakin_de_esperando_captan_of_targera:'heavy_castilla_sturm_musket',
  stormtrooper_sergant:'stormtrooper_reaper', stormtrooper_reaper_sergant:'stormtrooper_reaper',
};
for (const [captain,member] of Object.entries(members)) {
  const s = start([roster(captain),roster(member,'one'),roster(member,'two')]);
  const officer = s.units[0]!;
  assert.ok(formationValue(s, officer) > 0, captain);
  assert.ok(formationValue(s, s.units[1]!) > 0, captain);
  assert.equal(formationValue(s, { ...s.units[1]!, position: { q: 10, r: -5 } }), 0, captain);
  store.setState({ units: s.units.map(u => u.player === 'player2'
    ? { ...u, hp: 20, position: { q: 4, r: -1 } } : u) });
  assert.deepEqual(choose(), { type: 'beginActivation', unitId: officer.id }, captain);
  assert.equal(store.getState().pendingOfficerActivation?.candidates.length,2,captain);
  for (let i=0;i<3;i++) choose();
  assert.equal(store.getState().pendingOfficerActivation,null);
  assert.equal(store.getState().units.filter(u => u.temporaryActivationGroupId).length, 3, captain);
  if (captain === 'guardsman_officer') {
    // Разрешаем реакции защитника, но не обычную активацию между выстрелами.
    const saveRandom = Math.random;
    Math.random = createSeededRandom(17);
    const fired = new Set<string>();
    try {
      for (let i = 0; i < 220; i++) {
        const before = store.getState();
        const prompt = promptFor(before)!;
        if (prompt.player === 'player2' && !before.activation) break;
        const command = choose();
        const shooter = before.units.find(u => u.id === before.activation?.unitId);
        if (command.type === 'selectAction' && shooter?.attackTiles.some(
          t => t.id === command.actionId && t.kind === 'rangedAttack',
        )) fired.add(shooter.id);
      }
    } finally {
      Math.random = saveRandom;
    }
    assert.equal(fired.size, 3);
    assert.equal(promptFor(store.getState())?.player, 'player2');
    assert.ok(store.getState().units[3]!.hp < 20);
  }
}
console.log('OK: граната, рывок, видимость и семь офицеров');
