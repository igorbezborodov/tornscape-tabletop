import { useGameStore } from '../src/store/gameStore';
import {
  battlePlanFor,
  casualtySwing,
  enemyProfileFor,
  synergyScore,
  threatAt,
  unitSupportValue,
} from '../src/agent/tactics';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const store = useGameStore;
const ranged: ActionTile = {
  id: 'tactics-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 3,
  damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
};
const melee: ActionTile = {
  id: 'tactics-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const unit = (
  id: string,
  name: string,
  tiles: ActionTile[],
  options: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'tactics',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: tiles,
  points: 40,
  ...options,
});

store.getState().startGameWithRosters(
  [
    unit('p1-melee', 'Мечник', [melee]),
    unit('p1-support', 'Лидер', [melee], {
      isLeader: true,
      abilities: [{ name: 'АУРА БЕССТРАШИЯ', text: '' }],
    }),
  ],
  [unit('p2-shooter', 'Стрелок', [ranged])],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const own = base.units.find(item => item.name === 'Мечник')!;
const support = base.units.find(item => item.name === 'Лидер')!;
const shooter = base.units.find(item => item.name === 'Стрелок')!;
const centers = [...base.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const start = centers[0]!;
const enemyHex = centers.find(
  item => Math.abs(item.q - start.q) + Math.abs(item.r - start.r) === 3,
) ?? centers[1]!;
const openHex = centers[2]!;
const coverHex = centers[3]!;
const terrain = new Map(base.terrain);
terrain.set(`${coverHex.q},${coverHex.r}`, { type: 'ruins', coverBonus: 0 });

store.setState({
  units: base.units.map(item =>
    item.id === own.id
      ? { ...own, position: start, deployed: true, reserve: false }
      : item.id === support.id
        ? { ...support, position: start, deployed: true, reserve: false }
        : item.id === shooter.id
          ? { ...shooter, position: enemyHex, deployed: true, reserve: false }
          : item,
  ),
  terrain,
  setupStage: 'complete',
});

const state = store.getState();
// Смена преимущества по потерям даёт 6 разницы, гибель лидера — ещё 4.
const close = { ...state, stats: {
  player1: { ...state.stats.player1, lossesPoints: 10, leaderAlive: true },
  player2: { ...state.stats.player2, lossesPoints: 0, leaderAlive: true },
} };
if (casualtySwing(close, { ...own, points: 15, isLeader: true }) !== 10 ||
    casualtySwing(close, { ...own, points: 10, isLeader: false }) !== 3 ||
    casualtySwing(close, { ...own, points: 5, isLeader: false }) !== 0 ||
    casualtySwing(close, { ...shooter, points: 15, isLeader: false }) !== 0) {
  throw new Error('Неверная оценка смены преимущества по потерям или гибели лидера');
}
const profile = enemyProfileFor(state, 'player1');
if (profile.ranged !== 1 || profile.maxRangedRange !== 4) {
  throw new Error('Профиль оппонента не распознал стрелка');
}
const openThreat = threatAt(state, 'player1', state.units.find(item => item.id === own.id)!, openHex);
const coverThreat = threatAt(state, 'player1', state.units.find(item => item.id === own.id)!, coverHex);
if (!(openThreat > coverThreat)) {
  throw new Error(`Укрытие не снижает угрозу: ${openThreat} vs ${coverThreat}`);
}
if (unitSupportValue(state.units.find(item => item.id === support.id)!) <= unitSupportValue(state.units.find(item => item.id === own.id)!)) {
  throw new Error('Лидер-аура не получил ценность поддержки');
}
if (synergyScore(state, 'player1', state.units.find(item => item.id === support.id)!) <= 0) {
  throw new Error('Синергия с союзниками не учтена');
}
const plan = battlePlanFor(state, 'player1');
if (plan.remainingTurns <= 0 || plan.remainingTurns > 6) {
  throw new Error('План не учитывает остаток партии');
}

console.log('OK: профиль оппонента, угрозы, укрытия, поддержка и план на партию');
