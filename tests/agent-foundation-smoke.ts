import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { makeSelectionRequest } from '../src/lib/selection';
import { useGameStore } from '../src/store/gameStore';
import { legalCommandsFor, applyAgentCommand } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { promptFor } from '../src/agent/prompts';
import { useAgentConfigStore } from '../src/agent/configStore';
import type { GodCardInput } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Агент ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const card = (slug: string, name: string): GodCardInput => ({
  slug,
  name,
  faithCost: 1,
  tags: [],
});

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;

let prompt = promptFor(base);
if (!prompt || prompt.kind !== 'setupInitiative') {
  throw new Error(`Ожидался prompt подготовки, получено ${prompt?.kind}`);
}
const setupCommands = legalCommandsFor(base, prompt.player);
if (!setupCommands.some(command => command.type === 'promptOption')) {
  throw new Error('Для подготовки не сгенерирована команда броска');
}
applyAgentCommand({ type: 'promptOption', optionId: 'roll' });
{
  const state = store.getState();
  const next = promptFor(state);
  if (state.setupStage !== 'attacker' || next?.kind !== 'setupAttacker') {
    throw new Error('Команда броска инициативы не перевела подготовку к выбору Атакующего');
  }
  if (legalCommandsFor(state, next.player).length !== 2) {
    throw new Error('Для выбора Атакующего ожидались две команды');
  }
}

const p1Card = card('test-p1', 'Тайная карта Игрока 1');
const p2Card = card('test-p2', 'Тайная карта Игрока 2');
store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  units: base.units.map(unit =>
    unit.id === p1.id
      ? { ...unit, deployed: true, reserve: false, position: base.grid[0]!, hp: 10, maxHp: 10 }
      : unit.id === p2.id
        ? { ...unit, deployed: true, reserve: false, position: base.grid[base.grid.length - 1]!, hp: 10, maxHp: 10 }
        : unit,
  ),
  godHand: { player1: [p1Card], player2: [p2Card] },
  terrain: new Map(),
  whirlwinds: [],
  selectionStack: [],
  pendingAttackStage: null,
  pendingStep11: null,
  pendingInitiativeChoice: null,
  pendingActionRoll: null,
  pendingFaithChoices: [],
  activeUnitId: null,
  activation: null,
  matchFinished: false,
});

let state = store.getState();
prompt = promptFor(state);
if (prompt?.kind !== 'activationSelect' || prompt.player !== 'player1') {
  throw new Error('Не определено окно выбора миниатюры для Активации');
}
const activationCommands = legalCommandsFor(state, 'player1');
if (
  !activationCommands.some(
    command => command.type === 'beginActivation' && command.unitId === p1.id,
  )
) {
  throw new Error('Нет команды Активации доступной миниатюры');
}
if (legalCommandsFor(state, 'player2').length !== 0) {
  throw new Error('Команды сгенерированы для игрока, который сейчас не ходит');
}

const observation = observationFor(state, 'player1');
if (observation.ownHand.length !== 1 || observation.ownHand[0]?.slug !== p1Card.slug) {
  throw new Error('В наблюдение не попала только своя рука');
}
if (JSON.stringify(observation).includes(p2Card.name)) {
  throw new Error('В наблюдение попала карта противника');
}
if ('godHand' in observation) {
  throw new Error('Наблюдение содержит общий godHand');
}

store.getState().beginActivation(p1.id);
state = store.getState();
prompt = promptFor(state);
if (prompt?.kind !== 'actionSelect') {
  throw new Error(`После начала Активации ожидался выбор Действия, получено ${prompt?.kind}`);
}
if (
  !legalCommandsFor(state, 'player1').some(
    command => command.type === 'selectAction' || command.type === 'finishActivation',
  )
) {
  throw new Error('Для Активации не сгенерированы команды Действий');
}

// Окно пошаговой атаки.
store.setState({
  ...state,
  pendingAttackStage: {
    attackerId: p1.id,
    targetId: p2.id,
    phase: 'attackerReroll',
    attackDice: [],
    steps: [],
    ctx: {},
    staged: {},
  } as never,
});
state = store.getState();
prompt = promptFor(state);
if (prompt?.kind !== 'attackStage' || prompt.player !== 'player1') {
  throw new Error('Не определено окно этапа атаки');
}
if (
  !legalCommandsFor(state, 'player1').some(
    command => command.type === 'promptOption' && command.optionId === 'continue',
  )
) {
  throw new Error('Нет команды продолжения атаки');
}

// Общий стек выборов: Карта Бога просит Гекс.
store.setState({
  ...state,
  pendingAttackStage: null,
  pendingAttack: null,
  selectionStack: [
    makeSelectionRequest({
      kind: 'hex',
      title: 'Выберите Гекс',
      required: true,
      options: [{ id: '0,0', label: '0,0' }],
      payload: { purpose: 'godHex', player: 'player1' },
    }),
  ],
});
state = store.getState();
prompt = promptFor(state);
if (prompt?.kind !== 'selection' || prompt.player !== 'player1') {
  throw new Error('Не определено окно общего выбора');
}
if (
  !legalCommandsFor(state, 'player1').some(
    command => command.type === 'promptOption' && command.optionId === '0,0',
  )
) {
  throw new Error('Нет команды выбора Гекса');
}

// Окно Карт Богов.
store.setState({
  ...state,
  selectionStack: [],
  pendingGodCard: null,
  godStack: [{ id: 'g1', card: p2Card, player: 'player2' }],
  godPriority: 'player2',
  godHand: { player1: [p1Card], player2: [p2Card] },
});
state = store.getState();
prompt = promptFor(state);
if (prompt?.kind !== 'godCard' || prompt.player !== 'player2') {
  throw new Error('Не определено окно Карт Богов');
}
const godCommands = legalCommandsFor(state, 'player2');
if (
  !godCommands.some(
    command => command.type === 'promptOption' && command.optionId === 'pass',
  )
) {
  throw new Error('Нет команды передачи приоритета Карт Богов');
}

// Фаза V: выбор Вихря.
store.setState({
  ...state,
  godStack: [],
  godPriority: null,
  phase: 'whirlwindMovement',
  activeUnitId: null,
  activation: null,
  whirlwindMovement: {
    activePlayer: 'player2',
    remainingIds: ['w1'],
    selectedId: null,
    pending: null,
  },
});
state = store.getState();
prompt = promptFor(state);
if (prompt?.kind !== 'whirlwindMovement' || prompt.player !== 'player2') {
  throw new Error('Не определено окно Фазы V');
}
if (
  !legalCommandsFor(state, 'player2').some(
    command => command.type === 'selectWhirlwind' && command.whirlwindId === 'w1',
  )
) {
  throw new Error('Нет команды выбора Вихря');
}

// Настройка контроллеров с экрана сборки.
const config = useAgentConfigStore.getState();
config.setBot('player1', true, 5);
config.setSeed('player1', 9);
const configured = useAgentConfigStore.getState().controllers.player1;
if (
  configured.kind !== 'bot' ||
  configured.seed !== 9 ||
  useAgentConfigStore.getState().controllers.player2.kind !== 'human'
) {
  throw new Error('Контроллеры игроков не сохраняются в общем сторе');
}
config.resetControllers();
if (
  useAgentConfigStore.getState().controllers.player1.kind !== 'human'
) {
  throw new Error('Сброс контроллеров не вернул человека');
}

console.log('OK: контракты агента, наблюдение и окна ввода');
