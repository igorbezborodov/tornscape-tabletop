/**
 * Регрессия окна «в момент смерти»:
 * – приоритет принадлежит владельцу погибающей миниатюры, а не текущему
 *   игроку; бот-атакующий не должен закрывать окно раньше человека;
 * – бот может передать приоритет, после чего окно закрывает текущий игрок;
 * – «Неупокоение» проверяет союзную Пехоту [Живой] и трансформирует по
 *   шаблону «Возвратившийся Мод.1»;
 * – смерть вне Атаки тоже открывает окно, если карта может её спасти.
 */
import { useGameStore, godCardTargetCandidates } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { applyAgentCommand } from '../src/agent/legal';
import { AgentRunner } from '../src/agent/runner';
import type {
  GodCardInput,
  RosterUnitInput,
} from '../src/types/game';

const unit = (
  id: string,
  player: 'player1' | 'player2',
  options: { keywords?: string[]; size?: 'infantry' | 'big'; hp?: number } = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: options.size ?? 'infantry',
  maxHp: 6,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
  keywords: options.keywords ?? [],
});

const restlessness: GodCardInput = {
  slug: 'restlessness',
  name: 'Неупокоение',
  faithCost: 2,
  domains: ['death'],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText: 'В момент смерти Союзной Пехотной Миниатюры.',
  effectText:
    'Если Пехотный Союзник [Живой] должен умереть, он Трансформируется в Миниатюру Возвратившийся Мод.1.',
  imageUrl: null,
};

useGameStore.getState().startGameWithRosters(
  [
    unit('p1-ally', 'player1', { keywords: ['Живой'] }),
    unit('p1-other', 'player1'),
  ],
  [
    unit('p2-attacker', 'player2'),
    unit('p2-other', 'player2', { keywords: ['Живой'] }),
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const ally = base.units.find(item => item.name === 'p1-ally')!;
const otherAlly = base.units.find(item => item.name === 'p1-other')!;
const attacker = base.units.find(item => item.name === 'p2-attacker')!;
const enemy = base.units.find(item => item.name === 'p2-other')!;

const stateFor = (
  overrides: Record<string, unknown>,
): void => {
  useGameStore.setState({
    ...base,
    units: base.units.map(item => ({
      ...item,
      deployed: true,
      reserve: false,
      hp: 6,
      maxHp: 6,
      dead: false,
    })),
    setupStage: 'complete',
    phase: 'activation',
    turn: 1,
    currentPlayer: 'player2',
    activeUnitId: null,
    activation: null,
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    godHand: { player1: [], player2: [] },
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    faithMarkers: { player1: 0, player2: 0 },
    pendingStep11: null,
    pendingExternalDamage: null,
    pendingExternalDamageQueue: [],
    pendingAttack: null,
    pendingAttackStage: null,
    pendingAreaTargets: [],
    pendingGodCard: null,
    pendingGodCardPlayer: null,
    resolvingGodCardPlayer: null,
    godStack: [],
    godPriority: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
    ...overrides,
  } as never);
};

const dyingWindow = {
  attackerId: attacker.id,
  targetId: ally.id,
  kind: 'melee' as const,
  damageType: 'physical' as const,
  attackSuccesses: 1,
  dyingIds: [ally.id],
  godPlayer: 'player1' as const,
  godPassed: false,
};

// 1. Окно принадлежит человеку-защитнику, бот-атакующий не завершает его.
stateFor({
  units: base.units.map(item =>
    item.id === ally.id
      ? { ...item, deployed: true, hp: 0, dead: false }
      : { ...item, deployed: true, hp: 6, maxHp: 6, dead: false },
  ),
  godHand: { player1: [restlessness], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 2 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 2, player2: 0 },
  pendingStep11: dyingWindow,
  godPriority: 'player1',
});
const humanPrompt = promptFor(useGameStore.getState());
if (
  humanPrompt?.kind !== 'godCard' ||
  humanPrompt.player !== 'player1' ||
  humanPrompt.payload?.stage !== 'deathWindow'
) {
  throw new Error(
    `Окно смерти не принадлежит человеку: ${JSON.stringify(humanPrompt)}`,
  );
}
const botRunner = new AgentRunner({
  controllers: {
    player1: { kind: 'human' },
    player2: {
      kind: 'bot',
      difficulty: 'normal',
      profile: 'balanced',
      seed: 7,
    },
  },
  maxSteps: 20,
  reactions: false,
});
const botDecision = botRunner.step();
if (botDecision) {
  throw new Error(
    `Бот принял решение в окне человека: ${JSON.stringify(botDecision)}`,
  );
}
if (!useGameStore.getState().pendingStep11) {
  throw new Error('Бот закрыл окно смерти человека');
}

// Человек разыгрывает «Неупокоение»: трансформация по шаблону.
useGameStore.getState().prepareGodCard('restlessness');
if (!useGameStore.getState().pendingGodCard) {
  throw new Error(
    `«Неупокоение» недоступно: ${useGameStore.getState().godCardStatus('restlessness').reason}`,
  );
}
useGameStore.getState().playGodCard(ally.id);
useGameStore.getState().passGodPriority();
useGameStore.getState().passGodPriority();
let state = useGameStore.getState();
const returned = state.units.find(item => item.transformed);
if (
  !returned ||
  returned.name !== 'Возвратившийся Мод.1' ||
  returned.player !== 'player1' ||
  returned.hp !== 1 ||
  returned.maxHp !== 6 ||
  returned.movement !== 2 ||
  !returned.keywords?.includes('Нежить') ||
  returned.attackTiles?.[0]?.name !== 'Атака Зомби'
) {
  throw new Error(
    `Трансформация не использовала шаблон: ${JSON.stringify({
      name: returned?.name,
      hp: returned?.hp,
      maxHp: returned?.maxHp,
      movement: returned?.movement,
      keywords: returned?.keywords,
      attack: returned?.attackTiles?.[0]?.name,
    })}`,
  );
}
if (state.units.some(item => item.id === ally.id)) {
  throw new Error('Старая миниатюра осталась на поле после трансформации');
}
useGameStore.getState().finishStep11();
state = useGameStore.getState();
if (state.pendingStep11) {
  throw new Error('Окно смерти не закрылось после трансформации');
}
if (!state.units.find(item => item.id === returned.id)) {
  throw new Error('Возвратившийся исчез после закрытия окна');
}

// 2. Бот-владелец сам разыгрывает карту смерти: сначала выбирает цель,
// затем разрешает стек и только потом закрывает Шаг 11.
stateFor({
  units: base.units.map(item =>
    item.id === enemy.id
      ? { ...item, deployed: true, hp: 0, dead: false }
      : { ...item, deployed: true, hp: 6, maxHp: 6, dead: false },
  ),
  currentPlayer: 'player1',
  godHand: { player1: [], player2: [restlessness] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 2 },
  },
  faithMarkers: { player1: 0, player2: 2 },
  pendingStep11: {
    ...dyingWindow,
    targetId: enemy.id,
    dyingIds: [enemy.id],
    godPlayer: 'player2',
  },
  godPriority: 'player2',
});
const botDeathPrompt = promptFor(useGameStore.getState());
if (
  botDeathPrompt?.kind !== 'godCard' ||
  botDeathPrompt.player !== 'player2' ||
  botDeathPrompt.payload?.stage !== 'deathWindow'
) {
  throw new Error(
    `Окно смерти бота не открылось: ${JSON.stringify(botDeathPrompt)}`,
  );
}
if (
  !applyAgentCommand({
    type: 'promptOption',
    optionId: 'card:restlessness',
  })
) {
  throw new Error('Бот не смог подготовить «Неупокоение»');
}
state = useGameStore.getState();
if (state.pendingGodCard?.slug !== 'restlessness') {
  throw new Error('«Неупокоение» бота не ждёт выбора цели');
}
const targetPrompt = promptFor(state);
if (
  targetPrompt?.kind !== 'godCard' ||
  targetPrompt.payload?.stage !== 'chooseTarget'
) {
  throw new Error(
    `После подготовки карты бот не получил выбор цели: ${JSON.stringify(targetPrompt)}`,
  );
}
if (
  !applyAgentCommand({
    type: 'promptOption',
    optionId: `target:${enemy.id}`,
  })
) {
  throw new Error('Бот не смог выбрать цель «Неупокоения»');
}
if (useGameStore.getState().godStack.length !== 1) {
  throw new Error('«Неупокоение» бота не попало в стек');
}
if (!applyAgentCommand({ type: 'promptOption', optionId: 'pass' })) {
  throw new Error('Первый pass в стеке карты не применился');
}
if (!applyAgentCommand({ type: 'promptOption', optionId: 'pass' })) {
  throw new Error('Второй pass в стеке карты не применился');
}
state = useGameStore.getState();
const botReturned = state.units.find(item => item.transformed);
if (
  !botReturned ||
  botReturned.name !== 'Возвратившийся Мод.1' ||
  botReturned.player !== 'player2'
) {
  throw new Error('«Неупокоение» бота не трансформировало цель');
}
const finishAfterBot = promptFor(state);
if (
  finishAfterBot?.kind !== 'step11' ||
  finishAfterBot.player !== 'player1'
) {
  throw new Error(
    `После карты бота окно не у текущего игрока: ${JSON.stringify(finishAfterBot)}`,
  );
}
if (!applyAgentCommand({ type: 'promptOption', optionId: 'finish' })) {
  throw new Error('Шаг 11 после карты бота не завершился');
}
if (useGameStore.getState().pendingStep11) {
  throw new Error('Окно смерти бота не закрылось');
}

// 3. Бот-владелец приоритета передаёт его, и шаг 11 завершает текущий игрок.
stateFor({
  units: base.units.map(item =>
    item.id === enemy.id
      ? { ...item, deployed: true, hp: 0, dead: false }
      : item.id === otherAlly.id
        ? { ...item, deployed: true, hp: 6, maxHp: 6, dead: false }
        : { ...item, deployed: true, hp: 6, maxHp: 6, dead: false },
  ),
  currentPlayer: 'player1',
  godHand: { player1: [], player2: [restlessness] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 2 },
  },
  faithMarkers: { player1: 0, player2: 2 },
  pendingStep11: {
    ...dyingWindow,
    targetId: enemy.id,
    dyingIds: [enemy.id],
    godPlayer: 'player2',
  },
  godPriority: 'player2',
});
const botWindowPrompt = promptFor(useGameStore.getState());
if (
  botWindowPrompt?.kind !== 'godCard' ||
  botWindowPrompt.player !== 'player2'
) {
  throw new Error(
    `Окно бота не открылось: ${JSON.stringify(botWindowPrompt)}`,
  );
}
if (!applyAgentCommand({ type: 'promptOption', optionId: 'pass' })) {
  throw new Error('Команда pass в окне смерти не применилась');
}
state = useGameStore.getState();
if (!state.pendingStep11?.godPassed || state.godPriority !== null) {
  throw new Error(
    `Приоритет не передан: ${JSON.stringify({
      godPassed: state.pendingStep11?.godPassed,
      godPriority: state.godPriority,
    })}`,
  );
}
const finishPrompt = promptFor(useGameStore.getState());
if (finishPrompt?.kind !== 'step11' || finishPrompt.player !== 'player1') {
  throw new Error(
    `После передачи приоритета окно не у текущего игрока: ${JSON.stringify(finishPrompt)}`,
  );
}

// 3. Цель «Неупокоения» — только союзная Пехота [Живой].
stateFor({
  units: base.units.map(item =>
    item.id === otherAlly.id
      ? { ...item, deployed: true, hp: 0, dead: false, size: 'big' }
      : item.id === ally.id
        ? { ...item, deployed: true, hp: 0, dead: false }
        : item.id === enemy.id
          ? { ...item, deployed: true, hp: 0, dead: false }
          : { ...item, deployed: true, hp: 6, maxHp: 6, dead: false },
  ),
  godHand: { player1: [restlessness], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 2 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 2, player2: 0 },
  pendingStep11: {
    ...dyingWindow,
    targetId: otherAlly.id,
    dyingIds: [otherAlly.id, ally.id, enemy.id],
    godPlayer: 'player1',
  },
  godPriority: 'player1',
});
state = useGameStore.getState();
const candidates = godCardTargetCandidates(
  state,
  restlessness,
  'player1',
);
if (candidates.length !== 1 || candidates[0]?.id !== ally.id) {
  throw new Error(
    `Неверные цели «Неупокоения»: ${JSON.stringify(
      candidates.map(item => ({
        id: item.id,
        size: item.size,
        keywords: item.keywords,
      })),
    )}`,
  );
}
const bigOnlyState = {
  ...state,
  units: state.units.map(item =>
    item.id === otherAlly.id
      ? { ...item, hp: 0, dead: false }
      : item.id === ally.id
        ? { ...item, hp: 6, dead: false }
        : item,
  ),
  pendingStep11: {
    ...state.pendingStep11!,
    targetId: otherAlly.id,
    dyingIds: [otherAlly.id],
  },
};
useGameStore.setState(bigOnlyState);
state = useGameStore.getState();
if (godCardTargetCandidates(state, restlessness, 'player1').length !== 0) {
  throw new Error('«Неупокоение» предлагает непехотную цель');
}
if (state.godCardStatus('restlessness').allowed) {
  throw new Error('«Неупокоение» доступно без допустимой цели');
}

// 4. Смерть вне Атаки открывает окно и позволяет сыграть карту.
stateFor({
  units: base.units.map(item =>
    item.id === ally.id
      ? { ...item, deployed: true, hp: 1, maxHp: 6, dead: false }
      : { ...item, deployed: true, hp: 6, maxHp: 6, dead: false },
  ),
  currentPlayer: 'player2',
  godHand: { player1: [restlessness], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 2 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 2, player2: 0 },
  pendingExternalDamage: {
    sourceName: 'Тестовый урон',
    targetId: ally.id,
    targetName: ally.name,
    amount: 1,
    damageType: 'physical',
    attackDice: [],
    defenseDice: [],
    kind: 'fixed',
  },
});
useGameStore.getState().resolveExternalDamage(null);
state = useGameStore.getState();
const externallyDying = state.units.find(item => item.id === ally.id)!;
if (
  !state.pendingStep11?.external ||
  state.pendingStep11.godPlayer !== 'player1' ||
  externallyDying.hp > 0 ||
  externallyDying.dead
) {
  throw new Error(
    `Смерть вне Атаки не открыла окно: ${JSON.stringify({
      window: state.pendingStep11,
      hp: externallyDying.hp,
      dead: externallyDying.dead,
    })}`,
  );
}
const externalPrompt = promptFor(state);
if (
  externalPrompt?.kind !== 'godCard' ||
  externalPrompt.player !== 'player1'
) {
  throw new Error(
    `Внеатакующее окно не принадлежит владельцу: ${JSON.stringify(externalPrompt)}`,
  );
}
useGameStore.getState().prepareGodCard('restlessness');
useGameStore.getState().playGodCard(ally.id);
useGameStore.getState().passGodPriority();
useGameStore.getState().passGodPriority();
useGameStore.getState().finishStep11();
state = useGameStore.getState();
if (state.pendingStep11) {
  throw new Error('Внеатакующее окно смерти не закрылось');
}
const externalReturned = state.units.find(item => item.transformed);
if (
  !externalReturned ||
  externalReturned.name !== 'Возвратившийся Мод.1' ||
  externalReturned.player !== 'player1'
) {
  throw new Error('Внеатакующая смерть не трансформировалась');
}

// 5. Без подходящей карты смерть применяется сразу, без окна.
stateFor({
  units: base.units.map(item =>
    item.id === ally.id
      ? { ...item, deployed: true, hp: 1, maxHp: 6, dead: false }
      : { ...item, deployed: true, hp: 6, maxHp: 6, dead: false },
  ),
  godHand: { player1: [], player2: [] },
  pendingExternalDamage: {
    sourceName: 'Тестовый урон',
    targetId: ally.id,
    targetName: ally.name,
    amount: 1,
    damageType: 'physical',
    attackDice: [],
    defenseDice: [],
    kind: 'fixed',
  },
});
useGameStore.getState().resolveExternalDamage(null);
state = useGameStore.getState();
const plainDeath = state.units.find(item => item.id === ally.id)!;
if (state.pendingStep11 || !plainDeath.dead) {
  throw new Error(
    `Смерть без карты не применилась сразу: ${JSON.stringify({
      window: state.pendingStep11,
      hp: plainDeath.hp,
      dead: plainDeath.dead,
    })}`,
  );
}

console.log('death-window-human-bot-smoke: ok');
