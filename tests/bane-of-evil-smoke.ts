/**
 * «Изгнать Зло» Брэйлона: выбор врага в начале Активации, оплата 2 Веры,
 * +1 Кубик Атаки Брэйлону и союзникам до конца Хода и ограничение раз в Ход.
 */
import {
  applyAgentCommand,
  legalCommandsFor,
} from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { promptFor } from '../src/agent/prompts';
import {
  attackForecastForTarget,
  specialActionAvailable,
  useGameStore,
} from '../src/store/gameStore';
import {
  specialActionCategory,
  specialActionTargets,
} from '../src/lib/specialActions';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import type {
  ActionTile,
  RosterUnitInput,
} from '../src/types/game';

const bane: ActionTile = {
  id: 'bane-of-evil',
  name: 'ИЗГНАТЬ ЗЛО',
  kind: 'special',
  timeCost: 0,
  range: 0,
  description:
    'Стоимость Веры: 2 · В начале активации выберите врага в пределах 3 Гексонов. До конца хода Брэйлон и все союзники получают +1 красный кубик, совершая атаки по нему. Не более 1 раза в Ход.',
};
const melee: ActionTile = {
  id: 'test-melee',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 3, mastery: 0, agility: 0 },
};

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
    unit('Брэйлон', {
      attackTiles: [bane, melee],
      faithDomains: ['torgvar'],
      domain: 'torgvar',
      points: 100,
      isLeader: true,
    }),
    unit('Союзник', { attackTiles: [melee] }),
  ],
  [
    unit('Цель', { points: 80, isLeader: true }),
    unit('Вторая цель', { points: 20 }),
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const breylon = base.units.find(item => item.name === 'Брэйлон')!;
const ally = base.units.find(item => item.name === 'Союзник')!;
const target = base.units.find(item => item.name === 'Цель')!;
const other = base.units.find(item => item.name === 'Вторая цель')!;
const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
const targetCell =
  hexNeighbors(center).find(hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
  ) ?? center;
const otherCell =
  hexNeighbors(center).find(
    hex =>
      hexKey(hex) !== hexKey(targetCell) &&
      base.grid.some(cell => hexKey(cell) === hexKey(hex)),
  ) ?? targetCell;
const units = base.units.map(item => {
  if (item.id === breylon.id || item.id === ally.id) {
    return {
      ...item,
      position: center,
      deployed: true,
      reserve: false,
      hp: 10,
      maxHp: 10,
      timeMarkers: 2,
    };
  }
  return {
    ...item,
    position: item.id === target.id ? targetCell : otherCell,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
  };
});
store.setState({
  ...base,
  units,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: breylon.id,
  activation: {
    unitId: breylon.id,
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
    player1: { torgvar: 2, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 2, player2: 0 },
  baneOfEvil: {},
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

const initial = useGameStore.getState();
const breylonNow = initial.units.find(item => item.id === breylon.id)!;
if (specialActionCategory(bane) !== 'bane') {
  throw new Error('«Изгнать Зло» не распознано как особое действие');
}
if (
  !specialActionTargets(initial, breylonNow, bane).some(
    item => item.id === target.id,
  )
) {
  throw new Error('Цель не попала в радиус «Изгнать Зло»');
}

const policy = createHeuristicPolicy(1, undefined, 'hard', 'balanced');
const prompt = promptFor(initial);
if (!prompt || prompt.kind !== 'actionSelect') {
  throw new Error('Не открылось окно выбора действия');
}
const commands = legalCommandsFor(initial, 'player1');
if (
  !commands.some(
    command => command.type === 'selectAction' && command.actionId === bane.id,
  )
) {
  throw new Error('Бот не получил «Изгнать Зло» в списке действий');
}
const actionDecision = policy({
  state: initial,
  observation: observationFor(initial, 'player1'),
  prompt,
  commands,
});
if (
  !actionDecision ||
  actionDecision.command.type !== 'selectAction' ||
  actionDecision.command.actionId !== bane.id
) {
  throw new Error(
    `Бот не выбрал «Изгнать Зло»: ${JSON.stringify(actionDecision?.command ?? null)}`,
  );
}
if (!applyAgentCommand(actionDecision.command)) {
  throw new Error('Команда «Изгнать Зло» не применилась');
}

const choicePrompt = promptFor(useGameStore.getState());
if (!choicePrompt || choicePrompt.kind !== 'abilityChoice') {
  throw new Error('«Изгнать Зло» не открыло выбор врага');
}
const targetCommands = legalCommandsFor(useGameStore.getState(), 'player1');
const targetDecision = policy({
  state: useGameStore.getState(),
  observation: observationFor(useGameStore.getState(), 'player1'),
  prompt: choicePrompt,
  commands: targetCommands,
});
if (
  !targetDecision ||
  targetDecision.command.type !== 'promptOption' ||
  targetDecision.command.optionId !== target.id
) {
  throw new Error(
    `Бот выбрал не ту цель «Изгнать Зло»: ${JSON.stringify(targetDecision?.command ?? null)}`,
  );
}
if (!applyAgentCommand(targetDecision.command)) {
  throw new Error('Цель «Изгнать Зло» не применилась');
}

let state = useGameStore.getState();
const mark = state.baneOfEvil.player1;
if (!mark || mark.targetId !== target.id || mark.turn !== state.turn) {
  throw new Error('Метка «Изгнать Зло» не сохранена');
}
if (
  state.faithByDomain.player1.torgvar !== 0 ||
  state.faithMarkers.player1 !== 0
) {
  throw new Error('Стоимость 2 Веры не оплачена');
}
if (!state.activation?.usage.actionIds.includes(bane.id)) {
  throw new Error('Действие «Изгнать Зло» не отмечено использованным');
}

// Бонус применяется к атаке Брэйлона.
state = useGameStore.getState();
useGameStore.setState({
  ...state,
  activation: {
    ...state.activation!,
    selectedActionId: melee.id,
    selectedTargetId: target.id,
  },
});
const breylonForecast = attackForecastForTarget(
  useGameStore.getState(),
  target.id,
);
if (breylonForecast?.attack.attack !== 4) {
  throw new Error(
    `«Изгнать Зло» не дало +1 Брэйлону: ${JSON.stringify(breylonForecast?.attack)}`,
  );
}

// Бонус применяется и к атаке союзника, но не по другой цели.
state = useGameStore.getState();
useGameStore.setState({
  ...state,
  activation: {
    ...state.activation!,
    unitId: ally.id,
    selectedActionId: melee.id,
    selectedTargetId: target.id,
  },
});
const allyForecast = attackForecastForTarget(
  useGameStore.getState(),
  target.id,
);
if (allyForecast?.attack.attack !== 4) {
  throw new Error(
    `«Изгнать Зло» не дало +1 союзнику: ${JSON.stringify(allyForecast?.attack)}`,
  );
}
const otherForecast = attackForecastForTarget(
  useGameStore.getState(),
  other.id,
);
if (otherForecast?.attack.attack !== 3) {
  throw new Error(
    `«Изгнать Зло» дало бонус по невыбранной цели: ${JSON.stringify(otherForecast?.attack)}`,
  );
}

// Повторно в этом же Ходу действие недоступно.
state = useGameStore.getState();
useGameStore.setState({
  ...state,
  activation: {
    ...state.activation!,
    unitId: breylon.id,
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    selectedTargetId: null,
  },
});
if (
  specialActionAvailable(
    useGameStore.getState(),
    useGameStore.getState().units.find(item => item.id === breylon.id)!,
    bane,
  )
) {
  throw new Error('«Изгнать Зло» доступно повторно в том же Ходу');
}

// Действие нельзя применить после другого действия, даже если метки ещё нет.
state = useGameStore.getState();
useGameStore.setState({
  ...state,
  baneOfEvil: {},
  faithByDomain: {
    ...state.faithByDomain,
    player1: { ...state.faithByDomain.player1, torgvar: 2 },
  },
  faithMarkers: { ...state.faithMarkers, player1: 2 },
  activation: {
    ...state.activation!,
    usage: { actionIds: ['step'], attackUsed: false, timeSpent: 1 },
  },
});
if (
  specialActionAvailable(
    useGameStore.getState(),
    useGameStore.getState().units.find(item => item.id === breylon.id)!,
    bane,
  )
) {
  throw new Error('«Изгнать Зло» доступно после начала Активации');
}

console.log('OK: «Изгнать Зло»');
