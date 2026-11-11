/**
 * Бот для Крупной Пехоты/Огромных:
 *  - умеет поворачивать след и выбирает поворот, если иначе след стоит в Вихре;
 *  - при выборе маршрута проверяет весь след, а не только якорь, и не входит
 *    в Вихрь даже частью следа.
 */
import { useGameStore } from '../src/store/gameStore';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor, applyAgentCommand } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createWhirlwind } from '../src/lib/whirlwinds';
import { footprintFor, unitFootprint } from '../src/lib/footprint';
import { hexKey } from '../src/lib/hex';
import type { HexCoord, RosterUnitInput } from '../src/types/game';

const huge = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'test',
  size: 'huge',
  maxHp: 12,
  movement: 2,
  runMovement: 4,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [
    {
      id: `melee-${id}`,
      name: 'Удар',
      kind: 'meleeAttack',
      timeCost: 1,
      range: 1,
      damage: 2,
      damageType: 'physical',
      pool: { attack: 3, mastery: 0, agility: 0 },
    },
  ],
  points: 50,
});

useGameStore.getState().startGameWithRosters(
  [huge('p1', 'Огромный')],
  [huge('p2', 'Цель')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const unit = base.units.find(item => item.player === 'player1')!;
const enemy = base.units.find(item => item.player === 'player2')!;
const vortexPosition: HexCoord = { q: 6, r: -2 };
const vortex = createWhirlwind(vortexPosition, { domain: 'torgvar' });

const setState = (options: {
  start: HexCoord;
  orientation?: number;
  enemyPosition: HexCoord;
  grid?: HexCoord[];
}) => {
  useGameStore.setState({
    ...base,
    terrain: new Map(),
    whirlwinds: [vortex],
    scenarioMarkers: [],
    grid: options.grid ?? base.grid,
    units: base.units.map(item =>
      item.id === unit.id
        ? {
            ...item,
            deployed: true,
            reserve: false,
            hp: 12,
            maxHp: 12,
            position: options.start,
            orientation: options.orientation ?? 0,
            timeMarkers: 2,
            activated: false,
            stateMarkers: [],
            statuses: [],
          }
        : item.id === enemy.id
          ? {
              ...item,
              deployed: true,
              reserve: false,
              hp: 12,
              maxHp: 12,
              position: options.enemyPosition,
              size: 'infantry',
              orientation: 0,
              attackTiles: [],
              stateMarkers: [],
              statuses: [],
            }
          : item,
    ),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: unit.id,
    activation: {
      unitId: unit.id,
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
      startPosition: options.start,
      startOrientation: options.orientation ?? 0,
    },
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  } as never);
};

const choose = () => {
  const state = useGameStore.getState();
  const prompt = promptFor(state);
  if (!prompt) throw new Error('Нет окна для бота');
  const commands = legalCommandsFor(state, prompt.player);
  if (commands.length === 0) throw new Error('Нет команд для бота');
  const decision = createHeuristicPolicy(5, undefined, 'hard', 'balanced')({
    state,
    observation: observationFor(state, prompt.player),
    prompt,
    commands,
  });
  return { state, prompt, commands, decision };
};

const containsVortex = (
  anchor: HexCoord,
  orientation: number,
): boolean =>
  footprintFor('huge', anchor, orientation, base.hexsonCenters).hexsons.some(
    center => hexKey(center) === hexKey(vortexPosition),
  );

// 1. След стоит в Вихре, ходов вокруг нет — бот обязан повернуть след.
setState({
  start: { q: 3, r: -1 },
  enemyPosition: { q: 40, r: -40 },
  grid: [{ q: 3, r: -1 }],
});
if (!containsVortex({ q: 3, r: -1 }, 0)) {
  throw new Error('Тестовая расстановка не ставит якорь в Вихрь');
}
let result = choose();
if (result.prompt.kind !== 'actionSelect') {
  throw new Error(`Ожидался выбор действия, получено ${result.prompt.kind}`);
}
if (result.decision?.command.type !== 'rotateUnit') {
  throw new Error(
    `Бот не повернул Огромную, стоящую следом в Вихре: ${JSON.stringify(
      result.decision?.command,
    )}`,
  );
}
const rotation = result.decision.command;
if (!applyAgentCommand(rotation)) {
  throw new Error('Команда поворота не применилась');
}
const rotated = useGameStore
  .getState()
  .units.find(item => item.id === unit.id)!;
if (rotated.orientation !== rotation.orientation) {
  throw new Error('Поворот не изменил ориентацию Огромной');
}
if (containsVortex(rotated.position, rotated.orientation ?? 0)) {
  throw new Error('После поворота след Огромной всё ещё в Вихре');
}
const secondRotations = legalCommandsFor(
  useGameStore.getState(),
  'player1',
).filter(
  command => command.type === 'rotateUnit' && command.unitId === unit.id,
);
if (secondRotations.length === 0) {
  throw new Error('После первого поворота не осталось доступного поворота');
}
if (!applyAgentCommand(secondRotations[0]!)) {
  throw new Error('Второй поворот не применился');
}
if (
  legalCommandsFor(useGameStore.getState(), 'player1').some(
    command => command.type === 'rotateUnit',
  )
) {
  throw new Error('Поворот предлагается без остатка дистанции движения');
}

// 2. На маршруте есть соблазнительная клетка, чей след заходит в Вихрь.
// Бот должен выбрать цель, у которой в Вихре нет ни одного Гексона.
setState({
  start: { q: 4, r: 1 },
  enemyPosition: { q: 2, r: -3 },
});
result = choose();
if (
  result.decision?.command.type !== 'selectAction' ||
  result.decision.command.actionId !== 'step'
) {
  throw new Error(
    `Бот не собрался двигаться: ${JSON.stringify(result.decision?.command)}`,
  );
}
if (!applyAgentCommand(result.decision.command)) {
  throw new Error('Выбор Шага не применился');
}
result = choose();
if (result.prompt.kind !== 'selection') {
  throw new Error(`Ожидался выбор маршрута, получено ${result.prompt.kind}`);
}
const options = result.commands
  .filter(
    (command): command is { type: 'promptOption'; optionId: string } =>
      command.type === 'promptOption',
  )
  .map(command => command.optionId);
const parseHex = (id: string): HexCoord | null => {
  const match = /^(-?\d+),(-?\d+)$/.exec(id);
  return match
    ? { q: Number(match[1]), r: Number(match[2]) }
    : null;
};
const unsafeOptions = options.filter(option => {
  const hex = parseHex(option);
  return hex ? containsVortex(hex, 0) : false;
});
if (unsafeOptions.length === 0) {
  throw new Error('Тест не создал варианта маршрута со следом в Вихре');
}
if (result.decision?.command.type !== 'promptOption') {
  throw new Error('Бот не выбрал маршрут');
}
if (unsafeOptions.includes(result.decision.command.optionId)) {
  throw new Error('Бот выбрал маршрут, заходящий следом в Вихрь');
}
if (!applyAgentCommand(result.decision.command)) {
  throw new Error('Выбранный маршрут не применился');
}
const moved = useGameStore.getState().units.find(item => item.id === unit.id)!;
const footprint = unitFootprint(moved, base.hexsonCenters);
if (
  footprint.hexsons.some(
    center => hexKey(center) === hexKey(vortexPosition),
  )
) {
  throw new Error('После хода след Огромной заходит в Вихрь');
}

console.log('OK: бот поворачивает Огромных и обходит Вихрь всем следом');
