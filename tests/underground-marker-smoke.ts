import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, ScenarioMarker, Unit } from '../src/types/game';

const store = useGameStore;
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

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const actor = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const grid = new Set(base.grid.map(hexKey));
const center = base.grid.find(
  hex => hexNeighbors(hex).every(next => grid.has(hexKey(next))),
)!;
const [portableHex, boundHex, itemHex] = hexNeighbors(center);

const burrow: ActionTile = {
  id: 'burrow',
  name: 'УЙТИ ПОД ЗЕМЛЮ',
  kind: 'burrow',
  timeCost: 2,
  range: 0,
};

const baseUnit = (unit: Unit): Unit => ({
  ...unit,
  position: center,
  deployed: true,
  reserve: false,
  underground: false,
  activated: false,
  hp: 10,
  maxHp: 10,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
  equipment: [],
  attackTiles: [burrow],
});

const itemUnit: Unit = {
  ...baseUnit(enemy),
  id: 'item-marching',
  name: 'Походное снаряжение',
  isItem: true,
  boundToUnitId: actor.id,
  position: itemHex!,
  attackTiles: [],
  hp: 1,
  maxHp: 1,
};

const setup = (options: { withStateMarker?: boolean } = {}) => {
  const markers: ScenarioMarker[] = [
    {
      id: 'portable-carried',
      kind: 'portable',
      position: center,
      owner: actor.player,
      carrierUnitId: actor.id,
      revealed: true,
    },
    {
      id: 'bound-carried',
      kind: 'bound',
      position: boundHex!,
      owner: actor.player,
      carrierUnitId: actor.id,
      homeOwner: enemy.player,
      revealed: true,
    },
    {
      id: 'prisoner-carried',
      kind: 'prisoner',
      position: portableHex!,
      owner: actor.player,
      carrierUnitId: actor.id,
      revealed: true,
    },
  ];
  const actorUnit = {
    ...baseUnit(actor),
    stateMarkers: options.withStateMarker ? (['burning'] as const) : [],
    attackTiles: [burrow],
  };
  store.setState({
    ...base,
    units: base.units.map(unit => {
      if (unit.id === actor.id) return actorUnit;
      if (unit.id === enemy.id) return baseUnit(enemy);
      return unit;
    }).concat(itemUnit),
    terrain: new Map(),
    whirlwinds: [],
    scenarioMarkers: markers,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    pendingSurface: null,
    ethereal: emptyEtherealState(),
    selectionStack: [],
    reachable: [],
    logs: [],
    matchFinished: false,
  });
  store.getState().beginActivation(actor.id);
};

// Маркеры и походное снаряжение остаются на поле, а не переносятся в
// Гекс, из которого миниатюра ушла под землю.
setup();
store.getState().selectAction('burrow');
let state = store.getState();
let unit = state.units.find(item => item.id === actor.id)!;
if (!unit.underground) throw new Error('Миниатюра не ушла под землю');
const portable = state.scenarioMarkers.find(marker => marker.id === 'portable-carried')!;
const bound = state.scenarioMarkers.find(marker => marker.id === 'bound-carried')!;
const prisoner = state.scenarioMarkers.find(marker => marker.id === 'prisoner-carried')!;
const item = state.units.find(entry => entry.id === itemUnit.id)!;
if (portable.carrierUnitId !== null || hexKey(portable.position) !== hexKey(center)) {
  throw new Error('Переносимый маркер не остался в исходном Гексе');
}
if (bound.carrierUnitId !== null || hexKey(bound.position) !== hexKey(boundHex!)) {
  throw new Error('Связанный маркер уехал в Гекс носителя');
}
if (bound.owner !== enemy.player) {
  throw new Error('Связанный маркер не вернулся исходному владельцу');
}
if (prisoner.carrierUnitId !== null || hexKey(prisoner.position) !== hexKey(portableHex!)) {
  throw new Error('Пленник уехал в Гекс носителя');
}
if (item.boundToUnitId !== null || hexKey(item.position) !== hexKey(itemHex!)) {
  throw new Error('Походное снаряжение не осталось на поле');
}

// Маркер Состояния по-прежнему запрещает уход под землю.
setup();
store.setState(state => ({
  units: state.units.map(item =>
    item.id === actor.id ? { ...item, stateMarkers: ['burning'] } : item,
  ),
}));
store.getState().selectAction('burrow');
state = store.getState();
unit = state.units.find(entry => entry.id === actor.id)!;
if (unit.underground) throw new Error('Уход под землю разрешён с Маркером Состояния');
if (!state.logs.some(entry => entry.text.includes('нельзя совершать с Маркерами'))) {
  throw new Error('Нет сообщения о запрете ухода под землю с Маркером');
}

console.log('OK underground markers and marching gear');
