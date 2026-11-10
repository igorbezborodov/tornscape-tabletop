/**
 * Отмена особого Действия повторным нажатием: «ПРИКАЗ», «Исцеление» и
 * похожие умения открывают выбор цели, но не должны выполняться до
 * подтверждения. Повторный клик закрывает выбор и возвращает оплату.
 */
import { useGameStore } from '../src/store/gameStore';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { formatRangeDistance } from '../src/lib/actionPresentation';
import { specialActionRangeUsesHexsons } from '../src/lib/specialActions';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const orderTile: ActionTile = {
  id: 'test-order',
  name: 'ПРИКАЗ',
  kind: 'special',
  timeCost: 2,
  range: 2,
  description:
    'Стоимость Веры: X · Реактивация Союзника с оставшимся количеством Единиц Жизней не больше X.',
};

const healTile: ActionTile = {
  id: 'test-heal',
  name: 'ИСЦЕЛЕНИЕ',
  kind: 'special',
  timeCost: 1,
  range: 1,
  description: 'Стоимость Веры: 1 · Вылечите Союзника в пределах 1 Гекса.',
};

if (
  formatRangeDistance(
    orderTile.range,
    orderTile.kind,
    'infantry',
    specialActionRangeUsesHexsons(orderTile),
  ) !== '2 гексона'
) {
  throw new Error('«ПРИКАЗ» показывает дальность в Гексах вместо Гексонов');
}

const unit = (
  id: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 5,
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
  faithDomains: ['torgvar'],
  ...extra,
});

useGameStore.getState().startGameWithRosters(
  [
    unit('special-user', { attackTiles: [orderTile, healTile] }),
    unit('special-ally', { maxHp: 5, hp: 2 } as never),
  ],
  [unit('special-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = useGameStore.getState();
const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
const neighbor = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const actor = base.units.find(entry => entry.name === 'special-user')!;
const ally = base.units.find(entry => entry.name === 'special-ally')!;
const enemy = base.units.find(entry => entry.name === 'special-enemy')!;

useGameStore.setState({
  ...base,
  units: base.units.map(entry => {
    if (entry.id === actor.id) {
      return {
        ...entry,
        position: center,
        deployed: true,
        reserve: false,
        hp: 5,
        maxHp: 5,
        timeMarkers: 3,
      };
    }
    if (entry.id === ally.id) {
      return {
        ...entry,
        position: neighbor,
        deployed: true,
        reserve: false,
        hp: 2,
        maxHp: 5,
      };
    }
    return {
      ...entry,
      position: { q: center.q - 3, r: center.r + 1 },
      deployed: true,
      reserve: false,
    };
  }),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: actor.id,
  activation: {
    unitId: actor.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
    startOrientation: 0,
  },
  faithByDomain: {
    player1: { torgvar: 3, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 3, player2: 0 },
  selectionStack: [],
  logs: [],
});

// «ПРИКАЗ» с X: выбор цели, затем отмена повторным нажатием.
useGameStore.getState().selectAction(orderTile.id);
let state = useGameStore.getState();
if (
  state.activation?.selectedActionId !== orderTile.id ||
  state.pendingAbilityChoice?.payload?.actionId !== orderTile.id
) {
  throw new Error('«ПРИКАЗ» не открыл выбор цели');
}
useGameStore.getState().cancelActionSelection();
state = useGameStore.getState();
if (state.activation?.selectedActionId || state.pendingAbilityChoice) {
  throw new Error('Повторный клик не отменил «ПРИКАЗ»');
}
if (state.faithByDomain.player1.torgvar !== 3) {
  throw new Error('Отмена «ПРИКАЗ» списала Веру');
}

// «Исцеление» с фиксированной стоимостью: отмена возвращает Веру.
useGameStore.getState().selectAction(healTile.id);
state = useGameStore.getState();
if (
  state.activation?.selectedActionId !== healTile.id ||
  !state.pendingAbilityChoice
) {
  throw new Error('«Исцеление» не открыло выбор цели');
}
if (state.faithByDomain.player1.torgvar !== 2) {
  throw new Error('«Исцеление» не списало Веру при выборе');
}
useGameStore.getState().cancelActionSelection();
state = useGameStore.getState();
if (state.activation?.selectedActionId || state.pendingAbilityChoice) {
  throw new Error('Повторный клик не отменил «Исцеление»');
}
if (state.faithByDomain.player1.torgvar !== 3) {
  throw new Error('Отмена «Исцеления» не вернула Веру');
}

// Старое сохранение: выбор уже открыт, но selectedActionId ещё не записан.
useGameStore.setState({
  activation: {
    ...useGameStore.getState().activation!,
    selectedActionId: null,
  },
  pendingAbilityChoice: {
    id: 'specialAction',
    unitId: actor.id,
    player: 'player1',
    title: 'ПРИКАЗ',
    description: 'Старый выбор',
    options: [{ id: ally.id, label: 'Союзник' }],
    payload: { actionId: orderTile.id, category: 'order' },
  },
});
useGameStore.getState().cancelActionSelection();
state = useGameStore.getState();
if (state.activation?.selectedActionId || state.pendingAbilityChoice) {
  throw new Error('Старый выбор особого Действия не отменился');
}

// Загрузка старого сейва должна сама пометить плитку выбранной.
useGameStore.getState().hydrateGame({
  ...useGameStore.getState(),
  activation: {
    ...useGameStore.getState().activation!,
    selectedActionId: null,
  },
  pendingAbilityChoice: {
    id: 'specialAction',
    unitId: actor.id,
    player: 'player1',
    title: 'ПРИКАЗ',
    description: 'Старый выбор',
    options: [{ id: ally.id, label: 'Союзник' }],
    payload: { actionId: orderTile.id, category: 'order' },
  },
} as never);
if (useGameStore.getState().activation?.selectedActionId !== orderTile.id) {
  throw new Error('Загрузка сейва не восстановила выбранное «ПРИКАЗ»');
}

console.log('OK: повторный клик отменяет особое Действие и возвращает оплату');
