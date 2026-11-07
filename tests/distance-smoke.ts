import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { attackDistance, unitDistance } from '../src/lib/footprint';
import { canSee } from '../src/lib/visibility';
import {
  hexDistance,
  hexKey,
  hexsonDistance,
  hexsonStepDistance,
} from '../src/lib/hex';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const s = createEmptySelection(300);
  s.units.push({ unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 120, limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null, cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-0` });
  s.heroName = `Лидер ${tag}`;
  return s;
};
store.getState().startGameWithRosters(expandUnitsForBattle(build('p1')), expandUnitsForBattle(build('p2')), { scenario: 'meetingEngagement' });
const base = store.getState();
const p1 = base.units.find(u => u.player === 'player1')!;
const p2 = base.units.find(u => u.player === 'player2')!;
const centers = [...base.hexsonCenters].map(k => { const [q,r] = k.split(',').map(Number); return {q,r}; });
const clear = (a: {q:number;r:number}) => base.whirlwinds.every(w => hexsonDistance(a, w.position) > 2);
let pair: [{q:number;r:number},{q:number;r:number}] | null = null;
for (const a of centers) {
  if (!clear(a)) continue;
  for (const b of centers) {
    if (a === b || !clear(b)) continue;
    if (hexDistance(a,b) !== 6) continue;
    const ua = { ...p1, position: a, size: 'infantry' as const };
    const ub = { ...p2, position: b, size: 'infantry' as const };
    if (!canSee(ua, ub, base.terrain, base.hexsonCenters).visible) continue;
    pair = [a,b];
    break;
  }
  if (pair) break;
}
if (!pair) throw new Error('no clear pair');
const [a,b] = pair;
const infA = { ...p1, position: a, size: 'infantry' as const };
const infB = { ...p2, position: b, size: 'infantry' as const };
const bigA = { ...p1, position: a, size: 'big' as const };
const bigB = { ...p2, position: b, size: 'big' as const };
console.log('infantry ranged/melee:', attackDistance(infA, infB, base.hexsonCenters, 'ranged'), attackDistance(infA, infB, base.hexsonCenters, 'melee'), 'unitDistance', unitDistance(infA, infB, base.hexsonCenters));
if (attackDistance(infA, infB, base.hexsonCenters, 'ranged') !== 2) throw new Error('infantry ranged not hexson');
if (attackDistance(infA, infB, base.hexsonCenters, 'melee') !== 6) throw new Error('infantry melee not hex');
console.log('big ranged/melee:', attackDistance(bigA, bigB, base.hexsonCenters, 'ranged'), attackDistance(bigA, bigB, base.hexsonCenters, 'melee'));
if (attackDistance(bigA, bigB, base.hexsonCenters, 'melee') !== 2) throw new Error('big melee not hexson');

// Регрессия: цель на 5 Гексонов не должна попадать в дальность 4 из-за
// дробного пересчёта raw hexDistance / 3.
let farPair: [{ q: number; r: number }, { q: number; r: number }] | null = null;
for (const from of centers) {
  for (const to of centers) {
    if (
      hexsonStepDistance(from, to) === 5 &&
      hexDistance(from, to) / 3 <= 4
    ) {
      farPair = [from, to];
      break;
    }
  }
  if (farPair) break;
}
if (!farPair) throw new Error('Не найдена пара Гексонов на дистанции 5');
const farA = { ...p1, position: farPair[0], size: 'infantry' as const };
const farB = { ...p2, position: farPair[1], size: 'infantry' as const };
if (attackDistance(farA, farB, base.hexsonCenters, 'ranged') !== 5) {
  throw new Error('Дистанция 5 Гексонов считается меньше 5');
}

const rangedTile = { id: 'ranged-test', name: 'Тестовый выстрел', kind: 'rangedAttack' as const, timeCost: 1, range: 4, damage: 1, damageType: 'physical' as const, pool: { attack: 1, agility: 0, mastery: 0 } };
const units = base.units.map(u => {
  if (u.id === p1.id) return { ...u, position: a, size: 'infantry' as const, deployed: true, reserve: false, activated: false, hp: 5, maxHp: 5, stateMarkers: [], statuses: [], timeMarkers: 0, attackTiles: [...u.attackTiles, rangedTile], cardActions: true };
  if (u.id === p2.id) return { ...u, position: b, size: 'infantry' as const, deployed: true, reserve: false, activated: false, hp: 5, maxHp: 5, stateMarkers: [], statuses: [] };
  return { ...u, position: centers[0], deployed: true, reserve: false, hp: 5, maxHp: 5, stateMarkers: [], statuses: [] };
});
store.setState({ units, setupStage: 'complete', phase: 'activation', currentPlayer: 'player1', activeUnitId: null, activation: null, pendingFaithAction: null, pendingSurface: null, pendingWhirlwindDomain: null, ethereal: { ...store.getState().ethereal, draws: [], context: null, unreturned: [], resolving: false }, matchFinished: false });
store.getState().beginActivation(p1.id);
store.getState().selectAction('ranged-test');
const targets = store.getState().activation?.targetIds ?? [];
console.log('ranged targets', targets, 'expected', p2.id);
if (!targets.includes(p2.id)) throw new Error('ranged target selection uses wrong distance');
console.log('OK attack distances');
