/**
 * Бот должен подобрать подходящий котёл Брумгаров и использовать его,
 * когда эффект действительно нужен.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor, applyAgentCommand } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import type { Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 2; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${tag === 'p1' ? 'Брумгар' : 'Враг'} ${index}`,
      points: 50,
      limit: 2,
      weight: 0,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
      health: 10,
      defenseDice: 0,
      moveStep: 3,
      size: 'infantry',
    });
  }
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.filter(unit => unit.player === 'player1');
const p2 = base.units.filter(unit => unit.player === 'player2');
if (p1.length < 2 || p2.length < 1) throw new Error('Нужны две миниатюры игрока');
const [carrier, other, enemy] = [p1[0]!, p1[1]!, p2[0]!];
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(
      whirlwind => hexKey(whirlwind.position) === hexKey(hex),
    ),
);
if (plainHexes.length < 8) throw new Error('Не найдены свободные гексы');
const [hex0, hex1, hex2, hex3] = plainHexes;
const boiler: Unit = {
  ...carrier,
  id: 'boiler-soup',
  slug: 'boiler-soup',
  name: 'Котёл Суп',
  isItem: true,
  deployed: true,
  reserve: false,
  position: hex1!,
  hp: 1,
  maxHp: 1,
  points: 0,
  keywords: ['Брумгар'],
  abilities: [],
  attackTiles: [],
  temporaryActionTiles: [],
  boundToUnitId: undefined,
};
const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  statuses: [],
  stateMarkers: [],
  temporaryActionTiles: [],
  boundToUnitId: undefined,
  keywords: ['Брумгар'],
  attackTiles: [],
});
const clearPending = {
  pendingInitiativeChoice: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingActionRoll: null,
  pendingAbilityChoice: null,
  pendingOfficerActivation: null,
  pendingMulLink: null,
  pendingWhirlwindDomain: null,
  pendingFaithAction: null,
  pendingSealFaith: null,
  pendingPotion: null,
  pendingLifeConduit: null,
  pendingDeathConduit: null,
  pendingForetell: null,
  pendingSpoilage: null,
  pendingFeast: null,
  pendingTakeItem: null,
  pendingRampageCancel: null,
  pendingBellyEmptying: null,
  pendingSurface: null,
  pendingFaithChoices: [],
  selectionStack: [],
  godStack: [],
  godReactionWindow: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  matchFinished: false,
};
const setState = (overrides: Record<string, unknown>) => {
  store.setState({
    ...base,
    ...clearPending,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    ...overrides,
  } as never);
};
const choose = (seed = 11) => {
  const state = store.getState();
  const prompt = promptFor(state);
  if (!prompt) throw new Error('Нет окна для бота');
  const commands = legalCommandsFor(state, prompt.player);
  if (commands.length === 0) throw new Error('Нет команд для бота');
  const decision = createHeuristicPolicy(seed)({
    state,
    observation: observationFor(state, prompt.player),
    commands,
    prompt,
  });
  if (!decision) throw new Error('Бот не принял решение');
  return { state, prompt, commands, decision };
};

/** 1. Раненый Брумгар подбирает суп и затем использует котёл. */
setState({
  units: [
    { ...clean(carrier, hex0!), hp: 4, statuses: [], timeMarkers: 2 },
    clean(other, hex3!),
    clean(enemy, hex3!),
    boiler,
  ],
  activeUnitId: carrier.id,
  activation: {
    unitId: carrier.id,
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
    startPosition: hex0!,
  },
});
const beforePickup = store.getState().units;
store.setState({ units: beforePickup.map(u => u.id === carrier.id ? { ...u, keywords: [] } : u) });
const outsider = choose();
if (!outsider.commands.some(c => c.type === 'selectAction' && c.actionId === 'takeItem')) {
  throw new Error('В проверке должен быть доступен котёл');
}
if (outsider.decision.command.type === 'selectAction' && outsider.decision.command.actionId === 'takeItem') {
  throw new Error('Не начинать подбор котла, который бот тут же отменит');
}
store.setState({ units: beforePickup });
let result = choose();
if (
  result.decision.command.type !== 'selectAction' ||
  result.decision.command.actionId !== 'takeItem'
) {
  throw new Error(
    `Бот не выбрал «Взять предмет» для супа: ${JSON.stringify(result.decision.command)}`,
  );
}
if (!applyAgentCommand(result.decision.command)) {
  throw new Error('«Взять предмет» не применился');
}
result = choose();
if (result.decision.command.type !== 'promptOption') {
  throw new Error(
    `Бот не выбрал котёл: ${JSON.stringify(result.decision.command)}`,
  );
}
if (result.decision.command.optionId !== 'resolve') {
  if (result.decision.command.optionId !== `item:${boiler.id}`) {
    throw new Error(
      `Бот выбрал не тот предмет: ${JSON.stringify(result.decision.command)}`,
    );
  }
  if (!applyAgentCommand(result.decision.command)) {
    throw new Error('Выбор котла не применился');
  }
  result = choose();
  if (
    result.decision.command.type !== 'promptOption' ||
    result.decision.command.optionId !== 'resolve'
  ) {
    throw new Error(
      `Бот не подтвердил взятие котла: ${JSON.stringify(result.decision.command)}`,
    );
  }
}
if (!applyAgentCommand(result.decision.command)) {
  throw new Error('Подтверждение взятия котла не применилось');
}
const carried = useGameStore.getState();
const carrierAfter = carried.units.find(unit => unit.id === carrier.id)!;
const boilerAfter = carried.units.find(unit => unit.id === boiler.id)!;
if (boilerAfter.boundToUnitId !== carrier.id) {
  throw new Error('Котёл не привязан к выбранному Брумгару');
}
if (
  !(carrierAfter.temporaryActionTiles ?? []).some(tile =>
    tile.id.startsWith('item-boiler:soup:'),
  )
) {
  throw new Error('Брумгар не получил действие «Опустошить котёл»');
}
result = choose();
if (
  result.decision.command.type !== 'selectAction' ||
  !result.decision.command.actionId.startsWith('item-boiler:soup:')
) {
  throw new Error(
    `Бот не использовал суп у раненого Брумгара: ${JSON.stringify(result.decision.command)}`,
  );
}
if (!applyAgentCommand(result.decision.command)) {
  throw new Error('Использование супа не применилось');
}
const used = useGameStore.getState();
const carrierUsed = used.units.find(unit => unit.id === carrier.id)!;
if (!carrierUsed.statuses.includes('rampage') || carrierUsed.hp <= 4) {
  throw new Error(
    `Суп не дал Разгул/лечение: hp=${carrierUsed.hp}, statuses=${carrierUsed.statuses}`,
  );
}

/** 2. Полному Брумгару без угрозы суп не нужен. */
const fullCarrier = {
  ...carrierAfter,
  hp: 10,
  statuses: ['rampage' as const],
};
const carriedBoiler = {
  ...boilerAfter,
  boundToUnitId: carrier.id,
};
store.setState(state => ({
  ...state,
  units: [
    fullCarrier,
    ...state.units.filter(
      unit => unit.id !== carrier.id && unit.id !== boiler.id,
    ),
    carriedBoiler,
  ],
  activation: {
    ...state.activation!,
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    targetIds: [],
  },
}));
result = choose();
if (
  result.decision.command.type === 'selectAction' &&
  result.decision.command.actionId.startsWith('item-boiler:soup:')
) {
  throw new Error('Бот использовал суп без необходимости');
}

/** 3. Для выбора носителя котла используется ближайший Брумгар. */
const nearBoiler = {
  ...clean(other, hex0!),
  hp: 4,
  statuses: [],
};
const farCarrier = {
  ...clean(carrier, hex3!),
  hp: 10,
  statuses: [],
};
const freeBoiler = {
  ...boiler,
  boundToUnitId: undefined,
  position: hex1!,
};
setState({
  units: [
    farCarrier,
    nearBoiler,
    clean(enemy, hex3!),
    freeBoiler,
  ],
  activeUnitId: null,
  activation: null,
});
result = choose();
if (
  result.decision.command.type !== 'beginActivation' ||
  result.decision.command.unitId !== nearBoiler.id
) {
  throw new Error(
    `Бот не выбрал ближайшего Брумгара для котла: ${JSON.stringify(result.decision.command)}`,
  );
}

console.log('agent-boiler-smoke: ok');
