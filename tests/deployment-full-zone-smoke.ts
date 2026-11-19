/**
 * Зона расстановки заполнена: окно выбора Гекса могло остаться с занятыми
 * Гексами. Бот не должен перебирать невалидные варианты — миниатюра уходит
 * в Резерв, а расстановка продолжается.
 */
import {
  applyAgentCommand,
  deploymentPlacements,
  legalCommandsFor,
} from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';
import { zoneHexKeys } from '../src/lib/setup';
import type { RosterUnitInput } from '../src/types/game';

const unit = (
  id: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  ...extra,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [
    unit('p1-big-1', { size: 'big' }),
    unit('p1-big-2', { size: 'big' }),
    unit('p1-big-3', { size: 'big' }),
    unit('p1-big-4', { size: 'big' }),
    unit('p1-big-5', { size: 'big' }),
    unit('p1-big-6', { size: 'big' }),
    unit('p1-reserve'),
  ],
  [unit('p2-only')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = store.getState();
const zones = base.deploymentZones.map((zone, index) => ({
  ...zone,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const p1Zone = zones.find(zone => zone.player === 'player1')!;
const p2Zone = zones.find(zone => zone.player === 'player2')!;
if (p1Zone.hexsons.length < 6) {
  throw new Error('Для проверки нужно шесть Гексонов в зоне расстановки');
}

const fullZoneUnits = base.units.map(item => {
  if (item.name.startsWith('p1-big-')) {
    const index = Number(item.name.slice(-1)) - 1;
    return {
      ...item,
      position: p1Zone.hexsons[index]!,
      orientation: 0,
      deployed: true,
      reserve: false,
    };
  }
  if (item.name === 'p1-reserve') {
    return { ...item, deployed: false, reserve: false };
  }
  if (item.name === 'p2-only') {
    return {
      ...item,
      position: p2Zone.hexsons[0]!,
      orientation: 0,
      deployed: false,
      reserve: false,
    };
  }
  return item;
});
const reserveUnit = fullZoneUnits.find(item => item.name === 'p1-reserve')!;

const fullState = {
  ...base,
  setupStage: 'deployment' as const,
  phase: 'startOfTurn' as const,
  currentPlayer: 'player1' as const,
  deployingPlayer: 'player1' as const,
  activeUnitId: null,
  activation: null,
  deploymentZones: zones,
  units: fullZoneUnits,
  selectionStack: [
    {
      id: 'sel-deploy-full-zone',
      kind: 'hex' as const,
      title: 'Расстановка: «p1-reserve»',
      required: true,
      options: [...zoneHexKeys(p1Zone)].map(key => ({
        id: key,
        label: key,
      })),
      payload: { purpose: 'deployHex', unitId: reserveUnit.id },
    },
  ],
  logs: [],
  matchFinished: false,
};

store.setState(fullState);

const pending = store
  .getState()
  .units.find(item => item.name === 'p1-reserve')!;
if (deploymentPlacements(store.getState(), pending).length > 0) {
  throw new Error('Заполненная зона не должна давать свободных Гексов');
}

const prompt = promptFor(store.getState());
if (!prompt || prompt.kind !== 'selection') {
  throw new Error('Окно выбора Гекса расстановки не открылось');
}

const commands = legalCommandsFor(store.getState(), 'player1');
if (
  commands.length !== 1 ||
  commands[0]!.type !== 'deployToReserve' ||
  commands[0]!.unitId !== reserveUnit.id
) {
  throw new Error(
    `Ожидалась только команда «в Резерв», получено ${JSON.stringify(commands)}`,
  );
}

if (!applyAgentCommand(commands[0]!)) {
  throw new Error('Команда «в Резерв» не применилась');
}
const afterReserve = store.getState();
const reserved = afterReserve.units.find(
  item => item.name === 'p1-reserve',
)!;
if (!reserved.reserve || reserved.deployed) {
  throw new Error('Миниатюра не ушла в Резерв');
}
if (afterReserve.deployingPlayer !== 'player2') {
  throw new Error(
    `Ход расстановки не перешёл сопернику: ${afterReserve.deployingPlayer}`,
  );
}
if (
  afterReserve.selectionStack.some(
    request => request.payload?.purpose === 'deployHex',
  )
) {
  throw new Error('Окно выбора Гекса не закрылось после Резерва');
}

// Контроль: как только в зоне освобождается Гексон, выбор Гексов снова
// доступен и Резерв не навязывается.
store.setState({
  ...fullState,
  units: fullZoneUnits.map(item =>
    item.name === 'p1-big-6'
      ? { ...item, deployed: false, position: p1Zone.hexsons[5]! }
      : item,
  ),
});
const freeCommands = legalCommandsFor(store.getState(), 'player1');
if (
  freeCommands.length === 0 ||
  freeCommands.every(command => command.type === 'deployToReserve')
) {
  throw new Error('При свободном месте в зоне бот должен выставлять миниатюру');
}

console.log('OK: заполненная зона не блокирует расстановку');
