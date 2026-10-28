import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { AgentRunner } from '../src/agent/runner';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Боец ${tag}`,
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

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'bot', difficulty: 'normal', profile: 'balanced', seed: 1 },
    player2: { kind: 'bot', difficulty: 'normal', profile: 'balanced', seed: 2 },
  },
  maxSteps: 100,
});

// Пропускаем подготовку и расстановку, затем проверяем окно Активации.
runner.run(200);

// Все миниатюры Игрока 1 уже активированы: окно выбора не должно
// оставлять бота без команды — он обязан завершить Активацию.
store.setState(state => ({
  phase: 'activation',
  currentPlayer: 'player1',
  activation: null,
  activeUnitId: null,
  matchFinished: false,
  score: null,
  setupStage: 'complete',
  ethereal: emptyEtherealState(),
  selectionStack: [],
  pendingActionRoll: null,
  pendingWhirlwindDomain: null,
  pendingAttackStage: null,
  pendingStep11: null,
  units: state.units.map(unit => ({
    ...unit,
    dead: false,
    hp: unit.maxHp,
    ...(unit.player === 'player1'
      ? { activated: true, reactivations: 1 }
      : {}),
  })),
}));
const skip = runner.step();
if (skip?.command.type !== 'advancePhase') {
  throw new Error('Бот не завершил Активацию без доступных миниатюр');
}
if (store.getState().phase !== 'whirlwindMovement') {
  throw new Error('Фаза не перешла к движению Вихрей');
}

// Если есть неактивированная миниатюра, бот должен начать её Активацию.
store.setState(state => ({
  phase: 'activation',
  currentPlayer: 'player1',
  activation: null,
  activeUnitId: null,
  matchFinished: false,
  score: null,
  setupStage: 'complete',
  ethereal: emptyEtherealState(),
  selectionStack: [],
  pendingActionRoll: null,
  pendingWhirlwindDomain: null,
  pendingAttackStage: null,
  pendingStep11: null,
  units: state.units.map(unit => ({
    ...unit,
    dead: false,
    hp: unit.maxHp,
    ...(unit.player === 'player1'
      ? { activated: false, reactivations: 0 }
      : {}),
  })),
}));
const activate = runner.step();
if (activate?.command.type !== 'beginActivation') {
  throw new Error('Бот не выбрал доступную миниатюру для Активации');
}
if (!store.getState().activation) {
  throw new Error('Активация не началась после решения бота');
}

console.log('OK: бот не застревает на выборе миниатюры');
