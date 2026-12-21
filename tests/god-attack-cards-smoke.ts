import assert from 'node:assert/strict';
import type { ScenarioMarker } from '../src/types/game';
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
  // Каждая цель цепи проходит собственное пошаговое окно, поэтому
  // запаса в 24 шага на три атаки (первичную и два звена) уже не хватает.
  let guard = 0;
  while (store.getState().pendingAttackStage && guard < 96) {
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

const prisoner = (id: string, extra: Partial<ScenarioMarker> = {}): ScenarioMarker => ({
  id, kind: 'prisoner', position: { q: 1, r: 0 }, owner: null, carrierUnitId: null,
  hp: 5, maxHp: 5, defense: 1, ...extra,
});

const hitMarkers = (markers: ScenarioMarker[], slug = 'fire_rain', target?: string) => {
  setup([unit('a', 'player1'), unit('b', 'player2', { position: { q: 3, r: 0 } })], card(slug, slug));
  store.setState({
    scenario: markers[0].kind === 'bound' ? 'otraaksHarvest' : 'rescue',
    scenarioMarkers: markers,
  });
  const random = Math.random;
  Math.random = () => 0.25; // Обычный успех и на Атаке, и на Защите.
  try {
    store.getState().playGodCard(target);
    completeGodAttack();
  } finally {
    Math.random = random;
  }
  return store.getState();
};

// Общий бросок атаки, разная защита. Связь с носителем не убирает пленника с поля.
{
  const state = hitMarkers([
    prisoner('linked', { carrierUnitId: 'a', owner: 'player1' }),
    prisoner('free', { position: { q: 2, r: 0 }, hp: 7, maxHp: 7 }),
    prisoner('portable', { kind: 'portable', position: { q: 4, r: 0 } }),
  ]);
  assert.deepEqual(state.scenarioMarkers.map(m => [m.id, m.hp]), [['free', 2], ['portable', 5]]);
  assert.equal(state.stats.player1.prisonersKilled, 1);
  assert.equal(state.stats.player2.prisonersKilled, 0);
}

// Регион не задевает пленника за пределами треугольника.
{
  const state = hitMarkers([
    prisoner('near', { position: { q: 4, r: 0 } }),
    prisoner('far', { position: { q: 3, r: 1 } }),
  ], 'hellfire', 'b');
  assert.deepEqual(state.scenarioMarkers.map(m => m.id), ['far']);
  assert.equal(state.stats.player1.prisonersKilled, 1);
}

// Два выбора подряд: погибший защитник больше не может принять второй удар.
{
  const bound = { kind: 'bound', homeOwner: 'player1', owner: 'player1' } as const;
  const state = hitMarkers([
    prisoner('one', bound),
    prisoner('two', { ...bound, position: { q: 0, r: 1 } }),
  ]);
  assert.equal(state.pendingAbilityChoice?.id, 'markerGuard');
  state.resolveAbilityChoice('a');
  const after = store.getState();
  assert.equal(after.pendingAbilityChoice, null);
  assert.deepEqual(after.scenarioMarkers.map(m => m.id), ['one']);
  assert.equal(after.stats.player1.prisonersKilled, 1);
  assert.equal(after.stats.player1.prisonersLost, 1);
}

// При отказе от защиты урон получает маркер, а носитель остаётся жив.
{
  const state = hitMarkers([prisoner('guarded', {
    kind: 'bound', homeOwner: 'player2', owner: 'player2',
    position: { q: 2, r: 0 }, carrierUnitId: 'b',
  })]);
  assert.equal(state.pendingAbilityChoice?.player, 'player2');
  state.resolveAbilityChoice('marker');
  const after = store.getState();
  assert.equal(after.scenarioMarkers.length, 0);
  assert.equal(after.stats.player1.prisonersKilled, 1);
  assert.equal(after.stats.player2.prisonersLost, 1);
  expectHp(after, 'b', 4);
}

// Обычного пленника нельзя назначить целью даже прямым вызовом действия.
{
  const state = hitMarkers([prisoner('neutral')], 'hellfire', 'marker:neutral');
  assert.equal(state.scenarioMarkers[0].hp, 5);
  assert.equal(state.pendingGodCard, null);
  assert.equal(state.stats.player1.godCardsPlayed, 0);
}

// Цепная Молния: ближайший пленник получает только второй бросок (2 кубика)
// и проходит собственное пошаговое окно атаки.
// При одинаковой дальности третьим звеном можно вновь выбрать первую цель.
{
  const state = hitMarkers([prisoner('link')], 'chain_lightning', 'b');
  assert.equal(state.pendingAbilityChoice?.id, 'chainTarget');
  const original = Math.random;
  Math.random = () => 0.25;
  try {
    state.resolveAbilityChoice('marker-unit-link');
    // Второе звено открывает окно атаки, а не бросается молча.
    assert.equal(store.getState().pendingAttackStage?.role, 'god');
    assert.equal(store.getState().pendingAttackStage?.targetId, 'marker-unit-link');
    completeGodAttack();
    assert.ok(store.getState().pendingAbilityChoice?.options.some(item => item.id === 'b'));
    store.getState().resolveAbilityChoice('b');
    assert.equal(store.getState().pendingAttackStage?.targetId, 'b');
    completeGodAttack();
  } finally {
    Math.random = original;
  }
  const after = store.getState();
  assert.equal(after.pendingAbilityChoice, null);
  assert.equal(after.pendingGodAttack, null);
  expectHp(after, 'a', 10);
  expectHp(after, 'b', 2);
  assert.equal(after.scenarioMarkers[0].hp, 3);
}
// Промах по второй цели завершает карту без выбора третьей.
{
  const state = hitMarkers([prisoner('miss')], 'chain_lightning', 'b');
  assert.equal(state.pendingAbilityChoice?.id, 'chainTarget');
  const original = Math.random;
  Math.random = () => 0.9;
  try {
    state.resolveAbilityChoice('marker-unit-miss');
    assert.equal(store.getState().pendingAttackStage?.targetId, 'marker-unit-miss');
    completeGodAttack();
  } finally {
    Math.random = original;
  }
  const after = store.getState();
  assert.equal(after.pendingAbilityChoice, null);
  assert.equal(after.pendingGodAttack, null);
  expectHp(after, 'b', 4);
  assert.equal(after.scenarioMarkers[0].hp, 5);
}
// Иммунитет первой цели прерывает цепь до выбора следующей миниатюры.
{
  setup([
    unit('a', 'player1'),
    unit('b', 'player2', { position: { q: 3, r: 0 }, damageImmunities: ['electric'] }),
    unit('c', 'player2', { position: { q: 1, r: 0 } }),
  ], card('chain_lightning', 'Цепная Молния'));
  const original = Math.random;
  Math.random = () => 0.25;
  try {
    store.getState().playGodCard('b');
    completeGodAttack();
  } finally {
    Math.random = original;
  }
  const after = store.getState();
  assert.equal(after.pendingAbilityChoice, null);
  assert.equal(after.pendingGodAttack, null);
  assert.equal(after.stats.player1.godCardsPlayed, 1);
  for (const id of ['a', 'b', 'c']) expectHp(after, id, 10);
}
console.log('god-attack-cards-smoke: ok');
