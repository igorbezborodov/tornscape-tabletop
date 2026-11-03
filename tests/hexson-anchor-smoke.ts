/**
 * Большая/Огромная Миниатюра обязана стоять на центре Гексона.
 * Если эффект оставил её на стыке, Активация выравнивает её, и маршрут
 * движения снова строится (иначе все варианты маршрута отклоняются).
 */
import { applyAgentCommand, legalCommandsFor } from '../src/agent/legal';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string, extra: Partial<RosterUnitInput> = {}): RosterUnitInput => ({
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
  ...extra,
});

useGameStore.getState().startGameWithRosters(
  [unit('anchor-big', { size: 'big', maxHp: 14 }), unit('anchor-ally')],
  [unit('anchor-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const offCenter = base.grid.find(hex => !base.hexsonCenters.has(hexKey(hex)))!;
if (!offCenter) throw new Error('На поле нет Гекса вне центров Гексонов');
const farEnemy = base.grid.find(
  hex => !base.hexsonCenters.has(hexKey(hex)),
)!;

useGameStore.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(entry =>
    entry.name === 'anchor-big'
      ? {
          ...entry,
          position: offCenter,
          deployed: true,
          reserve: false,
          activated: false,
          hp: 14,
          maxHp: 14,
          timeMarkers: 2,
        }
      : entry.name === 'anchor-enemy'
        ? {
            ...entry,
            position: farEnemy,
            deployed: true,
            reserve: false,
            activated: false,
          }
        : { ...entry, deployed: false },
  ),
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

const big = useGameStore
  .getState()
  .units.find(entry => entry.name === 'anchor-big')!;
useGameStore.getState().beginActivation(big.id);
const activated = useGameStore.getState();
const snapped = activated.units.find(entry => entry.id === big.id)!;
if (!activated.hexsonCenters.has(hexKey(snapped.position))) {
  throw new Error('Большая миниатюра осталась на стыке Гексонов');
}
if (hexKey(snapped.position) === hexKey(offCenter)) {
  throw new Error('Позиция Большой миниатюры не изменилась');
}

useGameStore.getState().selectAction('step');
const moving = useGameStore.getState();
if (!moving.activation || moving.activation.reachable.length === 0) {
  throw new Error('После выравнивания нет доступных маршрутов');
}
const selection = legalCommandsFor(moving, 'player1');
if (selection.length === 0) {
  throw new Error('Бот не получил вариантов маршрута');
}
const applied = selection.some(command => applyAgentCommand(command));
if (!applied) {
  throw new Error('Ни один вариант маршрута не применился');
}

console.log('OK: крупная миниатюра на центре Гексона');
