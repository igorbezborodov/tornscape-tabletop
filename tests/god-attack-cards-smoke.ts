/**
 * Атакующие Карты Богов с кубиками должны бросать свой пул Атаки,
 * давать цели Бросок Защиты, наносить урон по значению карты и не давать
 * атакующему Веру за критические успехи.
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

const card = (slug: string, name: string): GodCardInput => ({
  slug,
  name,
  faithCost: 0,
  domains: ['torgvar'],
  tags: [],
  conditionText: '',
  effectText: '',
});

const setup = (units: Unit[], god: GodCardInput) => {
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
    hexsonCenters: new Set(['0,0']),
    faithByDomain: {
      player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
      player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    },
    faithMarkers: { player1: 20, player2: 20 },
    godHand: { player1: [god], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    pendingGodCard: god,
    resolvingGodCardPlayer: 'player1',
    selectionStack: [],
    logs: [],
    stats: { player1: emptyStats(), player2: emptyStats() },
    matchFinished: false,
  });
};

const completeGodAttack = () => {
  let guard = 0;
  while (store.getState().pendingAttackStage && guard < 24) {
    store.getState().continueAttack(true);
    guard += 1;
  }
  if (store.getState().pendingAttackStage) {
    throw new Error('Пошаговая атака Карты Бога не завершилась');
  }
};

const resolve = (god: GodCardInput, units: Unit[], targetId?: string) => {
  setup(units, god);
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    store.getState().playGodCard(targetId);
    completeGodAttack();
  } finally {
    Math.random = originalRandom;
  }
  return store.getState();
};

const expectHp = (state: ReturnType<typeof store.getState>, id: string, hp: number) => {
  const target = state.units.find(item => item.id === id);
  if (!target || target.hp !== hp) {
    throw new Error(`${id}: ожидалось ${hp} Жизней, получено ${target?.hp ?? '—'}`);
  }
};

const expectAttackerFaithUnchanged = (state: ReturnType<typeof store.getState>) => {
  if (state.faithMarkers.player1 !== 20) {
    throw new Error(
      `Атакующий получил Веру за Карту Бога: ${state.faithMarkers.player1}`,
    );
  }
  const pools = state.faithByDomain.player1;
  if (
    pools.torgvar !== 5 ||
    pools.otraaks !== 5 ||
    pools.rouna !== 5 ||
    pools.noktiis !== 5
  ) {
    throw new Error(`Изменился домен атакующего: ${JSON.stringify(pools)}`);
  }
};

// Одиночные атаки: проверяем пул кубиков, урон и маркер «до атаки».
{
  const state = resolve(
    card('lightning', 'Молния'),
    [unit('a', 'player1'), unit('b', 'player2')],
    'b',
  );
  expectHp(state, 'b', 9);
  if (!state.units.find(item => item.id === 'b')!.stateMarkers.includes('stunned')) {
    throw new Error('«Молния» не наложила Оглушение');
  }
  expectAttackerFaithUnchanged(state);
}
{
  const state = resolve(
    card('thorn', 'Колючка'),
    [unit('a', 'player1'), unit('b', 'player2')],
    'b',
  );
  expectHp(state, 'b', 8);
  if (!state.units.find(item => item.id === 'b')!.stateMarkers.includes('poisoned')) {
    throw new Error('«Колючка» не наложила Отравление');
  }
  expectAttackerFaithUnchanged(state);
}
{
  const state = resolve(
    card('blades_of_flame', 'Клинки Пламени'),
    [unit('a', 'player1'), unit('b', 'player2')],
    'b',
  );
  expectHp(state, 'b', 5);
  if (!state.units.find(item => item.id === 'b')!.stateMarkers.includes('burning')) {
    throw new Error('«Клинки Пламени» не наложили Горение');
  }
  expectAttackerFaithUnchanged(state);
}
{
  const state = resolve(
    card('blackthorn_embrace', 'Объятия Терновника'),
    [
      unit('a', 'player1', { hp: 5, maxHp: 10 }),
      unit('b', 'player2'),
    ],
    'b',
  );
  expectHp(state, 'b', 4);
  expectHp(state, 'a', 10);
  expectAttackerFaithUnchanged(state);
}
{
  const state = resolve(
    card('searing_beam', 'Опаляющий Луч'),
    [unit('a', 'player1'), unit('b', 'player2')],
    'b',
  );
  expectHp(state, 'b', 4);
  expectAttackerFaithUnchanged(state);
}
{
  const state = resolve(
    card('roasting_ritual', 'Обряд Жаровен'),
    [
      unit('a', 'player1'),
      unit('b', 'player2', { statuses: ['flammable'] }),
    ],
    'b',
  );
  expectHp(state, 'b', 7);
  if (!state.units.find(item => item.id === 'b')!.stateMarkers.includes('burning')) {
    throw new Error('«Обряд Жаровен» не наложил Горение на Горячую цель');
  }
  expectAttackerFaithUnchanged(state);
}
{
  const state = resolve(
    card('ray_of_chaos', 'Луч Хаоса'),
    [unit('a', 'player1'), unit('b', 'player2')],
    'b',
  );
  expectHp(state, 'b', 8);
  if (state.units.find(item => item.id === 'b')!.stateMarkers.length === 0) {
    throw new Error('«Луч Хаоса» не наложил случайный Маркер');
  }
  expectAttackerFaithUnchanged(state);
}

// Площадь: одна цель — первичная, вторая в том же Гексоне.
{
  const state = resolve(
    card('sphere_of_fire', 'Сфера Огня'),
    [unit('a', 'player1'), unit('b', 'player2'), unit('c', 'player2')],
    'b',
  );
  expectHp(state, 'b', 4);
  expectHp(state, 'c', 4);
  expectAttackerFaithUnchanged(state);
}

// Регион: та же проверка для второй цели в зоне.
{
  const state = resolve(
    card('hellfire', 'Адское Пламя'),
    [unit('a', 'player1'), unit('b', 'player2'), unit('c', 'player2')],
    'b',
  );
  expectHp(state, 'b', 2);
  expectHp(state, 'c', 2);
}

// Регион — ровно три смежных Гекса: цель в двух Гексах от первичной,
// но вне треугольника, урона не получает.
{
  const state = resolve(
    card('hellfire', 'Адское Пламя'),
    [
      unit('a', 'player1', { position: { q: 0, r: 0 } }),
      unit('b', 'player2', { position: { q: 3, r: 0 } }),
      unit('c', 'player2', { position: { q: 4, r: 0 } }),
      unit('d', 'player2', { position: { q: 3, r: 1 } }),
    ],
    'b',
  );
  expectHp(state, 'b', 2);
  expectHp(state, 'c', 2);
  expectHp(state, 'd', 10);
}
{
  const state = resolve(
    card('dust_fist', 'Пылевой Кулак'),
    [unit('a', 'player1'), unit('b', 'player2'), unit('c', 'player2')],
    'b',
  );
  expectHp(state, 'b', 4);
  expectHp(state, 'c', 4);
}

// Поле: общий бросок задевает и союзников атакующего.
{
  const state = resolve(
    card('fire_rain', 'Огненный Дождь'),
    [unit('a', 'player1'), unit('b', 'player2')],
  );
  expectHp(state, 'a', 4);
  expectHp(state, 'b', 4);
  expectAttackerFaithUnchanged(state);
}

// Цепь: второе звено бросает уменьшенный пул.
{
  const state = resolve(
    card('chain_lightning', 'Цепная Молния'),
    [unit('b', 'player2'), unit('c', 'player2')],
    'b',
  );
  expectHp(state, 'b', 2);
  expectHp(state, 'c', 6);
  expectAttackerFaithUnchanged(state);
}

console.log('god-attack-cards-smoke: ok');
