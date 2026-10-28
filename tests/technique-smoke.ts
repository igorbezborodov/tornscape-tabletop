import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { defenseArcFor, defenseDiceForArc } from '../src/lib/technique';
import { addStateMarker } from '../src/lib/stateMarkers';
import { unitProperties } from '../src/lib/effects';
import { HEXSON_DIRS, hexsonDistance, hexKey } from '../src/lib/hex';
import type { DefenseArcs, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const s = createEmptySelection(300);
  s.units.push({ unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 120, limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-0` });
  s.heroName = `Лидер ${tag}`;
  return s;
};
// Data mapping.
const techSelection = createEmptySelection(300);
techSelection.units.push({ unitId: 'tech-unit', slug: 'thunder_guardian_sword', name: 'Громовой Защитник', points: 200, limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: 'tech-opt' });
const techTemplate = expandUnitsForBattle(techSelection)[0]!;
console.log('mapped technique', techTemplate.technique, techTemplate.defenseArcs);
if (!techTemplate.technique) throw new Error('technique flag missing');
if (!techTemplate.defenseArcs || techTemplate.defenseArcs.rear !== 2) throw new Error('arc data missing');

store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')), expandUnitsForBattle(build('p2')), { scenario: 'meetingEngagement' });
const base = store.getState();
const defenderBase = base.units.find(u => u.player === 'player1')!;
const attackerBase = base.units.find(u => u.player === 'player2')!;
const vortexes = base.whirlwinds.map(w => w.position);
const center = [...base.hexsonCenters].map(k => { const [q,r] = k.split(',').map(Number); return {q,r}; }).find(h => vortexes.every(v => hexsonDistance(h, v) > 2))!;
const defender: Unit = {
  ...defenderBase,
  name: 'Техника',
  position: center,
  orientation: 0,
  size: 'big',
  deployed: true,
  reserve: false,
  hp: 14,
  maxHp: 14,
  technique: true,
  defenseArcs: { front: 9, left: 7, right: 5, rear: 3 },
  stateMarkers: [],
  statuses: [],
};
const attacker: Unit = {
  ...attackerBase,
  position: { q: center.q + HEXSON_DIRS[2]!.q, r: center.r + HEXSON_DIRS[2]!.r },
  size: 'infantry',
  deployed: true,
  reserve: false,
  activated: false,
  hp: 5,
  maxHp: 5,
  stateMarkers: [],
  statuses: [],
  timeMarkers: 0,
};
const others = base.units.filter(u => u.id !== defenderBase.id && u.id !== attackerBase.id).map((u, i) => ({ ...u, position: center, deployed: false, reserve: false, hp: 1, maxHp: 1 }));
store.setState({
  units: [defender, attacker, ...others],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: attacker.player,
  activeUnitId: null,
  activation: null,
  pendingFaithAction: null,
  pendingSurface: null,
  pendingWhirlwindDomain: null,
  ethereal: { ...store.getState().ethereal, draws: [], context: null, unreturned: [], resolving: false },
  matchFinished: false,
});
const defenderNow = store.getState().units.find(u => u.id === defender.id)!;
const attackerNow = store.getState().units.find(u => u.id === attacker.id)!;
const arc = defenseArcFor(defenderNow, attackerNow, base.hexsonCenters);
console.log('arc right test:', arc, 'dice', defenseDiceForArc(defenderNow, arc));
if (arc !== 'right' || defenseDiceForArc(defenderNow, arc) !== 5) throw new Error('arc detection failed');
if (!unitProperties(defenderNow).immunities.includes('mental')) throw new Error('mental immunity missing');
if (addStateMarker(defenderNow, 'poisoned').applied) throw new Error('poison immunity missing');

// Actual attack: defender right arc should supply 5 defense dice.
store.getState().beginActivation(attacker.id);
store.getState().selectAction('melee-strike');
store.getState().selectAttackTarget(defender.id);
store.getState().confirmAttack(defender.id, { skipReactions: true });
const stage = store.getState().pendingAttackStage;
const pool = stage?.ctx.defender?.defensePool;
console.log('defense pool in attack', pool, 'technique', stage?.ctx.defender?.technique, 'front', stage?.ctx.defender?.frontArc);
if (pool?.defense !== 5) throw new Error('attack did not use side arc defense');
if (!stage?.ctx.defender?.technique) throw new Error('attack context missing technique');
if (stage?.ctx.defender?.frontArc !== false) throw new Error('front arc flag wrong');
console.log('OK technique arcs');

// Front-arc targeting: rear target is invalid until the machine turns.
const p1Tech = {
  ...defender,
  id: 'tech-attacker',
  player: 'player1' as const,
  position: center,
  orientation: 3,
  timeMarkers: 0,
  activated: false,
  attackTiles: [{ id: 'tech-melee', name: 'Удар', kind: 'meleeAttack' as const, timeCost: 1, range: 1, damage: 2, damageType: 'physical' as const, pool: { attack: 3, mastery: 1, agility: 1 } }],
};
const rearDir = HEXSON_DIRS.find(dir => base.hexsonCenters.has(hexKey({ q: center.q + dir.q, r: center.r + dir.r })))!;
const p2Rear = {
  ...attacker,
  id: 'rear-target',
  player: 'player2' as const,
  position: { q: center.q + rearDir.q, r: center.r + rearDir.r },
  deployed: true,
  reserve: false,
  activated: false,
  timeMarkers: 0,
};
store.setState({
  units: [p1Tech, p2Rear],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingFaithAction: null,
  pendingSurface: null,
  pendingWhirlwindDomain: null,
  ethereal: { ...store.getState().ethereal, draws: [], context: null, unreturned: [], resolving: false },
  matchFinished: false,
});
store.getState().beginActivation(p1Tech.id);
store.getState().selectAction('tech-melee');
let targetIds = store.getState().activation?.targetIds ?? [];
console.log('has rear center', base.hexsonCenters.has(hexKey(p2Rear.position)), 'orientation', store.getState().units.find(u => u.id === p1Tech.id)?.orientation);
console.log('positions', center, p2Rear.position, 'arc', defenseArcFor(store.getState().units.find(u => u.id === p1Tech.id)!, store.getState().units.find(u => u.id === p2Rear.id)!, base.hexsonCenters), 'tech', store.getState().units.find(u => u.id === p1Tech.id)?.technique, 'size', store.getState().units.find(u => u.id === p1Tech.id)?.size);
console.log('rear target ids before turn', targetIds);
if (targetIds.includes(p2Rear.id)) throw new Error('rear target allowed before turn');
store.getState().rotateUnit(p1Tech.id);
store.getState().rotateUnit(p1Tech.id);
store.getState().rotateUnit(p1Tech.id);
store.getState().selectAction('tech-melee');
targetIds = store.getState().activation?.targetIds ?? [];
console.log('rear target ids after 3 turns', targetIds, 'orientation', store.getState().units.find(u => u.id === p1Tech.id)?.orientation);
if (!targetIds.includes(p2Rear.id)) throw new Error('front target not allowed after turn');
console.log('OK technique front arc');

// Разрушитель Бездны: арки без правила «Техника».
const vwSel = createEmptySelection(300);
vwSel.units.push({ unitId: 'vw', slug: 'void_walker_hammer', name: 'Разрушитель Бездны', points: 200, limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: 'vw-opt' });
const vw = expandUnitsForBattle(vwSel)[0]!;
console.log('void walker arcs', vw.defenseArcs, 'technique', vw.technique);
if (!vw.defenseArcs || vw.defenseArcs.front !== 3 || vw.defenseArcs.rear !== 1) throw new Error('void walker arcs missing');
if (!vw.technique) throw new Error('void walker Technique missing');
console.log('OK void walker arcs');
