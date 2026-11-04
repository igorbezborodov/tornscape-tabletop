import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexNeighbors, hexsonOf } from '../src/lib/hex';
import { addStateMarker } from '../src/lib/stateMarkers';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string, withItem: boolean): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-fighter`, slug: `${tag}-fighter`, name: `Боец ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`,
    health: 8, defenseDice: 2, moveStep: 3, moveRun: 6, size: 'infantry',
  });
  if (withItem) {
    selection.units.push({
      unitId: `${tag}-item`, slug: 'condesator_of_lightning', name: 'Конденсатор Молний',
      points: 3, limit: 1, weight: 1, uniqKey: null, imageUrl: null, cardImageUrl: null,
      cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-item`,
      health: 3, defenseDice: 2, moveStep: null, moveRun: null, size: 'infantry',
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
const active = base.units.find(unit => unit.player === 'player1' && !unit.isItem)!;
const item = base.units.find(unit => unit.isItem)!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
if (!item) throw new Error('Предмет не попал в армию');
if (!item.isItem) throw new Error('Миниатюра-предмет не распознана');
const marked = addStateMarker(item, 'bleeding');
if (marked.applied) throw new Error('Предмет получил Маркер Состояния');
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const activeHex = plainHexes[0];
const itemHex = hexNeighbors(activeHex).find(hex =>
  plainHexes.some(cell => hexKey(cell) === hexKey(hex)),
);
const farHex = plainHexes.find(
  hex =>
    hexKey(hex) !== hexKey(activeHex) &&
    hexKey(hex) !== hexKey(itemHex ?? activeHex) &&
    hexDistance(hex, activeHex) > 1,
);
if (!itemHex || !farHex) throw new Error('Не найдены подходящие гексы');
const baseState = {
  setupStage: 'complete' as const,
  phase: 'activation' as const,
  currentPlayer: 'player1' as const,
  activeUnitId: active.id,
  activation: {
    unitId: active.id, owner: 'player1' as const, controller: 'player1' as const,
    usage: { actionIds: [] as string[], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: activeHex,
  },
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    activated: false,
    position:
      unit.id === active.id ? activeHex : unit.id === item.id ? itemHex : farHex,
    stateMarkers: [],
    boundToUnitId: null,
    timeMarkers: unit.id === active.id ? 2 : unit.timeMarkers,
  })),
  pendingTakeItem: null,
  pendingGodCard: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
};
store.setState(baseState);
store.getState().selectAction('takeItem');
let state = store.getState();
console.log('take item pending', state.pendingTakeItem?.candidates);
console.log('logs', state.logs.slice(0, 5).map(entry => entry.text));
if (!state.pendingTakeItem) throw new Error('Взять предмет не открыл выбор');
if (!state.pendingTakeItem.candidates.some(candidate => candidate.id === `item:${item.id}`)) {
  throw new Error('Предмет не попал в кандидаты Взять предмет');
}
if (state.units.find(unit => unit.id === active.id)?.timeMarkers !== 2) {
  throw new Error('Выбор Взять предмет сразу списал Маркер Времени');
}
store.getState().selectTakeItemTarget(`item:${item.id}`);
store.getState().resolveTakeItem();
state = store.getState();
const boundItem = state.units.find(unit => unit.id === item.id)!;
const activeAfter = state.units.find(unit => unit.id === active.id)!;
console.log(
  'bound item',
  boundItem.boundToUnitId,
  boundItem.position,
  activeAfter.timeMarkers,
);
if (boundItem.boundToUnitId !== active.id) {
  throw new Error('Предмет не стал связанным с взявшей миниатюрой');
}
if (state.pendingTakeItem) throw new Error('Выбор Взять предмет не закрылся');
if (activeAfter.timeMarkers !== 1) {
  throw new Error('Взять предмет не списал Маркер Времени');
}
if (
  !hexNeighbors(activeAfter.position).some(
    hex => hexKey(hex) === hexKey(boundItem.position),
  )
) {
  throw new Error('Связанный предмет не встал в смежный Гекс');
}

// Связанный предмет следует за носителем при перемещении.
store.getState().selectAction('step');
const reachable = store.getState().activation?.reachable ?? [];
const destination = reachable.find(
  hex =>
    hexKey(hex) !== hexKey(activeAfter.position) &&
    hexDistance(hex, boundItem.position) > 1,
);
if (!destination) throw new Error('Нет удалённого Гекса для проверки движения');
store.getState().moveActiveUnit(destination);
state = store.getState();
const placementChoice = state.pendingAbilityChoice;
if (placementChoice?.id !== 'itemPlacement' || placementChoice.options.length === 0) {
  throw new Error('Не открылось окно выбора Гекса для связанного предмета');
}
store.getState().resolveAbilityChoice(placementChoice.options[0]!.id);
state = store.getState();
const movedCarrier = state.units.find(unit => unit.id === active.id)!;
const movedItem = state.units.find(unit => unit.id === item.id)!;
if (hexDistance(movedCarrier.position, movedItem.position) > 1) {
  throw new Error('Связанный предмет не последовал за носителем');
}

// Без объектов рядом действие блокируется и не тратит Маркер Времени.
store.setState({
  ...baseState,
  units: base.units.map(unit => ({
    ...unit,
    deployed: unit.id === active.id || unit.id === item.id,
    reserve: false,
    activated: false,
    position:
      unit.id === active.id ? activeHex : unit.id === item.id ? farHex : farHex,
    stateMarkers: [],
    boundToUnitId: null,
    timeMarkers: unit.id === active.id ? 2 : unit.timeMarkers,
  })),
});
store.getState().selectAction('takeItem');
state = store.getState();
console.log('blocked take item', state.pendingTakeItem, state.units.find(unit => unit.id === active.id)?.timeMarkers);
console.log('blocked logs', state.logs.slice(0, 6).map(entry => entry.text));
if (state.pendingTakeItem) {
  throw new Error('Взять предмет открылся без объектов рядом');
}
if (state.units.find(unit => unit.id === active.id)?.timeMarkers !== 2) {
  throw new Error('Заблокированное Взять предмет списало Маркер Времени');
}
if (!state.logs.some(entry => entry.text.includes('нет объектов для взаимодействия'))) {
  throw new Error('Взять предмет не записал причину блокировки');
}

// Миниатюра-предмет не активируется.
store.setState({
  ...store.getState(),
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: store.getState().units.map(unit => ({
    ...unit,
    deployed: true,
    activated: false,
    boundToUnitId: null,
  })),
});
store.getState().beginActivation(item.id);
state = store.getState();
if (state.activation) {
  throw new Error('Миниатюра-предмет начала Активацию');
}
if (!state.logs.some(entry => entry.text.includes('миниатюра-предмет не активируется'))) {
  throw new Error('Активация предмета не заблокирована с объяснением');
}

// Походное Снаряжение автоматически выставляется в Зоне Расстановки.
store.setState({
  ...store.getState(),
  setupStage: 'deployment',
  deployingPlayer: null,
  attacker: 'player1',
  deploymentZones: store.getState().deploymentZones.map((zone, index) => ({
    ...zone,
    player: index === 0 ? 'player1' : 'player2',
  })),
  units: store.getState().units.map(unit =>
    unit.isItem
      ? {
          ...unit,
          deployed: false,
          reserve: false,
          flankReady: false,
          boundToUnitId: null,
        }
      : { ...unit, deployed: true, reserve: false, flankReady: false },
  ),
});
store.getState().finishDeployment();
state = store.getState();
const autoItem = state.units.find(unit => unit.id === item.id)!;
const itemZone = state.deploymentZones.find(zone => zone.player === 'player1')!;
console.log('auto deployed item', autoItem.deployed, autoItem.position);
if (state.setupStage !== 'complete' || !autoItem.deployed) {
  throw new Error('Походное Снаряжение не выставлено автоматически');
}
if (
  !itemZone.hexsons.some(
    center => hexKey(center) === hexKey(hexsonOf(autoItem.position, state.hexsonCenters)),
  )
) {
  throw new Error('Походное Снаряжение выставлено вне Зоны Расстановки');
}
console.log('OK take item');
