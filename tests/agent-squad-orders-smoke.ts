import { commandsForPrompt } from '../src/agent/legal';
import { officerPlan, fireCost, burnRisk } from '../src/agent/tactics';
import { crystalDemand, expectedCrystals, machineFacing, openingResearch, researchDeployment } from '../src/agent/openingTactics';
import { defenseArcFor } from '../src/lib/technique';
import { createHeuristicPolicy, researchPosition } from '../src/agent/policy/heuristic';
import { stableBattleOrder } from '../src/lib/battleOrder';
import { turningPoints } from '../scripts/battleTurningPoints';
import { exposedCommand, flankScreen, prisonerDuties, flankDanger, commandValue, leaderSwing, swampRisk, crystalRelay, abyssDelivery, galiathExposure, horizontalOpening, frontAxis, preservationValue, exchangeForecast, batteryValue, fireExposure, formationValue, richardExit, closingExposure, enemyReplies, retreatValue, approachForecast, deliveryGain, relayGain, relayPriority, sandCost, openingValue, objectiveTrade, refinePositionChoices } from '../src/agent/positionPlan';
import { strategicPlanFor } from '../src/agent/strategy';
import { conversionPriority, cardTargetValue } from '../src/agent/cardPlan';
import { regionAttackHexes } from '../src/lib/footprint';
import { regionAttackHexesForOrientation, regionAttackOrientations } from '../src/lib/footprint';
import { hexsonNeighbors, hexsonOf } from '../src/lib/hex';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardActionToTile } from '../src/lib/rosterRules';
import { useGameStore as store, type GameState } from '../src/store/gameStore';
import { openingScreen, volleyValue, squadOrders } from '../src/agent/squadOrders';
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

store.setState({ score: { scenario: 'source', player1: 5, player2: 1, winner: 'player1' } });
store.getState().startGameWithRosters(
  [roster('lindwurm_blackthorn'), roster('alraune_blackthorn')],
  [roster('guardsman_musketeer')], { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
assert.equal(base.score, null, 'Счёт предыдущей игры не переходит в новую');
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

// Два стрелка могут разделить огонь. Не засчитываем дважды убийство
// единственной цели и не включаем уже активированного участника.
{
  const leader = { ...soldier, id: 'officer', timeMarkers: 3, attackTiles: [],
    abilities: [{ name: 'ОФИЦЕР', text: 'Выберите бойцов с ключевыми словами Стрелок.' }] };
  const makeGun = (id: string, r: number) => ({ ...allyGun, id, keywords: ['Стрелок'],
    position: at(7, r), activated: false, canRun: false, canStep: false,
    attackTiles: [{ id: 'shot', name: 'Выстрел', kind: 'rangedAttack' as const,
      damage: 2, timeCost: 1, range: 6, pool: { attack: 4, agility: 0, mastery: 0 } }] });
  const a = makeGun('first', 1), b = makeGun('second', -1);
  const target = { ...enemy, hp: 1, defensePool: { defense: 0, agility: 0 } };
  const other = { ...target, id: 'other', position: at(10, -1) };
  const plan = (spent: boolean, split: boolean) => officerPlan({
    ...field(leader, a, { ...b, activated: spent }, target, ...split ? [other] : []),
    activation: null,
  }, leader);
  assert.deepEqual(plan(true, true).ids, ['first']);
  assert.equal(plan(false, true).ids.length, 2);
  assert.ok(plan(false, true).value > plan(false, false).value);
}

const chief = { ...soldier, faction: 'galiath', isLeader: true, hp: 2 };
{
  const leader = { ...chief, faction: 'castilla', name: 'Сальвадор Йерро', position: at(5) };
  const escort = { ...soldier, id: 'escort', position: at(7) };
  assert.ok(openingScreen(escort, [leader], at(15)) > openingScreen(escort, [leader], at(0)));
  assert.ok(openingScreen(leader, [escort], at(15)) > openingScreen(leader, [escort], at(0)));
  const gun = { ...allyGun, faction: 'castilla', position: at(7) };
  const follow = { ...gun, id: 'next', position: at(8, -1) };
  const shot = gun.attackTiles.find(t => t.kind === 'rangedAttack' && !t.reaction)!;
  const victim = { ...enemy, hp: (shot.damage ?? 1) + 1, position: at(9), defensePool: { defense: 0, agility: 0 } };
  const volley = (u: typeof follow) => volleyValue(field(gun, u, victim), gun, victim, shot);
  assert.ok(volley(follow) > volley({ ...follow, activated: true }), 'Повторный выстрел доступен только свежему союзнику');
  assert.equal(volley({ ...follow, position: at(1), attackTiles: [{ ...shot, range: 1 }] }), volley({ ...follow, activated: true }));
}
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

const endangered = field({ ...chief, faction: 'castilla' }, enemy);
assert.ok(activate(endangered) > 0, 'Лидер Кастилии не ждёт смертельного выстрела');
const rescuer = field({ ...soldier, faction: 'engeln' }, { ...enemy, position: at(14) });
rescuer.scenario = 'rescue';
rescuer.scenarioMarkers = [{ kind: 'prisoner', position: at(9), hp: 5, id: 'p' } as GameState['scenarioMarkers'][number]];
assert.ok(move(rescuer, 8) > move(rescuer, 2));
rescuer.scenario = 'whirlwindHunter';
rescuer.whirlwinds = [{ position: hexsonOf(at(8), rescuer.hexsonCenters), etherCrystals: 0,
  special: true } as GameState['whirlwinds'][number]];
assert.ok(move(rescuer, 8) > move(rescuer, 2));
const gatherer = field({ ...soldier, faction: 'keld' }, { ...enemy, position: at(14) });
gatherer.scenario = 'ancientStones';
gatherer.scenarioMarkers = [{ ...rescuer.scenarioMarkers[0]!, kind: 'portable' }];
assert.ok(move(gatherer, 8) > move(gatherer, 2));

const investigator = { ...soldier, faction: 'engeln',
  attackTiles: [{ ...shot, id: 'research', kind: 'investigate' as const, range: 1 }] };
const study = field(investigator, { ...enemy, position: at(14) });
study.scenario = 'whirlwindHunter';
study.whirlwinds = [{ ...rescuer.whirlwinds[0]!, id: 'empty', etherCrystals: 0 }];
const research = () => squadOrders(study, prompt, { type: 'selectAction', actionId: 'research' });
assert.ok(research() < 0);
study.whirlwinds.push({ ...study.whirlwinds[0]!, id: 'full', etherCrystals: 1 });
assert.ok(research() > 0);
const chooseVortex = (optionId: string) => squadOrders(study,
  { ...prompt, payload: { purpose: 'investigateWhirlwind' } }, { type: 'promptOption', optionId });
assert.ok(chooseVortex('full') > chooseVortex('empty'));
const dangerShot = field({ ...allyGun, faction: 'engeln' }, victim);
dangerShot.scenario = 'rescue';
dangerShot.scenarioMarkers = [{ ...rescuer.scenarioMarkers[0]!, position: at(9), hp: 1 }];
assert.ok(fire(dangerShot) < 0, 'Не перебрасывать промах по раненому пленнику');
assert.ok(squadOrders(dangerShot, prompt, { type: 'selectAction', actionId: shot.id }) < 0);
dangerShot.scenarioMarkers = [];
assert.equal(fire(dangerShot), 0);

const watched = field(engelnLeader, { ...soldier, id: 'helper', position: at(10) }, { ...enemy, position: at(14) });
watched.scenario = 'rescue';
watched.scenarioMarkers = rescuer.scenarioMarkers;
assert.equal(move(watched, 8), 0);
study.units.push({ ...enemy, position: at(8) });
assert.equal(research(), 0);

const prior = { ...chief, faction: 'priory_of_hope' };
const critical = { ...prior, hp: 1, defensePool: { defense: 0, agility: 0 } };
const crossfire = { ...enemy, id: 'flank', position: at(9, 1) };
assert.ok(activate(field(critical, enemy, crossfire)) > 0);
assert.equal(activate(field(critical, enemy, crossfire, { ...soldier, id: 'ready', position: at(9) })), 0);
assert.ok(move(field(prior, enemy), 9) < move(field(prior, enemy), 4));
assert.equal(activate(field(prior, { ...enemy, activated: true })), 0);
const orc = { ...soldier, faction: 'broomgar_horde' };
const second = { ...orc, id: 'second', position: at(8) };
assert.ok(move(field(orc, second, enemy), 9) >
  move(field(orc, { ...second, activated: true }, enemy), 9));
const vortex = rescuer.whirlwinds[0]!;
const reinforcement = field({ ...soldier, faction: 'engeln' },
  { ...second, position: vortex.position, points: 10 },
  { ...enemy, position: at(11), points: 16, movement: 5, runMovement: 7 });
reinforcement.scenario = 'whirlwindHunter';
reinforcement.whirlwinds = [vortex];
assert.ok(move(reinforcement, 8) > 0);
reinforcement.units[2]!.activated = true;
assert.equal(move(reinforcement, 8), 0);
gatherer.units[0]!.faction = 'galiath';
assert.ok(move(gatherer, 8) > move(gatherer, 2));
race.units[0]!.faction = 'keld';
assert.ok(move(race, 11) > move(race, 5));

const wormTarget = { ...victim, isLeader: true, faction: 'blackthorn',
  attackTiles: [{ ...shot, id: 'lindwurm_blackthorn-action-0' }] };
assert.ok(fire(field(allyGun, wormTarget)) > fire(field(allyGun, victim)));
const lost = { ...fallen, isLeader: true, faction: 'priory_of_hope' };
assert.ok(fire(field(allyGun, victim, lost)) > fire(field(allyGun, victim, fallen)));
assert.ok(activate(field(allyGun, victim, lost)) > 0);

const courier = { ...soldier, id: 'courier', hp: 2, position: at(7) };
const convoy = field({ ...soldier, position: at(6) }, courier, { ...enemy });
convoy.scenario = 'rescue';
convoy.scenarioMarkers = [{ ...rescuer.scenarioMarkers[0]!, carrierUnitId: courier.id }];
assert.ok(move(convoy, 9) > move(convoy, 3));
convoy.units[2]!.activated = true;
assert.equal(move(convoy, 9), 0);

const finisher = field({ ...soldier, position: at(5), movement: 5 }, { ...enemy, position: at(13), activated: true });
finisher.scenario = 'whirlwindHunter';
finisher.whirlwinds = [vortex];
finisher.turn = 6;
assert.ok(move(finisher, 8) > move(finisher, 2));
assert.ok(activate(finisher) > 0);
finisher.units.push({ ...second, position: at(3) });
finisher.units[1]!.activated = false;
finisher.units[1]!.runMovement = 8;
assert.ok(activate(finisher) < 0);
finisher.turn = 3;
assert.equal(activate(finisher), 0);

const exposed = { ...soldier, points: 40, hp: 4, defensePool: { defense: 0, agility: 0 } };
const ambush = field(exposed, enemy, { ...crossfire });
assert.ok(move(ambush, 8) < 0);
ambush.units[2]!.activated = true;
assert.equal(move(ambush, 8), 0);

finisher.turn = 6;
finisher.scenario = 'domination';
finisher.scenarioMarkers = [{ ...rescuer.scenarioMarkers[0]!, kind: 'common', position: at(8), owner: 'player1' }];
assert.equal(move(finisher, 8), 0);
finisher.scenarioMarkers[0]!.owner = 'player2';
assert.ok(move(finisher, 8) > 0);

const runner = field({ ...soldier, position: at(2) });
runner.scenario = 'breakthrough';
runner.deploymentZones = [{ id: 'east', player: 'player2', hexsons: [hexsonOf(at(10), runner.hexsonCenters)] }];
runner.turn = 6;
assert.ok(move(runner, 10) > move(runner, 2));
runner.units.push({ ...front, position: at(10) });
assert.equal(move(runner, 9), 0);

const chasm = { ...soldier, faction: 'chasm', position: at(4) };
const tandem = field(chasm, enemy, { ...guard, position: at(6) });
assert.ok(move(tandem, 7) > move(tandem, 3));
assert.ok(move(field(chasm, { ...enemy, attackTiles: soldier.attackTiles }, guard), 9) > 0);
const captain = { ...chief, faction: 'castilla', hp: 6 };
assert.ok(move(field(captain, enemy, crossfire), 8) <
  move(field(captain, { ...enemy, activated: true }, { ...crossfire, activated: true }), 8));

const blast = field(cannon, victim);
blast.scenario = 'rescue';
blast.activation!.selectedTargetId = victim.id;
blast.activation!.selectedActionId = shot.id;
const rotations = regionAttackOrientations(victim, blast.hexsonCenters);
const cells = regionAttackHexesForOrientation(victim, rotations[0]!, blast.hexsonCenters);
blast.scenarioMarkers = [{ ...rescuer.scenarioMarkers[0]!, position: cells[1]!, hp: 1 }];
const turnGun = (orientation: number) => squadOrders(blast, prompt, { type: 'rotateRegionAttack', orientation });
assert.ok(turnGun(rotations[0]!) < 0);
assert.ok(rotations.some(i => turnGun(i) === 0));
blast.activation!.regionOrientation = rotations[0]!;
assert.equal(squadOrders(blast, prompt, { type: 'confirmRegionAttack' }), turnGun(rotations[0]!));
blast.scenarioMarkers[0]!.hp = 0;
assert.ok(turnGun(rotations[0]!) === 0);

blast.scenarioMarkers[0]!.hp = 3;
const grenade = { ...shot, area: 'region' as const, damage: 1 };
blast.units[0]!.attackTiles = [{ ...grenade, pool: { ...shot.pool, attack: 1 } }];
const lightBlast = turnGun(rotations[0]!);
blast.units[0]!.attackTiles = [{ ...grenade, pool: { ...shot.pool, attack: 5 } }];
assert.ok(turnGun(rotations[0]!) < lightBlast, 'Учитывать число успехов гранаты');

const spellBoard = field(allyGun, victim);
spellBoard.scenario = 'rescue';
const dustValue = () => cardTargetValue(spellBoard, 'player1', 'dust_fist', victim)!;
const clearValue = dustValue();
const splash = regionAttackHexes(victim, allyGun, spellBoard.hexsonCenters);
spellBoard.scenarioMarkers = [{ ...rescuer.scenarioMarkers[0]!, position: splash[1]!, hp: 2 }];
assert.ok(dustValue() < clearValue, 'Учесть пленника в Регионе Пылевого Кулака');
spellBoard.scenarioMarkers[0]!.position = at(2);
assert.equal(dustValue(), clearValue);

const first = roster('guardsman_musketeer');
const ordered = [{ ...first, linkRole: 'member' as const }, first,
  { ...first, points: 15 }, { ...roster('lindwurm_blackthorn'), isLeader: true }];
const original = ordered.slice();
const sortedArmy = stableBattleOrder(ordered);
assert.deepEqual(ordered, original);
assert.deepEqual(sortedArmy, stableBattleOrder(ordered.slice().reverse()));
assert.ok(sortedArmy[0]?.isLeader);
assert.equal(sortedArmy.at(-1)?.linkRole, 'member');

const raceRunner = { ...soldier, canStep: true, movement: 2, position: at(3),
  attackTiles: [{ ...shot, id: 'grab', kind: 'takeItem' as const }] };
const raceBoard = field(raceRunner, { ...chief, id: 'chief', position: at(2) },
  { ...enemy, isLeader: true, activated: true, position: at(16) });
raceBoard.turn = 6;
raceBoard.scenario = 'breakthrough';
raceBoard.deploymentZones = [{ id: 'east', player: 'player2', hexsons: [hexsonOf(at(12), raceBoard.hexsonCenters)] }];
assert.ok(objectiveTrade(raceBoard, raceRunner, at(12)) > 0);
assert.equal(objectiveTrade(raceBoard, raceRunner, raceRunner.position), 0);
assert.ok(openingValue(raceBoard, raceRunner, [at(12)]) > 0);
assert.equal(openingValue(raceBoard, { ...raceRunner, canStep: false }, [at(12)]), 0);
const grabScore = (vpLead: number) => {
  const choices = ['grab', 'other'].map(actionId => ({ command: { type: 'selectAction' as const, actionId }, score: 0 }));
  refinePositionChoices(raceBoard, prompt, { ...strategicPlanFor(raceBoard, 'player1'), vpLead }, choices);
  return choices[0]!.score;
};
assert.ok(grabScore(-2) > grabScore(2));

const artifactRunner = { ...raceRunner, size: 'infantry' as const, position: at(4), movement: 3,
  defensePool: { defense: 1, agility: 2 } };
const receiver = { ...artifactRunner, id: 'relay', position: at(6) };
const pursuer = { ...enemy, canStep: true, position: at(11), movement: 2,
  attackTiles: [{ ...shot, kind: 'meleeAttack' as const, range: 1 }] };
const delivery = field(artifactRunner, receiver, pursuer);
delivery.scenario = 'cursedArtifact';
delivery.deploymentZones = [...raceBoard.deploymentZones, { id: 'west', player: 'player1', hexsons: [at(0)] }];
delivery.scenarioMarkers = [{ id: 'item', kind: 'portable', owner: null, position: at(4), carrierUnitId: artifactRunner.id }];
assert.ok(deliveryGain(delivery, artifactRunner, receiver) > 0);
assert.ok(relayPriority(delivery, artifactRunner, 3) > relayPriority(delivery, artifactRunner, 1));
assert.equal(relayGain(delivery, artifactRunner, pursuer), -Infinity);
assert.equal(relayGain(delivery, artifactRunner, { ...receiver, attackTiles: [] }), -Infinity);
delivery.scenario = 'rescue';
assert.ok(deliveryGain(delivery, artifactRunner, receiver) < 0);
delivery.terrain.set('6,0', { type: 'quicksand' });
assert.ok(sandCost(delivery, artifactRunner, at(6)) > 0);
assert.equal(sandCost(delivery, { ...artifactRunner, size: 'huge' }, at(6)), 0);
assert.equal(sandCost(delivery, artifactRunner, at(4)), 0);
const closing = approachForecast(delivery, artifactRunner);
assert.ok(closing.units[2]!.position.q < 11);
assert.deepEqual(delivery.units[2]!.position, at(11));
assert.deepEqual(approachForecast(field(artifactRunner, { ...pursuer, activated: true }), artifactRunner).units[1]!.position, at(11));

for (const direction of [1, -1]) {
  const knight = { ...engelnLeader, id: 'knight', name: 'Ричард, Первый Рыцарь', position: at(8) };
  const escort = { ...soldier, id: 'escort', position: at(8, 1), attackTiles: pursuer.attackTiles };
  const flankBoard = field(escort, knight, { ...pursuer, position: at(8 + direction * 5) });
  const options = [direction, -direction].map(side => ({
    command: { type: 'move' as const, to: at(8 + side * 2) }, score: 0,
  }));
  refinePositionChoices(flankBoard, prompt, strategicPlanFor(flankBoard, 'player1'), options);
  assert.ok(options[0]!.score > options[1]!.score, 'Охрана перекрывает подход к Ричарду с обеих сторон');
}

const sandBoard = field(artifactRunner, { ...pursuer, activated: true });
sandBoard.terrain.set('6,0', { type: 'quicksand', coverBonus: 0 });
const scoreLanding = (sand: boolean) => {
  const options = [6, 5].map(q => ({ command: { type: 'move' as const, to: at(q) }, score: 0 }));
  refinePositionChoices(sandBoard, prompt, strategicPlanFor(sandBoard, 'player1'), options, { sand });
  return options[0]!.score;
};
assert.ok(scoreLanding(true) > scoreLanding(false), 'На безопасной точке не списываем всю ловкость');
assert.equal(retreatValue(sandBoard, artifactRunner), 0);
const hiddenGuard = { ...soldier, id: 'protector', position: at(6), attackTiles: pursuer.attackTiles };
const retreatBoard = field(artifactRunner, hiddenGuard, { ...pursuer, position: at(9) });
assert.ok(retreatValue(retreatBoard, artifactRunner) > retreatValue(field(artifactRunner,
  { ...pursuer, position: at(9) }), artifactRunner), 'Прикрытие союзником улучшает позицию');
const quiet = field(artifactRunner, { ...pursuer, activated: true });
assert.equal(openingValue(quiet, artifactRunner, [at(12)], { replies: false }),
  openingValue(quiet, artifactRunner, [at(12)]));

assert.equal(richardExit(-4, 3, 5), 0, 'Путь отхода не отменяет выгодный захват');
assert.equal(richardExit(2, -3, 4), 0, 'Не отступать с точки ради премии за путь');
assert.equal(richardExit(-4, 0, 6), 0);
const closingRisk = closingExposure(quiet, artifactRunner);
assert.ok(closingRisk);
assert.equal(closingRisk(artifactRunner.position), 0);
assert.ok(closingRisk(at(10)) < 0, 'Ходивший враг снова опасен на следующем ходу');
assert.equal(closingExposure({ ...quiet, turn: 6 }, artifactRunner), null);
assert.equal(closingExposure(retreatBoard, artifactRunner), null);
assert.equal(enemyReplies(quiet, artifactRunner, [at(8)])(at(8)), 0);
const contest = enemyReplies(field(artifactRunner, pursuer), artifactRunner, [at(9)]);
assert.ok(contest(at(9)) > 0, 'Оспорить цель, к которой идёт противник');
const firingLine = field(artifactRunner, { ...enemy, position: at(8), attackTiles: [shot] },
  { ...enemy, id: 'otherGun', position: at(7, 1), attackTiles: [shot] });
assert.ok(enemyReplies(firingLine, artifactRunner, [])(at(6)) < 0, 'Не останавливаться под двойным огнём');

const undefended = { ...artifactRunner, isLeader: true, faction: 'chasm', hp: 1 };
const exposedBoard = field(undefended, ...firingLine.units.slice(1));
assert.ok(formationValue(exposedBoard, undefended, at(6), 0) < 0);
assert.ok(formationValue(exposedBoard, undefended, at(6), 2) >
  formationValue(exposedBoard, undefended, at(6), 0), 'При захвате разрешён больший риск');
const important = { ...undefended, isLeader: false, faction: 'krigmark', scenarioRole: 'secondTarget' as const };
assert.ok(formationValue(field(important, ...firingLine.units.slice(1)), important, at(6), 0) < 0);
assert.ok(contest(at(9)) < enemyReplies(field(artifactRunner, pursuer), artifactRunner, [at(9)], false)(at(9)));
const trace = turningPoints();
const held = { ...exposedBoard, phase: 'activation' as const,
  scenarioMarkers: [{ id: 'node', position: at(4), kind: 'common' as const,
    owner: undefended.player, carrierUnitId: null }] };
trace(held);
const lostControl = { ...held, units: held.units.map(u => u.id === undefended.id ? { ...u, dead: true, hp: 0 } : u),
  scenarioMarkers: [], activation: null };
const losses = trace(lostControl).filter(e => e.player === undefended.player);
assert.equal(losses.length, 1);
assert.ok(losses[0]!.reasons.includes('leader') && losses[0]!.reasons.includes('marker/node'));
assert.equal(losses[0]!.actor, undefended.id);
assert.equal(trace(lostControl).filter(e => e.player === undefended.player).length, 1);

const stale = turningPoints();
stale({ ...held, score: { scenario: 'source', player1: 7, player2: 0, winner: 'player1' } });
assert.equal(stale({ ...held, activation: null, score: { scenario: 'source',
  player1: 0, player2: 7, winner: 'player2' } }).length, 0, 'До конца боя нужен живой прогноз ПО');

const flameBoard = field(artifactRunner, pursuer);
flameBoard.terrain.set('6,0', { type: 'flame', coverBonus: 0 });
assert.equal(fireExposure(flameBoard, artifactRunner, at(5), 0), 0);
assert.ok(fireExposure(flameBoard, artifactRunner, at(6), 0) < fireExposure(flameBoard, artifactRunner, at(6), 4));
assert.ok(fireExposure(flameBoard, { ...artifactRunner, hp: 1, canStep: false }, at(6), 0) <
  fireExposure(flameBoard, artifactRunner, at(6), 0));
const batteryGun = { ...allyGun, faction: 'castilla', attackTiles: [shot] };
const closeFoe = { ...pursuer, position: at(8) };
assert.ok(batteryValue(field(batteryGun, closeFoe, soldier), batteryGun, at(6), []) >
  batteryValue(field(batteryGun, closeFoe), batteryGun, at(6), []));
assert.ok(batteryValue(field({ ...soldier, faction: 'priory_of_hope' }, batteryGun, closeFoe),
  { ...soldier, faction: 'priory_of_hope' }, at(7), []) > 0);
assert.equal(exchangeForecast(field(artifactRunner, { ...pursuer, activated: true }), artifactRunner, at(9)), 0);
assert.ok(exchangeForecast(exposedBoard, undefended, at(6)) < 0);
assert.equal(formationValue(exposedBoard, undefended, at(6), 0,
  { leaderGuard: false, tradeRisk: false, support: false }), 0);

const vulnerable = { ...undefended, faction: 'castilla', position: at(1) };
const ambushLine = field(vulnerable, { ...pursuer, position: at(7), attackTiles: [{ ...shot, kind: 'meleeAttack', range: 1 }],
  movement: 1, runMovement: 1 });
assert.ok(preservationValue(ambushLine, vulnerable, at(6), 0, 0) < 0);
const escort = { ...vulnerable, isLeader: false, points: 50 };
const ahead = { ...ambushLine, turn: 5, units: [escort, ...ambushLine.units.slice(1)] };
assert.equal(preservationValue(ahead, escort, at(6), 0, 0), 0);
assert.ok(preservationValue(ahead, escort, at(6), 2, 0) < 0);
assert.equal(preservationValue({ ...ahead, turn: 6 }, escort, at(6), 2, 1), 0);

assert.equal(preservationValue({ ...ahead, turn: 3 }, escort, at(6), 2, 0), 0);
assert.equal(preservationValue(ahead, escort, at(6), 2, 1), 0);

const rotated = { ...base, deploymentZones: base.deploymentZones.map((z, i) =>
  ({ ...z, player: i ? 'player2' as const : 'player1' as const, hexsons: [at(0, i ? 6 : -6)] })) };
assert(frontAxis(rotated, 'player1')(at(0, 1), at(0, -1)) < 0);
assert(frontAxis(rotated, 'player2')(at(0, 1), at(0, -1)) > 0);
const explorer = { ...ally!, attackTiles: [{ ...ally!.attackTiles[0]!, kind: 'investigate' as const,
  pool: { attack: 1, mastery: 0, agility: 0 } }] };
const researchScore = (etherCrystals: number) => researchPosition({ ...base, scenario: 'godsHearUs',
  whirlwinds: [{ id: 'w', position: hexsonOf(at(0), base.hexsonCenters), etherCrystals, allegiance: null, domain: null }] },
  explorer, hexsonNeighbors(hexsonOf(at(0), base.hexsonCenters))[0]!);
assert(researchScore(1) > researchScore(3) && researchScore(3) > researchScore(0));

const courier18 = { ...soldier, faction: 'chasm', isLeader: false, carriedCrystals: 1,
  attackTiles: [{ ...shot, id: 'pickup', kind: 'takeItem' as const }] };
const wells18 = field(courier18);
wells18.scenario = 'etherWells';
wells18.crystals = { player1: 1, player2: 0 };
wells18.scenarioMarkers = [{ ...rescuer.scenarioMarkers[0]!, kind: 'common', isWell: true, position: at(9) }];
assert.equal(abyssDelivery(wells18, courier18, at(8)), 6);
assert.equal(abyssDelivery(wells18, { ...courier18, carriedCrystals: 0 }, at(8)), 0);
assert.ok(abyssDelivery(wells18, courier18, at(4)) < 0);
assert.equal(abyssDelivery({ ...rescuer, scenario: 'rescue' }, courier18, at(8)), 6);
assert.equal(abyssDelivery({ ...rescuer, scenario: 'rescue' }, { ...courier18, isLeader: true }, at(8)), 0);

const exposedChief = { ...undefended, faction: 'galiath' };
const earlyBoard = { ...exposedBoard, turn: 2 };
assert.ok(galiathExposure(earlyBoard, exposedChief) > 0);
assert.equal(galiathExposure({ ...earlyBoard, turn: 4 }, exposedChief), 0);
assert.equal(galiathExposure(earlyBoard, undefended), 0);
const western = field(chief);
western.scenario = 'rescue';
western.deploymentZones = [{ id: 'west', player: 'player1', hexsons: [at(7)] },
  { id: 'east', player: 'player2', hexsons: [at(13)] }];
western.terrain.set('7,0', { type: 'ruins', coverBonus: 1 });
const fixed = { ...chief, canStep: false };
assert.ok(horizontalOpening(western, fixed, []) > 0);
assert.equal(horizontalOpening({ ...western, scenario: 'meetingEngagement' }, fixed, []), 0);
const legionary = { ...undefended, faction: 'krigmark', attackTiles: [{ ...shot, id: 'probe', kind: 'investigate' as const }] };
const nodeBoard = field(legionary);
nodeBoard.scenario = 'source';
nodeBoard.scenarioMarkers = [{ ...rescuer.scenarioMarkers[0]!, kind: 'common', position: legionary.position }];
const probe = { command: { type: 'selectAction' as const, actionId: 'probe' }, score: 0 };
refinePositionChoices(nodeBoard, prompt, strategicPlanFor(nodeBoard, 'player1'),
  [probe, { command: { type: 'finishActivation' }, score: 0 }]);
assert.equal(probe.score, 0, 'Исследование не захватывает узел');

{
  const take = { ...soldier.attackTiles[0]!, kind: 'takeItem' as const };
  const donor = { ...soldier, id: 'donor', carriedCrystals: 1, attackTiles: [take], position: at(9) };
  const receiver = { ...soldier, id: 'receiver', attackTiles: [take], position: at(1) };
  const board = state([receiver, donor]);
  board.scenario = 'etherWells';
  board.scenarioMarkers = [{ id: 'testWell', position: at(0), isWell: true } as GameState['scenarioMarkers'][number]];
  assert.ok(crystalRelay(board, receiver, donor) > 0);
  assert.equal(crystalRelay(board, { ...receiver, position: at(10) }, donor), 0);
  assert.equal(crystalRelay(board, { ...receiver, size: 'infantry', carriedCrystals: 1 }, donor), 0);
}

{
  const center = hexsonOf(at(10), base.hexsonCenters);
  const tank = { ...soldier, size: 'big' as const, orientation: 0, position: center,
    defenseArcs: { front: 2, right: 4, rear: 1, left: 3 }, timeMarkers: 2, attackTiles: [] };
  const attacker = { ...enemy, position: at(2, -3), attackTiles: [{ ...shot, range: 4, damage: 5 }] };
  const game = field(tank, attacker);
  game.phase = 'activation';
  game.setupStage = 'complete';
  game.whirlwinds = [];
  for (const pos of hexsonNeighbors(center)) {
    const threat = { ...attacker, position: pos };
    game.units = [tank, threat];
    const face = machineFacing(game, tank);
    const turned = { ...tank, orientation: face.orientation };
    assert.equal(defenseArcFor(turned, threat, game.hexsonCenters), 'right');
    assert.equal(machineFacing(game, turned).gain, 0);
  }
  const armored = { ...tank, hp: 6, maxHp: 6, defenseArcs: { front: 5, right: 2, rear: 0, left: 2 } };
  const exposed = hexsonNeighbors(center)[3]!;
  const approach = hexsonNeighbors(exposed)[3]!;
  const gun = { ...attacker, id: 'gun-front', canStep: false, position: hexsonNeighbors(center)[0]!,
    attackTiles: [{ ...shot, range: 4, damage: 1, pool: { attack: 1, mastery: 0, agility: 0 } }] };
  const flanker = { ...attacker, id: 'flanker', size: 'big' as const, position: approach, movement: 1,
    attackTiles: [{ ...shot, range: 1, damage: 2, timeCost: 1, pool: { attack: 4, mastery: 0, agility: 0 } }] };
  const approachArc = (canStep: boolean) => {
    const board = { ...game, units: [armored, gun, { ...flanker, canStep }] };
    const facing = machineFacing(board, armored);
    return defenseArcFor({ ...armored, orientation: facing.orientation }, { ...flanker, position: exposed }, board.hexsonCenters);
  };
  assert.equal(approachArc(false), 'rear', 'Недоступный выстрел не важнее действующего стрелка');
  assert.equal(approachArc(true), 'front', 'Машина прикрывает тыл от выстрела после шага');
  game.units = [tank, { ...attacker, position: hexsonNeighbors(center)[4]! }];
  const action = { ...prompt, kind: 'actionSelect' as const, payload: {} };
  const commands = commandsForPrompt(game, action);
  const rotate = commands.find(c=>c.type === 'rotateUnit');
  assert.ok(rotate);
  const choose = createHeuristicPolicy(42);
  assert.deepEqual(choose({ state: game, observation: {} as never, prompt: action,
    commands: [rotate, {type:'finishActivation'}] })?.command, rotate);
  game.units = [{ ...tank, orientation: rotate.orientation! }, game.units[1]!];
  assert.ok(!commandsForPrompt(game, action).some(c=>c.type==='rotateUnit'));
}

{
  const tile = { ...investigator.attackTiles[0]!, timeCost: 1, pool: { attack: 3, mastery: 0, agility: 0 } };
  const scout = { ...investigator, attackTiles: [tile], size: 'infantry' as const,
    timeMarkers: 2, position: at(4), movement: 2, canStep: true };
  const board = field(scout);
  board.turn = 1;
  board.whirlwinds = [{ ...study.whirlwinds[0]!, position: at(0), etherCrystals: 3 }];
  const direct = { ...scout, position: at(2) };
  assert.ok(openingResearch(board, direct, 1, false)>0);
  assert.equal(openingResearch(board, scout, 1, true), 0);
  assert.ok(researchDeployment(board, scout) > 0);
  assert.ok(researchDeployment(board, direct) > researchDeployment(board, scout));
  assert.equal(researchDeployment(board, {...scout, position:at(5)}),0);
  assert.equal(researchDeployment(board, {...scout, position:at(0)}),0);
  const weaker = { ...scout, attackTiles: [{ ...tile, pool: { ...tile.pool, attack: 2 } }] };
  assert.ok(researchDeployment(board, scout) > researchDeployment(board, weaker));
  board.terrain.set('3,0',{type:'flame',coverBonus:0});
  assert.equal(researchDeployment(board, scout),0);
  board.terrain.clear();
  board.whirlwinds[0]!.etherCrystals = 0;
  assert.equal(researchDeployment(board, scout),0);
}

{
  const close = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-9);
  close(expectedCrystals(0, 3, 5), 0);
  close(expectedCrystals(1, 0, 3), 2 / 3);
  close(expectedCrystals(1, 1, 3), 8 / 9);
  close(expectedCrystals(1, 0, 3, true), 8 / 9);
  close(expectedCrystals(2, 2, 1), 8 / 9);
  close(expectedCrystals(3, 1, 0), 0);
  const rescue = { ...rescuer, scenario: 'rescue' as const };
  assert.ok(abyssDelivery(rescue, { ...courier18, faction: 'castilla' }, at(8)) >= 6);
  const exodus = { ...rescue, scenario: 'exodus' as const,
    deploymentZones: western.deploymentZones };
  assert.ok(abyssDelivery(exodus, { ...courier18, faction: 'castilla' }, at(8)) >= 6);
  assert.ok(deliveryGain(exodus, { ...courier18, position: at(9) }, { ...courier18, position: at(7) }) > 0);
  assert.equal(leaderSwing(rescue), 0);
  assert.equal(leaderSwing({ ...base, scenario: 'bloodAndFlame' }), 3);
  assert.equal(leaderSwing({ ...base, scenario: 'meetingEngagement' }), 4);
  const marsh = field(allyGun);
  marsh.terrain.set('7,0', { type: 'swamp', coverBonus: 0 });
  assert.equal(swampRisk(marsh, allyGun, [at(8)]), 0);
  const pending = store.getState().pendingRampageCancel;
  const raging = { ...allyGun, statuses: ['rampage'] } as typeof allyGun;
  assert.ok(swampRisk(marsh, raging, [at(7)]) > 0);
  assert.equal(store.getState().pendingRampageCancel, pending);
  assert.equal(swampRisk(marsh, { ...allyGun, technique: true }, [at(7)]), 0);
  assert.ok(swampRisk(marsh, allyGun, [at(7), at(8)]) > 0);
  assert.equal(swampRisk(marsh, { ...allyGun, abilities: [{ name: 'БОЛОТНЫЙ ШАГАТЕЛЬ' }] } as typeof allyGun, [at(7)]), 0);
}

{
  const actor = { ...allyGun, player: 'player1' as const };
  const board = field(actor);
  board.scenario = 'meetingEngagement';
  board.godHand = { player1: [], player2: [] };
  board.crystals = { player1: 0, player2: 0 };
  board.stats = { ...board.stats, player1: { ...board.stats.player1, crystals: 0 } };
  const low = crystalDemand(board, actor, 1);
  board.stats.player1.crystals = 2;
  assert.equal(crystalDemand(board, actor, 1), low, 'Потраченные кристаллы не приносят ПО');
  board.crystals.player1 = 2;
  assert.ok(crystalDemand(board, actor, 1) > low, 'Кристалл приносит ПО');
  board.crystals.player1 = 0;
  board.stats.player1.crystals = 0;
  board.godHand.player1 = [{ faithCost: { torgvar: 1 } } as GameState['godHand']['player1'][number]];
  board.faithByDomain = { ...board.faithByDomain, player1: { ...board.faithByDomain.player1, torgvar: 0 } };
  assert.ok(crystalDemand(board, actor, 1) > low, 'Кристалл покрывает недостающую Веру');
  board.crystals.player1 = 1;
  assert.equal(crystalDemand(board, actor, 1), low);
  const commander = { ...actor, isLeader: true };
  assert.equal(commandValue(board, { ...actor, isLeader: false }), 0);
  assert.ok(commandValue(board, commander) > commandValue({ ...board, turn: 6 }, commander));
  assert.ok(burnRisk(actor, 3) > burnRisk(actor, 1));
  assert.equal(burnRisk(actor, 0), 0);
  assert.equal(burnRisk({ ...actor, damageImmunities: ['fire'] }, 3), 0);
  assert.equal(burnRisk({ ...actor, stateMarkers: ['burning'] }, 3), 0);
  const expensive = { ...undefended, faction: 'keld', points: 95 };
  const cheap = { ...expensive, points: 10 };
  assert.ok(exchangeForecast(exposedBoard, expensive, at(6)) <= exchangeForecast(exposedBoard, cheap, at(6)));
}

{
  const sword = { ...shot, kind: 'meleeAttack' as const, range: 1 };
  const guard = { ...soldier, id: 'escort', attackTiles: [sword] };
  const enemyHolder = { ...enemy, id: 'captive' };
  const courier = { ...courier18, id: 'runner', canStep: true, activated: false };
  const allyHolder = { ...soldier, id: 'rescuer' };
  const intercept = { ...guard, id: 'interceptor', position: at(11) };
  const scene = field(guard, courier, allyHolder, enemyHolder, intercept);
  scene.scenario = 'rescue';
  scene.scenarioMarkers = [allyHolder, enemyHolder, undefined].map((u,i) => ({
    ...rescuer.scenarioMarkers[0]!, id: 'p'+i, kind: 'prisoner', position: u?.position ?? at(9), carrierUnitId: u?.id
  }));
  const roles = prisonerDuties(scene, 'player1');
  assert.equal(roles.get(courier.id)?.kind, 'capture');
  assert.equal(roles.get(guard.id)?.kind, 'escort');
  assert.equal(roles.get(intercept.id)?.kind, 'intercept');
  assert.equal(prisonerDuties({ ...scene, scenario: 'domination' }, 'player1').size, 0);
  assert.equal(flankDanger(scene, guard), 0);
  const wound = { ...guard, hp: 1, equipment: [] };
  assert.ok(fireCost(scene, wound, at(7)) > fireCost(scene, { ...wound,
    equipment: [{ slug: 'frost_potion' }] } as typeof guard, at(7)));
  const card = { slug: 'luck', faithCost: { torgvar: 1 } } as GameState['godHand']['player1'][number];
  const shield = { ...card, slug: 'shield_of_faith' };
  scene.godHand = { player1: [card, shield], player2: [] };
  scene.faithByDomain = { ...scene.faithByDomain, player1: { ...scene.faithByDomain.player1, torgvar: 0 } };
  scene.crystals = { player1: 1, player2: 0 };
  const value = () => conversionPriority(scene, 'player1', card, 1, 6);
  const scarce = value();
  assert.equal(scarce, 0, 'Обычная карта не расходует последний Эфир до конца партии');
  assert.ok(conversionPriority({ ...scene, activation: { ...scene.activation!, owner: 'player2' } },
    'player1', shield, 1, 7) > 0, 'Срочная защита доступна и без резерва');
  const safe = { ...scene, units: scene.units.map(u => u.player === 'player2' ? { ...u, activated: true } : u) };
  assert.ok(![...prisonerDuties(safe, 'player1').values()].some(d => d.kind === 'escort'));
  const leader = { ...chief, faction: 'engeln', id: 'commander' };
  const helper = { ...guard, faction: 'engeln', hp: 6, position: at(7, 1) };
  const rival = { ...enemy, attackTiles: [sword], position: at(9), movement: 3, timeMarkers: 3 };
  const defense = field(helper, leader, rival);
  const cover = flankScreen(defense, helper);
  assert.ok(cover && cover(at(8)) > cover(at(6)));
  assert.equal(flankScreen(field(helper, leader, { ...rival, activated: true }), helper), null);
  assert.ok(flankDanger(defense, leader) > flankDanger(defense, { ...leader, position: at(1) }));
  assert.equal(fireExposure(flameBoard, { ...artifactRunner, damageImmunities: ['fire'] }, at(6), 0), 0);
  assert.equal(fireExposure(flameBoard, artifactRunner, at(6), 0), fireExposure(flameBoard, artifactRunner, at(6), -1));
  assert.ok(fireExposure(flameBoard, artifactRunner, at(6), 1) < fireExposure(flameBoard, artifactRunner, at(6), 5));
  for (const faction of ['keld', 'castilla']) {
    const exposed = { ...undefended, faction };
    assert.ok(exposedCommand(exposedBoard, exposed) > 0);
    assert.equal(exposedCommand(field(exposed), exposed), 0);
    assert.equal(exposedCommand(exposedBoard, { ...exposed, isLeader: false }), 0);
  }
  const veteran = { ...undefended, faction: 'castilla', points: 90 };
  assert.ok(exchangeForecast(exposedBoard, veteran, at(6)) <= exchangeForecast(exposedBoard,
    { ...veteran, points: 35 }, at(6)));
  scene.crystals.player1 = 2;
  assert.ok(value() > scarce, 'Вера на две карты не расходуется дважды');
  scene.crystals.player1 = 3;
  const early = value();
  scene.turn = 6;
  assert.ok(value() < early, 'Утрата ПО ограничивает обмен');
}

{
  // Две доступные плитки с одной дальностью не должны наследовать
  // оценку лучшего оружия этой же миниатюры.
  const weak = { ...shot, id: 'weak-shot', damage: 1, pool: { attack: 1, mastery: 0, agility: 0 } };
  const strong = { ...weak, id: 'strong-shot', damage: 2, pool: { ...weak.pool, attack: 4 } };
  const gun = { ...allyGun, faction: 'castilla', points: 40, attackTiles: [weak, strong] };
  const game = field(gun, { ...enemy, hp: 8, maxHp: 8, defensePool: { defense: 1, agility: 0 } });
  const action: AgentPrompt = { ...prompt, kind: 'actionSelect', payload: {} };
  const decide = (id: string) => createHeuristicPolicy(42)({
    state: game, observation: {} as never, prompt: action,
    commands: [{ type: 'selectAction', actionId: id }],
  })!.score;
  assert.ok(decide(strong.id) > decide(weak.id) + 1);
  assert.ok(activate(field({ ...chief, faction: 'keld' }, enemy)) > 0);
}
