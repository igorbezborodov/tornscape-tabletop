/**
 * Отмена выбранного, но ещё не выполненного Действия: маршрут закрывается,
 * Активация остаётся у миниатюры, после чего можно переключиться на другую.
 */
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
});

useGameStore.getState().startGameWithRosters(
  [unit('cancel-a'), unit('cancel-b')],
  [unit('cancel-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
useGameStore.setState({
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(entry =>
    entry.name === 'cancel-a'
      ? { ...entry, deployed: true, position: { q: 0, r: 0 }, hp: 10, maxHp: 10 }
      : entry.name === 'cancel-b'
        ? { ...entry, deployed: true, position: { q: 1, r: 0 }, hp: 10, maxHp: 10 }
        : { ...entry, deployed: true, position: { q: 4, r: 0 }, hp: 10, maxHp: 10 },
  ),
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
const a = useGameStore.getState().units.find(entry => entry.name === 'cancel-a')!;
const b = useGameStore.getState().units.find(entry => entry.name === 'cancel-b')!;

useGameStore.getState().beginActivation(a.id);
useGameStore.getState().selectAction('step');
const selected = useGameStore.getState();
if (
  selected.activation?.unitId !== a.id ||
  selected.activation.selectedActionId !== 'step' ||
  selected.activation.reachable.length === 0
) {
  throw new Error('Маршрут движения не выбран');
}
if (
  !selected.selectionStack.some(
    request => request.payload?.purpose === 'moveDestination',
  )
) {
  throw new Error('В стеке нет выбора маршрута');
}

useGameStore.getState().cancelActionSelection();
const cancelled = useGameStore.getState();
if (
  cancelled.activation?.selectedActionId !== null ||
  cancelled.activation.reachable.length > 0 ||
  cancelled.activation.targetIds.length > 0
) {
  throw new Error('Выбранное действие не отменилось');
}
if (
  cancelled.selectionStack.some(
    request =>
      request.payload?.purpose === 'moveDestination' ||
      request.payload?.purpose === 'attackTarget',
  )
) {
  throw new Error('Выбор маршрута остался в стеке после отмены');
}

// После отмены можно переключить Активацию на другую свою миниатюру.
useGameStore.getState().beginActivation(b.id);
const switched = useGameStore.getState();
if (switched.activation?.unitId !== b.id) {
  throw new Error('После отмены действия Активация не переключилась');
}

// «Концентрация» — мгновенное Действие: повторное нажатие отменяет его
// и возвращает Маркер Времени и снятую концентрацию.
const beforeConcentration = useGameStore
  .getState()
  .units.find(entry => entry.id === b.id)!;
useGameStore.getState().selectAction('concentrate');
const concentrated = useGameStore.getState();
const concentrationUnit = concentrated.units.find(entry => entry.id === b.id)!;
if (
  concentrated.activation?.selectedActionId !== 'concentrate' ||
  concentrationUnit.concentration !== beforeConcentration.concentration + 1 ||
  concentrationUnit.timeMarkers !== beforeConcentration.timeMarkers - 1
) {
  throw new Error('«Концентрация» не применилась как мгновенное действие');
}
useGameStore.getState().cancelActionSelection();
const cancelledConcentration = useGameStore.getState();
const concentrationAfter = cancelledConcentration.units.find(
  entry => entry.id === b.id,
)!;
if (
  cancelledConcentration.activation?.selectedActionId !== null ||
  concentrationAfter.concentration !== beforeConcentration.concentration ||
  concentrationAfter.timeMarkers !== beforeConcentration.timeMarkers
) {
  throw new Error('«Концентрация» не отменилась повторным нажатием');
}

console.log('action-cancel-smoke: ok');
