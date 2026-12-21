import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardActionToTile } from '../src/lib/rosterRules';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import { AgentRunner } from '../src/agent/runner';
import { useGameStore as store, MAX_TURNS, ambushEntryHexes, nextAmbusher } from '../src/store/gameStore';
import { ambushReaction } from '../src/agent/reactionChoice';
import { forestAssist, forestCover, forestObjective, forestStrikes, forestTarget, regroup } from '../src/agent/forest';
import { ambushTerrainRisk } from '../src/agent/tactics';
import { ambushExposure, ambushReactionReserve, ambushFollowUp, ambushPlan, forestPositionBonus } from '../src/agent/ambush';
import { promptFor } from '../src/agent/prompts';
import { actionAllowedForWindow } from '../src/network/actions';
import { hexDistance, hexKey } from '../src/lib/hex';
import type { RosterUnitInput, Unit, PlayerId } from '../src/types/game';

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

const controller = {kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 42} as const;
const runner = () => new AgentRunner({ controllers: { player1: controller, player2: controller }, reactions: true });
const terrain = new Map([['7,0', {type: 'ruins' as const, coverBonus: 0}]]);
const place = (u: Unit, q: number, r: number) => ({...u, position: {q, r}, deployed: true,
  activated: false, reserve: false, ambushReady: false});
function setup(name: string, player: PlayerId = 'player1') {
  store.getState().startGameWithRosters([roster(name), roster('guardsman_musketeer','ally')],
    [roster('guardsman_musketeer')], {scenario: 'meetingEngagement', hazard: 'none'});
  const [unit, ally, foe] = store.getState().units as [Unit, Unit, Unit];
  const hidden = {...unit, isLeader: false, activated: false, deployed: false, reserve: false, ambushReady: true};
  store.setState({ setupStage: 'complete', phase: 'endOfTurn', turn: 1, terrain, currentPlayer: player,
    units: [hidden, place(ally,15,-12), place(foe,5,0)], whirlwinds: [], activation: null,
    godHand: {player1: [], player2: []}, selectionStack: [], matchFinished: false });
  return hidden;
}

const slugs = ['gatarkhin_blades', 'gatarkhin_glaive', 'keld_assassin_2',
  'blackthorn_assassin_2', 'beater_krea', 'huntress_krea', 'trapper_krea'];
for (const slug of slugs) {
  setup(slug, 'player2');
  const bot = runner();
  const prompt = promptFor(store.getState())!;
  assert.equal(prompt.player, 'player1');
  assert.equal(prompt.kind, 'ambushEntry');
  assert.ok(actionAllowedForWindow('deferAmbush', prompt, 'player1', []));
  assert.ok(!actionAllowedForWindow('deferAmbush', prompt, 'player2', []));
  store.getState().advancePhase();
  assert.equal(store.getState().turn, 1);
  bot.step();
  const selection = promptFor(store.getState())!;
  assert.equal(selection.kind, 'selection', slug);
  assert.ok(actionAllowedForWindow('placeAmbushUnit', selection, 'player1', []));
  bot.step();
  const placed = store.getState().units[0]!;
  assert.ok(placed.deployed && !placed.ambushReady && placed.activated && placed.timeMarkers === 0, slug);
  assert.equal(placed.ambushEnteredTurn, 1);
}

const hidden = setup('gatarkhin_blades');
const [, ally, foe] = store.getState().units as [Unit, Unit, Unit];
store.setState({units: [hidden, ally, place(foe, 17, -8)]});
const bot = runner();
bot.step();
assert.equal(store.getState().units[0]!.ambushDeferredTurn, 1, 'Нет доступной цели — ждём');
assert.equal(promptFor(store.getState())?.kind, 'endOfTurn');
store.setState({turn: 2});
assert.equal(nextAmbusher(store.getState())?.id, hidden.id);
store.setState({scenario: 'breakthrough', turn: 4});
assert.ok(ambushPlan(store.getState(), hidden).enter);
store.setState({turn: 5});
assert.equal(promptFor(store.getState())?.kind, 'endOfTurn');
bot.step();
assert.equal(store.getState().turn, 6);
setup('gatarkhin_glaive');
store.setState({terrain: new Map()});
assert.equal(promptFor(store.getState())?.kind, 'endOfTurn');
runner().step();
assert.equal(store.getState().turn, 2);

const forest = setup('keld_assassin_2');
const guard = {...place(ally,6,-2), name: 'Великий Аэнт-Страж', size: 'big' as const};
store.setState({terrain: new Map(), units: [forest, guard, foe]});
assert.ok(ambushEntryHexes(store.getState(), forest).length);
assert.equal(ambushEntryHexes(store.getState(), hidden).length, 0);
assert.ok(forestPositionBonus(store.getState(), guard) > 0);
assert.equal(forestPositionBonus(store.getState(), place(guard,15,-12)), 0);

const twin = {...forest, id: 'twin'};
store.setState({terrain, units: [forest, twin, ally, foe]});
const partners = runner();
for (let i=0;i<4;i++) partners.step();
const [left, right] = store.getState().units as [Unit,Unit];
assert.ok(left.deployed && right.deployed);
assert.notEqual(hexKey(left.position), hexKey(right.position));
store.setState({units: [hidden, ally, {...twin, player:'player2'}, foe], turn: MAX_TURNS});
store.getState().deferAmbush(hidden.id);
assert.equal(promptFor(store.getState())?.player, 'player2');
store.getState().deferAmbush(twin.id);
assert.equal(promptFor(store.getState())?.kind, 'endOfTurn');

const vulnerable = {...setup('gatarkhin_blades'), hp: 1};
const gun = {...foe, attackTiles: foe.attackTiles.map(t => t.kind === 'rangedAttack'
  ? {...t, range: 6, damage: 5, pool: {attack: 8, mastery: 4, agility: 2}} : t)};
const trap = {...store.getState(), units: [vulnerable, ally, gun, {...gun,id:'gun2',position:{q:9,r:-1}}]};
assert.ok(!ambushPlan({...trap, initiativeBonus: {player1:0, player2:4}}, vulnerable).enter);
assert.ok(ambushPlan({...trap, initiativeBonus: {player1:4, player2:0}}, vulnerable).enter);

const striker = {...place(hidden, 2, 0), ambushEnteredTurn: 1, timeMarkers: 0};
const attack = {...store.getState(), turn: 2, units: [striker, ally, foe]};
const next = ambushFollowUp(attack, striker);
assert.equal(next?.target, foe.id);
assert.ok(next?.to, 'Нужен Шаг перед ударом');
assert.equal(ambushFollowUp({...attack, units: [striker, ally]}, striker), undefined);

for (const name of ['beater_krea','huntress_krea']) {
  for (const mode of ['open', 'contact', 'long', 'blocked', 'pin']) {
    const target = place(setup(name), 10, -1);
    const shot = { ...foe.attackTiles.find(t => t.kind === 'rangedAttack')!,
      kind: mode === 'contact' ? 'meleeAttack' as const : 'rangedAttack' as const,
      range: mode === 'long' ? 5 : 1, timeCost: 2, damage: 1, pool: {attack: 2, agility: 0, mastery: 0} };
    const source = {...place(foe, mode === 'contact' ? 11 : 13, -1), attackTiles:[shot], timeMarkers: 5};
    const helper = {...place(foe, 6, -1), id: 'helper', attackTiles: mode === 'pin'
      ? foe.attackTiles.filter(t => t.kind === 'rangedAttack') : []};
    const flame = new Map(store.getState().grid.filter(h => hexDistance(h, target.position) === 1)
      .map(h => [hexKey(h), {type:'flame' as const, coverBonus: 0}]));
    store.setState({units: [target, source, helper], currentPlayer:'player2', phase:'activation',
      terrain: mode === 'blocked' ? flame : new Map(), activeUnitId: source.id,
      defenseChoice: 'defend', activation: {
        unitId: source.id, owner: 'player2', controller: 'player2',
        usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
        selectedActionId: shot.id, reachable: [], targetIds: [target.id], selectedTargetId: target.id,
        targetConfirmed: false, hazardsTriggered: [], counterOptions: [], pendingCounters: [],
      } });
    const planned = ambushReaction(store.getState(), target);
    const bot = runner();
    let command = bot.step()?.command;
    if (command?.type === 'setDefenseChoice') command = bot.step()?.command;
    const after = store.getState();
    const moved = after.units[0]!;
    if (mode === 'long' || mode === 'blocked') {
      assert.equal(planned, undefined);
      assert.ok(!moved.activated && command?.type !== 'declareReaction', mode);
    } else {
      assert.ok(planned && command?.type === 'declareReaction', mode);
      assert.equal(hexKey(moved.position), planned.id);
      assert.ok(moved.activated && hexDistance(moved.position, target.position) <= 3);
      assert.equal(after.activation?.selectedTargetId, null);
      if (mode === 'pin') assert.equal(hexDistance(helper.position, moved.position), 1);
    }
  }
}

// Два несмертельных удара подряд опасны даже при нулевом шансе одиночного добивания.
const single = ambushExposure([[0, 0, 1]], 4, 0.5, false);
const cascade = ambushExposure([[0, 0, 1], [0, 0, 1]], 4, 0.5, false);
assert.equal(single.loss, 0);
assert.ok(cascade.loss > single.loss);
assert.ok(ambushExposure([[0, 0, 1], [0, 0, 1]], 4, 0.5, true).loss > cascade.loss);
assert.equal(ambushExposure([[0, 1]], 1, 1, false).loss, 0);

const dual = setup('keld_assassin_2');
const second = {...place(foe, 15, -9), id: 'remote'};
const positions = {...store.getState(), units: [dual, ally, foe, second]};
const alone = ambushPlan(positions, dual);
assert.ok(!alone.enter);
assert.ok(ambushPlan({...positions, turn: MAX_TURNS - 1}, dual).enter);
const guardNear = {...place(ally, 5, -2), isLeader: true};
const supported = ambushPlan({...positions, units: [dual, guardNear, foe, second]}, dual);
assert.ok(supported.best > alone.best);
const objective = {...positions, scenarioMarkers: [{id: 'relic', position: foe.position,
  kind: 'portable' as const, owner: foe.player, carrierUnitId: foe.id}]};
assert.ok(ambushPlan(objective, dual).best > alone.best);

const path = [{q:2,r:0}, {q:3,r:0}, {q:4,r:0}, {q:5,r:0}];
for (const type of ['swamp', 'flame'] as const) {
  const hazards = new Map(path.slice(1,3).map(h => [hexKey(h), {type, coverBonus: 0}]));
  const field = {...attack, terrain: hazards};
  assert.ok(ambushTerrainRisk(field, striker, path, 'step') >= striker.hp);
  assert.equal(ambushTerrainRisk(field, striker, path, 'leap'), 0);
  assert.equal(ambushTerrainRisk(field, striker, path, 'step'),
    ambushTerrainRisk(field, striker, path.slice(0,2), 'step'));
}

const skirmish = {...place(setup('beater_krea'), 4, 0), ambushEnteredTurn: 1,
  attackTiles: store.getState().units[0]!.attackTiles.filter(t => t.reaction)};
const reserveState = {...store.getState(), turn: 2, phase: 'activation' as const,
  units: [skirmish, ally, place(gun, 6, 0)]};
assert.ok(ambushReactionReserve(reserveState, skirmish) > 0);
assert.equal(ambushReactionReserve({...reserveState, units: [skirmish, place(gun,6,0)]}, skirmish), 0);

store.getState().startGameWithRosters(
  [{...roster('aent'), isLeader: true}, roster('huntress_krea')],
  [roster('guardsman_musketeer')], {scenario: 'meetingEngagement', hazard: 'none'});
const base = store.getState();
const [treeCard, archerCard, enemyCard] = base.units as [Unit, Unit, Unit];
const tree = place(treeCard, 0, 0);
const archer = place(archerCard, 2, 0);
const enemy = {...place(enemyCard, 1, 1), hp: 8};
const field = {...base, turn: 2, phase: 'activation' as const, units:[tree, archer, enemy],
  terrain: new Map(), scenarioMarkers: [], whirlwinds: [], activation: null};
assert.ok(forestCover(field, archer) > forestCover(field, place(archer, 8, 0)));
assert.ok(forestCover(field, tree) > forestCover(field, place(tree, 12, -6)));
assert.ok(forestCover({...field, terrain: new Map([['0,0',{type:'flame' as const, coverBonus:0}]])}, tree) < 0);
const raid = {...field, scenario: 'breakthrough' as const, deploymentZones: [
  {id:'east' as const, label:'Восток', player:enemy.player, hexsons:[{q:0,r:0}]}]};
assert.ok(forestObjective(raid, tree) > forestObjective(raid, place(tree, 12, -6)));
assert.equal(forestObjective({...raid, turn:5}, tree), 0);
const marker = {id:'node', kind:'common' as const, owner:null, carrierUnitId:null, position:{q:3,r:0}};
const control = {...field, scenario:'domination' as const, scenarioMarkers:[marker]};
assert.ok(forestObjective(control, archer) > forestObjective({...control, turn:1}, archer));
assert.ok(forestTarget({...field, scenario:'wildHunt'}, {...enemy, scenarioRole:'huntTarget'}) > 0);
const blade = {...place(dual, 2, 1), activated:false};
const joint = {...field, units:[tree,blade,enemy]};
const hit = forestStrikes(joint, blade).find(h => h.target.id === enemy.id);
assert.ok(hit?.law);
assert.ok(forestAssist(joint, blade, hit, hit.law) > 0);
assert.equal(forestAssist({...joint,units:[{...tree,activated:true},blade,enemy]}, blade, hit, hit.law), 0);
assert.equal(ambushFollowUp(joint, blade)?.target, enemy.id);
const spent = {...field, units:[tree,archer,{...enemy,activated:true}], activation:{
  unitId: archer.id, owner: archer.player, controller: archer.player,
  usage:{actionIds:[],attackUsed:true,timeSpent:1}, selectedActionId:null, selectedTargetId:null, reachable:[], targetIds:[],
  targetConfirmed:false, hazardsTriggered:[], counterOptions:[], pendingCounters:[],
}};
assert.ok(regroup(spent,archer,archer,[archer.position],'step') >
  regroup(spent,archer,place(archer,8,0),[archer.position],'step'));
assert.equal(ambushFollowUp(spent, archer), undefined);

// У выбора клетки через меню тот же штраф за огонь, что у прямой команды move.
const burn = {q:3,r:0}, clear = {q:3,r:-1};
const menu = {...spent, activeUnitId:archer.id, currentPlayer:archer.player,
  terrain:new Map([[hexKey(burn),{type:'flame' as const,coverBonus:0}]]),
  units:[archer,place(enemy,8,0)],
  activation:{...spent.activation,selectedActionId:'step',reachable:[burn,clear]}};
const decision = createHeuristicPolicy(42)({
  state:menu, observation:observationFor(menu,archer.player),
  prompt:{id:'forest-step', kind:'selection', player:archer.player, title:'Шаг', required:true,
    payload:{purpose:'moveDestination'}, options:[burn,clear].map(h=>({id:hexKey(h),label:hexKey(h)}))},
  commands:[burn,clear].map(h=>({type:'promptOption',optionId:hexKey(h)})),
});
assert.deepEqual(decision?.command,{type:'promptOption',optionId:hexKey(clear)});
assert.ok((decision?.alternatives?.[0]?.score ?? 0) < -900);
console.log('OK: 7 засадников, 2 стороны, ожидание, Аэнт, совместный выход, реакция Крэа');
