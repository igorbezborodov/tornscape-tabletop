/**
 * Лечение с броском кубиков: Критический Успех можно потратить на снятие
 * Маркера Состояния вместо Лечения. Цель с полным запасом Жизней и маркером
 * должна быть доступна.
 */
import { specialActionTargets } from '../src/lib/specialActions';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const healTile: ActionTile = {
  id: 'medic-heal',
  name: 'ИСЦЕЛЕНИЕ РАН',
  kind: 'action',
  timeCost: 1,
  range: 1,
  pool: { attack: 3, mastery: 1, agility: 1 },
};

const unit = (
  id: string,
  player: 'player1' | 'player2',
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'medic-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: player === 'player1' ? [healTile] : [],
  points: 50,
});

useGameStore
  .getState()
  .startGameWithRosters(
    [unit('p1-medic', 'player1'), unit('p1-target', 'player1')],
    [unit('p2-enemy', 'player2')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const medic = base.units.find(item => item.id.includes('medic'))!;
const target = base.units.find(
  item => item.player === 'player1' && item.id !== medic.id,
)!;
const enemy = base.units.find(item => item.player === 'player2')!;

const prepare = (hp: number, markers: typeof target.stateMarkers) => {
  useGameStore.setState({
    ...base,
    units: base.units.map(item => {
      if (item.id === medic.id) {
        return {
          ...item,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          position: { q: 0, r: 0 },
        };
      }
      if (item.id === target.id) {
        return {
          ...item,
          deployed: true,
          reserve: false,
          hp,
          maxHp: 10,
          position: { q: 1, r: 0 },
          stateMarkers: markers,
        };
      }
      return {
        ...item,
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
        position: { q: 10, r: 0 },
      };
    }),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: medic.id,
    activation: null,
    pendingActionRoll: null,
    logs: [],
    matchFinished: false,
  } as never);
  return useGameStore.getState();
};

// Полный запас Жизней + маркер — допустимая цель лечения с броском.
let state = prepare(10, ['burning']);
if (!specialActionTargets(state, state.units.find(u => u.id === medic.id)!, healTile).some(item => item.id === target.id)) {
  throw new Error('Цель с полным HP и Маркером недоступна для Лечения');
}

// Крит снимает маркер вместо Лечения.
useGameStore.setState({
  pendingActionRoll: {
    unitId: medic.id,
    actionId: healTile.id,
    dice: [
      { id: 'd1', type: 'attack', face: 'critical' },
      { id: 'd2', type: 'attack', face: 'success' },
    ],
    resolution: {
      kind: 'specialHeal',
      targetId: target.id,
      tileName: healTile.name,
      timeCost: 1,
    },
  },
} as never);
useGameStore.getState().spendHealCritical('burning');
let after = useGameStore.getState();
const fullHpTarget = after.units.find(item => item.id === target.id)!;
if (fullHpTarget.stateMarkers.includes('burning')) {
  throw new Error('Критический Успех не снял Маркер');
}
if ((after.pendingActionRoll?.healMarkersUsed?.length ?? 0) !== 1) {
  throw new Error('Критический Успех не был зачтён как потраченный');
}
useGameStore.getState().continueActionRoll();
after = useGameStore.getState();
if (after.pendingActionRoll) {
  throw new Error('Лечение не завершилось после выбора маркера');
}

// Обычный успех лечит, но не снимает маркер.
state = prepare(5, ['poisoned']);
useGameStore.setState({
  pendingActionRoll: {
    unitId: medic.id,
    actionId: healTile.id,
    dice: [{ id: 'd3', type: 'attack', face: 'success' }],
    resolution: {
      kind: 'specialHeal',
      targetId: target.id,
      tileName: healTile.name,
      timeCost: 1,
    },
  },
} as never);
useGameStore.getState().continueActionRoll();
after = useGameStore.getState();
const healedTarget = after.units.find(item => item.id === target.id)!;
if (healedTarget.hp !== 6 || !healedTarget.stateMarkers.includes('poisoned')) {
  throw new Error(
    `Обычное Лечение изменило не то: hp=${healedTarget.hp}, markers=${healedTarget.stateMarkers.join(',')}`,
  );
}

console.log('OK: Критический Успех Лечения снимает Маркер');
