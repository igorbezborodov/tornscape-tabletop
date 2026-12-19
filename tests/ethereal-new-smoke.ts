import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import {
  emptyEtherealState,
  makeEtherealDraw,
  ETHEREAL_DECK,
  type EtherealPhenomenonSlug,
  type EtherealSide,
} from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import type { GodCardInput } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const s = createEmptySelection(300);
  for (let i = 0; i < 3; i += 1) {
    s.units.push({
      unitId: `${tag}-${i}`,
      slug: `${tag}-${i}`,
      name: `${tag}-${i}`,
      points: 50,
      limit: 1,
      weight: i,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `option-${tag}-${i}`,
    });
  }
  s.heroName = `Лидер ${tag}`;
  return s;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const whirlwind = base.whirlwinds[0]!;
const p1 = base.units.filter(unit => unit.player === 'player1');
const p2 = base.units.filter(unit => unit.player === 'player2');
const actor = p1[0]!;
const enemy = p2[0]!;

const card = (index: number): GodCardInput => ({
  slug: `test-god-${index}`,
  name: `Тестовая Карта ${index}`,
  faithCost: null,
  tags: [],
});

const setup = (
  phenomenon: EtherealPhenomenonSlug,
  side: EtherealSide,
  options: { hp?: Record<string, number>; godDecks?: boolean; godHand?: boolean } = {},
) => {
  const units = base.units.map(unit => ({
    ...unit,
    position: whirlwind.position,
    deployed: true,
    reserve: false,
    activated: false,
    hp: options.hp?.[unit.id] ?? 8,
    maxHp: 8,
    timeMarkers: 2,
    stateMarkers: [],
    statuses: [],
    keywords: ['Живой'],
    reserveActivationPenalty: false,
  }));
  store.setState({
    units,
    whirlwinds: base.whirlwinds.map(item => ({ ...item, domain: null })),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: actor.id,
    activation: {
      unitId: actor.id,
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
      startPosition: whirlwind.position,
      startOrientation: 0,
      whirlwindHits: [],
      whirlwindStabilized: [],
    },
    ethereal: {
      ...emptyEtherealState(),
      deck: [],
      unreturned: [phenomenon],
      draws: [makeEtherealDraw(phenomenon, side)],
      context: {
        unitId: actor.id,
        player: 'player1',
        whirlwindId: whirlwind.id,
        whirlwindPosition: whirlwind.position,
        source: 'researchSuccess',
        domain: 'torgvar',
        activeUnitId: actor.id,
        startPosition: whirlwind.position,
        startOrientation: 0,
      },
      resolving: true,
    },
    godDeck: options.godDecks
      ? {
          player1: [card(1), card(2)],
          player2: [card(3), card(4)],
        }
      : { player1: [], player2: [] },
    godHand: options.godHand
      ? { player1: [card(5)], player2: [] }
      : { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    faithMarkers: { player1: 1, player2: 0 },
    faithByDomain: {
      player1: { torgvar: 1, otraaks: 0, rouna: 0, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    pendingFaithChoices: [],
    pendingLifeConduit: null,
    selectionStack: [],
    firstFinishedPlayer: null,
    matchFinished: false,
    // Новый блок теста начинается без открытых окон Карт Богов.
    godReactionWindow: null,
    godReactionSkipKey: null,
    godPriority: null,
    pendingGodCard: null,
    pendingGodCardPlayer: null,
    resolvingGodCardPlayer: null,
    godStack: [],
  });
};

const resolveWith = (chooser: (options: Array<{ id: string; label: string }>) => string | undefined) => {
  store.getState().resolveNextEthereal();
  for (let guard = 0; guard < 20; guard += 1) {
    const state = store.getState();
    const request = [...state.selectionStack]
      .reverse()
      .find(item => item.payload?.purpose === 'ethereal');
    if (!request) break;
    const id = chooser(request.options);
    if (!id) throw new Error('Нет подходящего варианта выбора');
    state.chooseEtherealOption(id);
  }
  return store.getState();
};

const originalRandom = Math.random;
Math.random = () => 0.5;

// Длани Защиты: положительный эффект лечит союзника.
// На красном кубике значение 0.1 — критический успех; три таких кубика
// дают три успеха и +3 Жизни.
Math.random = () => 0.1;
setup('hands_of_protection', 'positive', { hp: { [actor.id]: 5 } });
let state = resolveWith(options => options.find(option => option.id === actor.id)?.id);
let healed = state.units.find(unit => unit.id === actor.id)!;
if (healed.hp !== 8) throw new Error(`Длани Защиты: HP ${healed.hp}, ожидалось 8`);
Math.random = () => 0.5;

// Источник: положительный эффект добавляет Маркер Времени.
setup('source', 'positive');
state = resolveWith(() => undefined);
let researcher = state.units.find(unit => unit.id === actor.id)!;
if (researcher.timeMarkers !== 3) throw new Error(`Источник: ${researcher.timeMarkers} Маркеров вместо 3`);

// Источник: отрицательный эффект теряет 1 Маркер Веры.
setup('source', 'negative');
state = resolveWith(() => 'torgvar');
if (state.faithMarkers.player1 !== 0 || state.faithByDomain.player1.torgvar !== 0) {
  throw new Error('Источник: Маркер Веры не потерян');
}

// Паутина Молний: урон и Оглушение.
setup('web_of_lightning', 'positive');
state = resolveWith(options => options.find(option => option.id === enemy.id)?.id);
const shocked = state.units.find(unit => unit.id === enemy.id)!;
if (shocked.hp !== 7 || !shocked.stateMarkers.includes('stunned')) {
  throw new Error(`Паутина Молний: hp ${shocked.hp}, markers ${shocked.stateMarkers.join(',')}`);
}

// Зеркало Судеб: верхняя карта отправляется в низ.
setup('mirror_of_fates', 'positive', { godDecks: true });
state = resolveWith(() => 'own');
if (state.godDeck.player1.map(entry => entry.slug).join(',') !== 'test-god-2,test-god-1') {
  throw new Error(`Зеркало Судеб: deck ${state.godDeck.player1.map(entry => entry.slug).join(',')}`);
}

// Зеркало Судеб: сброс карты из руки.
setup('mirror_of_fates', 'negative', { godHand: true });
state = resolveWith(() => '0');
if (state.godHand.player1.length !== 0 || state.godDiscard.player1.length !== 1) {
  throw new Error('Зеркало Судеб: карта не сброшена из руки');
}

// Оковы Земли: смена Приверженности и восстановление Жизни.
setup('earth_bonds', 'positive', { hp: { [actor.id]: 7 } });
state = resolveWith(() => 'both');
const bonded = state.units.find(unit => unit.id === actor.id)!;
const boundVortex = state.whirlwinds.find(item => item.id === whirlwind.id)!;
if (boundVortex.domain !== 'torgvar' || bonded.hp !== 8) {
  throw new Error(`Оковы Земли: domain ${boundVortex.domain}, hp ${bonded.hp}`);
}

// Оковы Земли: отрицательный эффект.
setup('earth_bonds', 'negative', { hp: { [actor.id]: 8 } });
state = resolveWith(() => undefined);
const slowed = state.units.find(unit => unit.id === actor.id)!;
if (slowed.hp !== 7 || !slowed.stateMarkers.includes('slowed')) {
  throw new Error(`Оковы Земли: hp ${slowed.hp}, markers ${slowed.stateMarkers.join(',')}`);
}

// Кристальный Двойник, отрицательный эффект: Исследователь атакует себя,
// копия не создаётся, а эффект ждёт выбора Защиты/Уклонения.
setup('crystal_doppelganger', 'negative');
const beforeSelfAttack = store.getState().units.length;
state = resolveWith(() => undefined);
if (!state.ethereal.pendingAttack?.selfAttack) {
  throw new Error('Кристальный Двойник: нет ожидания самоатаки');
}
if (store.getState().units.length !== beforeSelfAttack) {
  throw new Error('Кристальный Двойник: при отрицательном эффекте создана копия');
}
store.getState().resolveEtherealCopyAttack('defend');
state = store.getState();
if (state.ethereal.pendingAttack) {
  throw new Error('Кристальный Двойник: самоатака не разрешилась');
}
if (state.units.length !== beforeSelfAttack) {
  throw new Error('Кристальный Двойник: после самоатаки появилась копия');
}
if (state.ethereal.context) {
  throw new Error(`Кристальный Двойник: эффект не завершён (${state.logs[0]?.text})`);
}

// Кристальный Двойник, положительный эффект, может разрешиться, даже если
// Активация Исследователя уже завершилась: копия получает свою Активацию,
// и эффект не должен зависать на выборе места.
setup('crystal_doppelganger', 'positive');
store.getState().resolveNextEthereal();
const spawnRequest = store.getState().selectionStack.find(
  request => request.payload?.stage === 'etherealCopySpawn',
);
if (!spawnRequest?.options[0]) {
  throw new Error('Кристальный Двойник: не открылся выбор места без Активации');
}
store.setState({ phase: 'whirlwindMovement', activation: null, activeUnitId: null });
store.getState().chooseEtherealOption(spawnRequest.options[0].id);
state = store.getState();
if (state.phase !== 'activation' || !state.ethereal.copyActivation) {
  throw new Error('Кристальный Двойник: копия не активировалась без исходной Активации');
}
store.getState().finishActivation();
state = store.getState();
if (state.phase !== 'whirlwindMovement' || state.ethereal.context || state.ethereal.copyActivation) {
  throw new Error('Кристальный Двойник: эффект не завершился без исходной Активации');
}

// Кристальный Двойник: обязательный выбор места не должен блокироваться
// открытым окном Карт Богов другого игрока — иначе Гексы подсвечены, но
// клик по ним не проходит.
setup('crystal_doppelganger', 'positive');
store.setState({
  godReactionWindow: {
    player: 'player2',
    timing: 'activationStart',
    title: 'Начало Активации: окно бота',
    key: 'test:copy-spawn-window',
  },
  godPriority: 'player2',
});
store.getState().resolveNextEthereal();
const blockedSpawn = store.getState().selectionStack.find(
  request => request.payload?.stage === 'etherealCopySpawn',
);
if (!blockedSpawn?.options[0]) {
  throw new Error('Кристальный Двойник: не открылся выбор места');
}
const spawnPrompt = promptFor(store.getState());
if (spawnPrompt?.kind !== 'selection' || spawnPrompt.player !== 'player1') {
  throw new Error(
    `Выбор копии перекрыт чужим окном: ${spawnPrompt?.kind}/${spawnPrompt?.player}`,
  );
}
store.getState().chooseEtherealOption(blockedSpawn.options[0].id);
if (!store.getState().ethereal.copyActivation) {
  throw new Error('Кристальный Двойник: копию не удалось разместить');
}

// Кристальный Двойник: игрок выбирает место появления, копия получает
// Активацию, а после её завершения копия исчезает и возвращается исходная.
setup('crystal_doppelganger', 'positive');
store.getState().advancePhase();
if (store.getState().phase !== 'activation') {
  throw new Error('Фаза IV завершилась до разрешения Карты Эфирных Явлений');
}
state = resolveWith(options => options[0]?.id);
const copyId = state.ethereal.copyActivation?.copyId;
const copy = copyId
  ? state.units.find(unit => unit.id === copyId)
  : undefined;
if (!copyId || !copy) {
  throw new Error('Кристальный Двойник не создал и не активировал копию');
}
if (copy.abilities.length > 0 || copy.keywords.length > 0) {
  throw new Error('У копии остались навыки, а не только атаки');
}
if (
  copy.attackTiles.length === 0 ||
  copy.attackTiles.some(
    tile => tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack',
  )
) {
  throw new Error('У копии нет корректного набора атак');
}
store.getState().finishActivation();
state = store.getState();
if (!state.ethereal.copyActivation && !state.units.some(unit => unit.id === copyId)) {
  // Ок.
} else {
  throw new Error('Копия не исчезла после завершения Активации');
}
if (state.activeUnitId !== actor.id) {
  throw new Error('После копии не восстановилась Активация исходной миниатюры');
}

// Блуждающий Огонь: положительный эффект не обязан двигать Исследователя.
setup('wandering_fire', 'positive');
const wanderingBefore = store.getState().units.find(unit => unit.id === actor.id)!;
state = resolveWith(options => {
  if (!options.some(option => option.id === 'stay')) {
    throw new Error('Блуждающий Огонь: нет варианта остаться на месте');
  }
  return 'stay';
});
const wanderingAfter = state.units.find(unit => unit.id === actor.id)!;
if (
  wanderingAfter.position.q !== wanderingBefore.position.q ||
  wanderingAfter.position.r !== wanderingBefore.position.r
) {
  throw new Error('Блуждающий Огонь: выбор «остаться» сдвинул Исследователя');
}
if (state.ethereal.context || state.ethereal.draws.length > 0) {
  throw new Error('Блуждающий Огонь: выбор «остаться» не завершил эффект');
}

Math.random = originalRandom;

const unique = new Set(ETHEREAL_DECK);
if (ETHEREAL_DECK.length !== 16 || unique.size !== 16) {
  throw new Error(`Колода: ${ETHEREAL_DECK.length} карт, ${unique.size} уникальных`);
}
console.log('deck unique:', unique.size);
console.log('OK: пять новых Эфирных Явлений разрешаются');
