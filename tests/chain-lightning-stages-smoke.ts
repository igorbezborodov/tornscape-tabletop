import assert from 'node:assert/strict';
/**
 * «Цепная Молния»: вторичные цели цепи проходят собственное пошаговое окно
 * атаки, а не разрешаются молча. Проверяем уменьшение пула на каждом звене,
 * выбор третьей цели при равной дальности, обрыв цепи при нулевом уроне
 * и учёт смерти первичной цели при выборе следующей.
 */
import { emptyStats } from '../src/lib/scenarios';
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

const chainCard: GodCardInput = {
  slug: 'chain_lightning',
  name: 'Цепная Молния',
  faithCost: 0,
  domains: ['torgvar'],
  tags: [],
  conditionText: '',
  effectText: '',
};

// Гексоны-центры: b (0,0) и c (3,-1) соседние, c и d (6,-2) соседние,
// b и d — на расстоянии 2 Гексонов (не соседи). a — союзник вдали.
const hexsonCenters = new Set(['0,0', '3,-1', '6,-2', '-6,2']);
const POSITIONS = {
  a: { q: -6, r: 2 },
  b: { q: 0, r: 0 },
  c: { q: 3, r: -1 },
  d: { q: 6, r: -2 },
};

const setup = (units: Unit[]) => {
  store.getState().resetGame();
  store.setState({
    units,
    phase: 'activation',
    setupStage: 'complete',
    currentPlayer: 'player1',
    activeUnitId: 'a',
    activation: {
      unitId: 'a',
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
    },
    terrain: new Map(),
    hexsonCenters,
    faithByDomain: {
      player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
      player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    },
    faithMarkers: { player1: 20, player2: 20 },
    godHand: { player1: [chainCard], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    pendingGodCard: chainCard,
    resolvingGodCardPlayer: 'player1',
    selectionStack: [],
    logs: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
    matchFinished: false,
  });
};

const attackDiceCount = (state: ReturnType<typeof store.getState>) =>
  state.pendingAttackStage?.attackDice.filter(die => die.type === 'attack')
    .length ?? -1;

/** Шагает текущее окно атаки, пока его цель не сменится или окно не закроется. */
const advanceUntilTargetChanges = (targetId: string) => {
  let guard = 0;
  while (
    store.getState().pendingAttackStage?.targetId === targetId &&
    guard < 48
  ) {
    store.getState().continueAttack(true);
    guard += 1;
  }
  if (store.getState().pendingAttackStage?.targetId === targetId) {
    throw new Error(`Пошаговое окно «${targetId}» не завершилось`);
  }
};

const hpOf = (state: ReturnType<typeof store.getState>, id: string) =>
  state.units.find(item => item.id === id)?.hp;

const baseUnits = (patch: { b?: Partial<Unit>; c?: Partial<Unit> } = {}) => [
  unit('a', 'player1', { name: 'Союзник', position: POSITIONS.a }),
  unit('b', 'player2', { name: 'Цель Первая', position: POSITIONS.b, ...patch.b }),
  unit('c', 'player2', { name: 'Цель Вторая', position: POSITIONS.c, ...patch.c }),
  unit('d', 'player2', { name: 'Цель Третья', position: POSITIONS.d }),
];

const originalRandom = Math.random;

try {
  // 1. Полная цепь из двух звеньев: каждое звено — своё окно атаки.
  Math.random = () => 0;
  setup(baseUnits());
  store.getState().playGodCard('b');
  let state = store.getState();
  assert.equal(state.pendingAttackStage?.role, 'god');
  assert.equal(state.pendingAttackStage?.targetId, 'b');
  assert.equal(attackDiceCount(state), 3, 'Первичная цель бросает 3 кубика Атаки');

  advanceUntilTargetChanges('b');
  state = store.getState();
  assert.equal(state.pendingAttackStage?.role, 'god');
  assert.equal(
    state.pendingAttackStage?.targetId,
    'c',
    'Второе звено цепи должно открыть интерфейс атаки',
  );
  assert.equal(attackDiceCount(state), 2, 'Второе звено бросает пул 3−1 = 2 кубика');
  assert.equal(state.pendingAttack?.targetName, 'Цель Вторая');
  assert.deepEqual(state.pendingGodAttack?.pendingChain, {
    step: 1,
    targetId: 'c',
  });
  assert.ok(
    state.logs.some(entry => entry.text.includes('цепь (1) — атака по «Цель Вторая»')),
    'Нет записи об открытии окна второго звена',
  );

  advanceUntilTargetChanges('c');
  state = store.getState();
  assert.equal(state.pendingAttackStage, null);
  assert.equal(state.pendingAbilityChoice?.id, 'chainTarget');
  assert.equal(state.pendingAbilityChoice?.payload?.godChainStep, 2);
  const thirdOptions = state.pendingAbilityChoice?.options.map(option => option.id) ?? [];
  assert.ok(
    thirdOptions.includes('b') && thirdOptions.includes('d'),
    'Третьей целью можно выбрать первую цель или дальнюю d',
  );

  store.getState().resolveAbilityChoice('d');
  state = store.getState();
  assert.equal(state.pendingAttackStage?.targetId, 'd');
  assert.equal(attackDiceCount(state), 1, 'Третье звено бросает пул 3−2 = 1 кубик');
  assert.equal(state.pendingAttack?.targetName, 'Цель Третья');

  advanceUntilTargetChanges('d');
  state = store.getState();
  assert.equal(state.pendingAttackStage, null);
  assert.equal(state.pendingAbilityChoice, null);
  assert.equal(state.pendingGodAttack, null, 'Карта должна завершиться после цепи');
  assert.equal(state.stats.player1.godCardsPlayed, 1);
  assert.equal(hpOf(state, 'b'), 4, 'Первичная цель: 6 урона');
  assert.equal(hpOf(state, 'c'), 6, 'Второе звено: 2 кубика × 2 урона');
  assert.equal(hpOf(state, 'd'), 8, 'Третье звено: 1 кубик × 2 урона');
  assert.equal(hpOf(state, 'a'), 10, 'Дальний союзник не задет');
  assert.ok(state.logs.some(entry => entry.text.includes('Цепь (1)')));
  assert.ok(state.logs.some(entry => entry.text.includes('Цепь (2)')));

  // 2. Нулевой урон по второму звену: окно открывается, но цепь обрывается.
  Math.random = () => 0;
  setup(
    baseUnits({
      c: { defensePool: { defense: 6, agility: 0 } },
    }),
  );
  store.getState().playGodCard('b');
  advanceUntilTargetChanges('b');
  state = store.getState();
  assert.equal(
    state.pendingAttackStage?.targetId,
    'c',
    'Окно второго звена должно открыться до броска Защиты',
  );
  advanceUntilTargetChanges('c');
  state = store.getState();
  assert.equal(state.pendingAttackStage, null);
  assert.equal(state.pendingAbilityChoice, null, 'При обрыве цепи третья цель не выбирается');
  assert.equal(state.pendingGodAttack, null);
  assert.equal(hpOf(state, 'b'), 4);
  assert.equal(hpOf(state, 'c'), 10, 'Защита 6 гасит оба кубика Атаки');
  assert.equal(hpOf(state, 'd'), 10, 'Цепь оборвалась до третьей цели');

  // 3. Погибшая первичная цель не предлагается третьим звеном.
  Math.random = () => 0;
  setup(baseUnits({ b: { hp: 2 } }));
  store.getState().playGodCard('b');
  advanceUntilTargetChanges('b');
  state = store.getState();
  assert.equal(state.pendingAttackStage?.targetId, 'c');
  advanceUntilTargetChanges('c');
  state = store.getState();
  assert.equal(state.pendingAbilityChoice, null);
  assert.equal(
    state.pendingAttackStage?.targetId,
    'd',
    'После гибели первой цели единственный кандидат — d',
  );
  advanceUntilTargetChanges('d');
  state = store.getState();
  assert.equal(state.pendingGodAttack, null);
  assert.equal(hpOf(state, 'b'), 0);
  assert.equal(hpOf(state, 'c'), 6);
  assert.equal(hpOf(state, 'd'), 8);

  // 4. Нет соседней цели — цепь не открывает лишних окон.
  Math.random = () => 0;
  setup([
    unit('a', 'player1', { name: 'Союзник', position: POSITIONS.a }),
    unit('b', 'player2', { name: 'Цель Первая', position: POSITIONS.b }),
    unit('d', 'player2', { name: 'Цель Третья', position: POSITIONS.d }),
  ]);
  store.getState().playGodCard('b');
  advanceUntilTargetChanges('b');
  state = store.getState();
  assert.equal(state.pendingAttackStage, null);
  assert.equal(state.pendingGodAttack, null, 'Без соседей карта завершается сразу');
  assert.equal(hpOf(state, 'b'), 4);
  assert.equal(hpOf(state, 'd'), 10);
} finally {
  Math.random = originalRandom;
}

console.log('chain-lightning-stages-smoke: ok');
