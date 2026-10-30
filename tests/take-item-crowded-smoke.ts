/**
 * «Взять предмет» у Большой миниатюры в тесноте.
 *
 * Регресс на зависание: предмет лежит в следе Большой миниатюры, но все
 * свободные Гексы вокруг следа заняты укрытием. Раньше движок предлагал
 * действие, а разрешение каждый раз проваливалось: действие не тратится,
 * окно закрывается, бот выбирает его снова — бесконечный цикл.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { unitFootprint } from '../src/lib/footprint';
import { takeItemCandidates, useGameStore } from '../src/store/gameStore';

const build = (tag: string, withItem: boolean): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-big`,
    slug: `${tag}-big`,
    name: `Большой Боец ${tag}`,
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
    defenseDice: 2,
    moveStep: 3,
    moveRun: 6,
    size: 'big',
  });
  if (withItem) {
    selection.units.push({
      unitId: `${tag}-item`,
      slug: 'condesator_of_lightning',
      name: 'Конденсатор Молний',
      points: 3,
      limit: 1,
      weight: 1,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-item`,
      health: 3,
      defenseDice: 2,
      moveStep: null,
      moveRun: null,
      size: 'infantry',
      keywords: ['Предмет', 'Ангельн'],
      abilities: [{ name: 'ПОХОДНОЕ СНАРЯЖЕНИЕ', text: 'Не активируется.' }],
    });
  }
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1', true)),
  expandUnitsForBattle(build('p2', false)),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const big = base.units.find(unit => unit.player === 'player1' && !unit.isItem)!;
const item = base.units.find(unit => unit.isItem);
const enemy = base.units.find(unit => unit.player === 'player2')!;
if (!item) throw new Error('Предмет не попал в армию');
if (!item.isItem) throw new Error('Миниатюра-предмет не распознана');
if (big.size !== 'big') throw new Error('Большая миниатюра не создана');

const gridKeys = new Set(base.grid.map(hexKey));
const center = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex => {
    const footprint = unitFootprint({ ...big, position: hex }, base.hexsonCenters);
    return footprint.hexes.every(cell => gridKeys.has(hexKey(cell)));
  });
if (!center) throw new Error('Не найден Гексон для Большой миниатюры');

const bigAtCenter = { ...big, position: center, orientation: 0 };
const footprint = unitFootprint(bigAtCenter, base.hexsonCenters);
const footprintKeys = new Set(footprint.hexes.map(hexKey));
const itemHex = footprint.hexes[0]!;
const ring = [
  ...new Map(
    footprint.hexes
      .flatMap(hex => hexNeighbors(hex))
      .filter(hex => !footprintKeys.has(hexKey(hex)))
      .filter(hex => gridKeys.has(hexKey(hex)))
      .map(hex => [hexKey(hex), hex]),
  ).values(),
];
if (ring.length === 0) throw new Error('Не найден внешний пояс Гексонов');

const farHex = base.grid
  .filter(
    hex =>
      !footprintKeys.has(hexKey(hex)) &&
      !ring.some(cell => hexKey(cell) === hexKey(hex)),
  )
  .sort((a, b) => hexDistance(b, center) - hexDistance(a, center))[0];
if (!farHex || hexDistance(farHex, center) < 4) {
  throw new Error('Не найдена дальняя позиция для врага');
}

const place = (cover: boolean) => {
  const terrain = new Map(
    cover
      ? ring.map(hex => [hexKey(hex), { type: 'ruins' as const, coverBonus: 1 }])
      : [],
  );
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: big.id,
    activation: {
      unitId: big.id,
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
      startPosition: center,
    },
    units: base.units.map(unit => ({
      ...unit,
      deployed: true,
      reserve: false,
      activated: false,
      position:
        unit.id === big.id
          ? center
          : unit.id === item.id
            ? itemHex
            : unit.id === enemy.id
              ? farHex
              : farHex,
      stateMarkers: [],
      boundToUnitId: null,
      timeMarkers: unit.id === big.id ? 2 : unit.timeMarkers,
    })),
    terrain,
    whirlwinds: [],
    scenarioMarkers: [],
    pendingTakeItem: null,
    pendingGodCard: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  return store.getState();
};

// 1. Внешний пояс закрыт укрытием: предмет под следом есть, слота для него нет.
let state = place(true);
const blocked = state.units.find(unit => unit.id === big.id)!;
const blockedCandidates = takeItemCandidates(state, blocked);
if (blockedCandidates.some(candidate => candidate.id === `item:${item.id}`)) {
  throw new Error('Бесполезный предмет попал в кандидаты «Взять предмет»');
}
store.getState().selectAction('takeItem');
state = store.getState();
if (state.pendingTakeItem) {
  throw new Error('«Взять предмет» открыл окно без доступного слота');
}
if (!state.logs.some(entry => entry.text.includes('нет объектов для взаимодействия'))) {
  throw new Error('Нет записи журнала об отсутствии объектов');
}

// 2. Убираем укрытие: предмет снова доступен и берётся, действие тратится.
state = place(false);
store.getState().selectAction('takeItem');
state = store.getState();
if (!state.pendingTakeItem) throw new Error('«Взять предмет» не открыл выбор');
if (!state.pendingTakeItem.candidates.some(candidate => candidate.id === `item:${item.id}`)) {
  throw new Error('Предмет не попал в кандидаты после освобождения слота');
}
store.getState().resolveTakeItem();
state = store.getState();
const boundItem = state.units.find(unit => unit.id === item.id)!;
const carrier = state.units.find(unit => unit.id === big.id)!;
if (boundItem.boundToUnitId !== big.id) throw new Error('Предмет не стал связанным');
if (carrier.timeMarkers !== 1) throw new Error('«Взять предмет» не списал Маркер Времени');
if (state.pendingTakeItem) throw new Error('Окно «Взять предмет» не закрылось');
if (!state.activation?.usage.actionIds.includes('takeItem')) {
  throw new Error('Действие «Взять предмет» не отмечено использованным');
}

console.log('take-item-crowded-smoke: ok');
