/**
 * «Молния» во время окна Карт Богов и спасение «Сывороткой Не-Жизни».
 *
 * Атака Карты Бога, начатая из открытого окна, должна проходить этапы,
 * а провал спасения не должен предлагать недоступные «Не-Жизнь»/сыворотку:
 * иначе окно и атака блокируют друг друга, и партия зависает.
 */
import { emptyStats } from '../src/lib/scenarios';
import { promptFor } from '../src/agent/prompts';
import { AgentRunner } from '../src/agent/runner';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, Unit } from '../src/types/game';

const store = useGameStore;

const unit = (
  id: string,
  player: 'player1' | 'player2',
  extra: Partial<Unit> = {},
): Unit => ({
  id,
  name: id,
  player,
  faction: 't',
  imageUrl: null,
  position: { q: 0, r: 0 },
  orientation: 0,
  size: 'infantry',
  keywords: ['Живой'],
  hp: 10,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  isLeader: false,
  points: 10,
  timeMarkers: 2,
  activated: false,
  reactivations: 0,
  stateMarkers: [],
  statuses: [],
  concentration: 0,
  defenseBonus: 0,
  slowPenalty: 0,
  freeAttacksUsed: [],
  dead: false,
  deployed: true,
  reserve: false,
  ...extra,
});

const lightning: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 0,
  domains: ['torgvar'],
  tags: [],
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: '',
};

const setup = (
  targetExtra: Partial<Unit>,
  options: { window: boolean; activeTarget: boolean },
) => {
  store.getState().resetGame();
  const active = options.activeTarget
    ? unit('b', 'player2', { hp: 1, maxHp: 5, ...targetExtra })
    : unit('b', 'player2', { hp: 1, maxHp: 5, ...targetExtra });
  store.setState({
    units: [unit('a', 'player1'), active],
    phase: 'activation',
    setupStage: 'complete',
    currentPlayer: options.activeTarget ? 'player2' : 'player1',
    activeUnitId: options.activeTarget ? 'b' : 'a',
    activation: {
      unitId: options.activeTarget ? 'b' : 'a',
      owner: options.activeTarget ? 'player2' : 'player1',
      controller: options.activeTarget ? 'player2' : 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      counterOptions: [],
      pendingCounters: [],
      startPosition: { q: 0, r: 0 },
    },
    terrain: new Map(),
    hexsonCenters: new Set(['0,0']),
    faithByDomain: {
      player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
      player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    },
    faithMarkers: { player1: 20, player2: 20 },
    // Карта уже изъята из руки: она ожидает выбора цели.
    godHand: { player1: [], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    godReactionWindow: options.window
      ? {
          player: 'player1',
          timing: 'activationStart',
          title: 'Начало Активации «b»: можно разыграть Карту Бога',
          key: 'start:1:b:0',
        }
      : null,
    godPriority: options.window ? 'player1' : null,
    pendingGodCard: lightning,
    resolvingGodCardPlayer: 'player1',
    selectionStack: [],
    logs: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
    matchFinished: false,
    pendingFreeAttackPlan: null,
    pendingFreeAttackSequence: null,
    pendingGroupAttack: null,
    pendingGodAttack: null,
    pendingAttackStage: null,
    pendingAttack: null,
    pendingStep11: null,
  });
};

const completeGodAttack = () => {
  let guard = 0;
  while (store.getState().pendingAttackStage && guard < 24) {
    store.getState().continueAttack(true);
    guard += 1;
  }
  if (store.getState().pendingAttackStage) {
    throw new Error('Атака Карты Бога не завершилась');
  }
};

// 1. «Молния» из окна начала Активации: атака проходит этапы, сыворотка
// спасает цель, после карты остаётся только окно с «Пропустить».
{
  setup(
    {
      abilities: [{ name: 'СЫВОРОТКА НЕ-ЖИЗНИ', text: '' }],
    },
    { window: true, activeTarget: true },
  );
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    store.getState().playGodCard('b');
    let stage = store.getState().pendingAttackStage;
    if (!stage || stage.role !== 'god' || stage.phase !== 'attackAgility') {
      throw new Error('Атака Карты Бога не началась');
    }
    let prompt = promptFor(store.getState());
    if (prompt?.kind !== 'attackStage' || prompt.player !== 'player1') {
      throw new Error(
        `Атака Карты Бога скрыта окном карты: ${prompt?.kind}/${prompt?.player}`,
      );
    }
    store.getState().continueAttack(true);
    store.getState().continueAttack(true);
    stage = store.getState().pendingAttackStage;
    if (stage?.phase !== 'defenderReroll') {
      throw new Error(`Ожидались перебросы защищающегося: ${stage?.phase}`);
    }
    prompt = promptFor(store.getState());
    if (prompt?.kind !== 'attackStage' || prompt.player !== 'player2') {
      throw new Error(
        `Защиту должен отыгрывать бот, а окно принадлежит ${prompt?.player}`,
      );
    }
    // Бот сам проходит свои этапы защиты; человеку остаётся атака.
    const defenseRunner = new AgentRunner({
      controllers: {
        player1: { kind: 'human' },
        player2: {
          kind: 'bot',
          profile: 'balanced',
          difficulty: 'hard',
          seed: 1,
        },
      },
    });
    let guard = 0;
    while (
      store.getState().pendingAttackStage &&
      promptFor(store.getState())?.player === 'player2' &&
      guard < 8
    ) {
      defenseRunner.step();
      guard += 1;
    }
    stage = store.getState().pendingAttackStage;
    if (stage?.phase !== 'attackerDefenseReroll') {
      throw new Error(
        `Бот не завершил свои этапы защиты: ${stage?.phase}`,
      );
    }
    prompt = promptFor(store.getState());
    if (prompt?.kind !== 'attackStage' || prompt.player !== 'player1') {
      throw new Error(
        `После защиты окно не вернулось атакующему: ${prompt?.kind}/${prompt?.player}`,
      );
    }
    completeGodAttack();
  } finally {
    Math.random = originalRandom;
  }
  const state = store.getState();
  const target = state.units.find(item => item.id === 'b')!;
  if (target.hp !== 1 || target.dead) {
    throw new Error('Сыворотка не оставила цель с 1 Жизнью');
  }
  if (target.stateMarkers.includes('stunned')) {
    throw new Error('Оглушение не сработало и осталось на миниатюре');
  }
  if (target.timeMarkers !== 1) {
    throw new Error(
      `Оглушение не отняло Маркер Времени: осталось ${target.timeMarkers}`,
    );
  }
  if (state.pendingGodAttack || state.pendingGodCard) {
    throw new Error('Карта Бога осталась в незавершённом состоянии');
  }
  if (state.pendingAttack || state.pendingAttackStage) {
    throw new Error('Временное окно атаки Карты Бога не закрылось');
  }
  const prompt = promptFor(state);
  if (prompt?.kind !== 'godCard' || prompt.player !== 'player1') {
    throw new Error(
      `После карты ожидалось окно Карт Богов, получено ${prompt?.kind}/${prompt?.player}`,
    );
  }
  if (!prompt.options.some(option => option.id === 'pass')) {
    throw new Error('В окне после карты нет «Пропустить окно»');
  }
  store.getState().passGodReactionWindow();
  const afterPass = promptFor(store.getState());
  if (afterPass?.kind !== 'actionSelect' || afterPass.player !== 'player2') {
    throw new Error(
      `После окна Активация бота не продолжилась: ${afterPass?.kind}/${afterPass?.player}`,
    );
  }
}

// 2. Провал сыворотки: в окне есть только реальный сброс «Усиленной
// Сыворотки» и смерть; бот не выбирает недоступную «Не-Жизнь».
{
  setup(
    {
      abilities: [{ name: 'СЫВОРОТКА НЕ-ЖИЗНИ', text: '' }],
      equipment: [
        {
          slug: 'improved_serum',
          name: 'Усиленная Сыворотка',
          points: 5,
          discarded: false,
        },
      ],
    },
    { window: false, activeTarget: false },
  );
  const originalRandom = Math.random;
  Math.random = () => 0.2;
  try {
    store.getState().playGodCard('b');
    completeGodAttack();
  } finally {
    Math.random = originalRandom;
  }
  let state = store.getState();
  let target = state.units.find(item => item.id === 'b')!;
  if (target.pendingDeathSave?.ability !== 'serum') {
    throw new Error('Провал сыворотки не открыл окно спасения');
  }
  const prompt = promptFor(state);
  const optionIds = prompt?.options.map(option => option.id) ?? [];
  if (prompt?.kind !== 'deathSave' || prompt.player !== 'player2') {
    throw new Error(
      `Окно спасения не принадлежит боту: ${prompt?.kind}/${prompt?.player}`,
    );
  }
  if (optionIds.includes('unlife')) {
    throw new Error('В окне спасения предложена «Не-Жизнь» без карты и Веры');
  }
  if (!optionIds.includes('serum')) {
    throw new Error('В окне спасения нет доступной «Усиленной Сыворотки»');
  }
  const runner = new AgentRunner({
    controllers: {
      player1: { kind: 'human' },
      player2: {
        kind: 'bot',
        profile: 'balanced',
        difficulty: 'hard',
        seed: 1,
      },
    },
  });
  const decision = runner.step();
  state = store.getState();
  target = state.units.find(item => item.id === 'b')!;
  if (decision?.command.type !== 'promptOption' || decision.command.optionId !== 'serum') {
    throw new Error(
      `Бот выбрал недоступное спасение: ${JSON.stringify(decision?.command)}`,
    );
  }
  if (target.hp !== 1 || target.pendingDeathSave || target.dead) {
    throw new Error('Сброс «Усиленной Сыворотки» не спас миниатюру');
  }
}

console.log('lightning-serum-window-smoke: ok');
