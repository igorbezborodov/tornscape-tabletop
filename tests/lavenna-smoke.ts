import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardCombatStats, defenseArcsFor, deriveCombatStats } from '../src/lib/rosterRules';
import { effectivePiercing } from '../src/lib/combat';
import { specialActionTargets, specialActionCategory } from '../src/lib/specialActions';
import { useGameStore as store, officerCandidatesFor, oakDefense, specialActionAvailable } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const cards = ['unit', 'hero'].flatMap(kind =>
  JSON.parse(readFileSync('data/' + kind + '-cards.json', 'utf8')).units);
const roster = (slug: string): RosterUnitInput => {
  const c = cards.find((x: { slug: string }) => x.slug === slug);
  const stats = cardCombatStats(c, deriveCombatStats(45))!;
  return { ...stats, id: slug, slug, name: c.name, factionSlug: 'keld', points: 45,
    keywords: c.keywords, abilities: c.abilities, domain: 'rouna', faithDomains: ['rouna'] };
};
for (const slug of ['arsild_glavie', 'arsild_cleaver', 'arsild_flail']) {
  const [normal, region] = roster(slug).attackTiles;
  assert.equal(normal!.area, undefined);
  assert.equal(region!.area, 'region');
  assert.deepEqual(region!.faithCost, { domain: 'rouna', amount: 2 });
}
for (const slug of ['elder_arsild_hive', 'elder_arsild_crossbow']) {
  assert.deepEqual(defenseArcsFor(slug), { front: 2, rear: 2, left: 2, right: 2 });
}
assert.equal(roster('elder_arsild_hive').attackTiles[1]!.area, 'area');
assert.equal(roster('elder_arsild_crossbow').attackTiles[1]!.fastAttack, true);
assert.equal(roster('oak_daughter_sword').attackTiles[1]!.circular, true);
assert.equal(roster('oak_daughter_cleaver').attackTiles[0]!.armorPiercing, 1);
store.getState().startGameWithRosters(
  ['arsild_aethernaut', 'arsild_flail', 'lavenna','oak_daughter_sword'].map(roster),
  [roster('guardsman_musketeer')], { scenario: 'meetingEngagement', hazard: 'none' });
const base = store.getState();
const units = base.units.map((u,i) => ({...u, deployed:true, reserve:false, activated:false,
  hp:u.maxHp-Number(i===1), position:{q:[0,1,-1,2,7][i]!, r:0}}));
const [pastor, warrior, lav, daughter] = units;
const setup = (faith:number) => store.setState({ ...base, units, phase:'activation', setupStage:'complete',
  whirlwinds:[], turn:2, currentPlayer:'player1', faithMarkers:{...base.faithMarkers,player1:faith},
  faithByDomain:{...base.faithByDomain,player1:{...base.faithByDomain.player1,rouna:faith}} });
setup(1);
assert.equal(officerCandidatesFor(store.getState(),pastor!).length,0);
const impulse = lav!.attackTiles.find(t=>t.name.includes('ИМПУЛЬС'))!;
assert.equal(specialActionCategory(impulse),'regenerate');
assert.equal(specialActionAvailable(store.getState(),lav!,impulse),false);
setup(3);
const board = store.getState();
assert.equal(specialActionAvailable(board,lav!,impulse),true);
assert.equal(specialActionTargets(board,lav!,impulse).length,3);
assert.equal(oakDefense(board,pastor!).oakPower,true);
assert.equal(oakDefense(board,units[4]!).oakPower,false);
assert.equal(oakDefense(board,{...daughter!,attackTiles:[{...impulse,damage:1,damageType:'fire'}]}).defenderKeywords?.includes('ПОЖИГАТЕЛЬ'),true);
assert.equal(effectivePiercing(1,false,true),0);
assert.equal(effectivePiercing(2,false,true),1);
assert.equal(effectivePiercing(1,true,true),1);
store.setState({ units: units.map(u=>({...u,hp:u.maxHp})) });
board.beginActivation(pastor!.id);
assert.equal(store.getState().pendingOfficerActivation?.candidates.length,2);
store.getState().toggleOfficerAlly(warrior!.id);
store.getState().toggleOfficerAlly(lav!.id);
assert.deepEqual(store.getState().pendingOfficerActivation?.selectedIds,[warrior!.id]);
store.getState().confirmOfficerActivation();
assert.equal(store.getState().faithByDomain.player1.rouna,1);
assert.equal(store.getState().faithMarkers.player1,1);
const buffed = () => store.getState().units.find(u=>u.id===warrior!.id)!;
assert.equal(buffed().attackTiles[0]!.damage,5);
store.getState().finishActivation();
assert.equal(buffed().attackTiles[0]!.damage,5);
assert.equal(buffed().meleeAttackBonusUntilActivation,1);
if (!store.getState().activation) store.getState().beginActivation(warrior!.id);
assert.equal(store.getState().activation?.unitId,warrior!.id);
store.getState().finishActivation();
assert.equal(buffed().attackTiles[0]!.damage,4);
setup(3);
store.getState().beginActivation(lav!.id);
const before = store.getState().units.find(u=>u.id===lav!.id)!.timeMarkers;
store.getState().selectAction(impulse.id);
assert.equal(store.getState().faithByDomain.player1.rouna,0);
assert.equal(store.getState().units.find(u=>u.id===lav!.id)!.timeMarkers,before-1);
assert.ok(store.getState().activation?.usage.actionIds.includes(impulse.id));
setup(3);
store.setState({ units: units.map(u=>({...u,hp:u.maxHp,position:u.player==='player2'?{q:3,r:0}:u.position})) });
store.getState().beginActivation(warrior!.id);
const mighty = warrior!.attackTiles.find(t=>t.area==='region')!;
store.getState().selectAction(mighty.id);
assert.equal(store.getState().faithByDomain.player1.rouna,1);
store.getState().cancelActionSelection();
assert.equal(store.getState().faithByDomain.player1.rouna,3);
assert.equal(lav!.attackTiles[0]!.ether,true);
assert.equal(pastor!.attackTiles[0]!.ether,true);
assert.equal(pastor!.attackTiles[1]!.ether,true);
assert.ok(roster("na'atly_unit").attackTiles.some(t=>t.kind==='defend' && t.reaction));
console.log('Lavenna OK');
