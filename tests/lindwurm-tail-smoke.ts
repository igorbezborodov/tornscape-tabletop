import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexesOfHexson, hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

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
const center = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex => hexNeighbors(hex).every(next => grid.has(hexKey(next))))!;
const petals = hexesOfHexson(center).filter(hex => hexKey(hex) !== hexKey(center));
const enemyHexA = petals[0]!;
const enemyHexB = petals[1]!;

const burrow: ActionTile = {
  id: 'lindwurm-burrow',
  name: 'Уйти под землю',
  kind: 'burrow',
  timeCost: 2,
  range: 0,
};
const surface: ActionTile = {
  id: 'lindwurm-surface',
  name: 'Выйти на поверхность',
  kind: 'surface',
  timeCost: 0,
  range: 2,
};

const worm: Unit = {
  ...actor,
  name: 'Линдвурм Терновника Голова',
  size: 'big',
  position: center,
  deployed: true,
  reserve: false,
  underground: false,
  hp: 30,
  maxHp: 30,
  activated: false,
  stateMarkers: [],
  statuses: [],
  timeMarkers: 2,
  abilities: [
    { name: 'СОТРЯСЕНИЕ ЗЕМЛИ', text: '' },
    { name: 'СОСТАВНАЯ МИНИАТУРА', text: '' },
  ],
  keywords: [],
  attackTiles: [burrow, surface],
  equipment: [],
};
const enemyA: Unit = {
  ...enemy,
  id: 'enemy-a',
  name: 'Враг A',
  position: enemyHexA,
  deployed: true,
  reserve: false,
  underground: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  stateMarkers: [],
  statuses: [],
  timeMarkers: 0,
  attackTiles: [],
  abilities: [],
  keywords: [],
  defensePool: { defense: 0, agility: 0 },
  equipment: [],
};
const enemyB: Unit = {
  ...enemyA,
  id: 'enemy-b',
  name: 'Враг B',
  position: enemyHexB,
};

store.setState({
  ...base,
  units: [worm, enemyA, enemyB],
  terrain: new Map(),
  whirlwinds: [],
  scenarioMarkers: [],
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
store.getState().beginActivation(worm.id);
store.getState().selectAction(burrow.id);
let state = store.getState();
let wormNow = state.units.find(unit => unit.id === worm.id)!;
const tail = state.scenarioMarkers.find(
  marker => marker.kind === 'lindwurmTail' && marker.id === `lindwurm-tail-${worm.id}`,
);
if (!wormNow.underground) throw new Error('Линдвурм не ушёл под землю');
if (!tail || hexKey(tail.position) !== hexKey(center)) {
  throw new Error('После ухода под землю не остался Хвост в исходном Гексе');
}
if (state.activation) throw new Error('Активация не завершилась после ухода под землю');

// Следующая Активация: выход из-под Хвоста, выталкивание двух врагов
// и «Сотрясение Земли» по всем вытолкнутым.
// Сдвигаем Хвост, чтобы проверить, что origin выхода берётся из Хвоста,
// а не из старого burrowOrigin.
const tailShift = petals[2]!;
store.setState(current => ({
  ...current,
  units: current.units.map(unit =>
    unit.id === worm.id
      ? { ...unit, activated: false, timeMarkers: 2 }
      : unit,
  ),
  scenarioMarkers: current.scenarioMarkers.map(marker =>
    marker.kind === 'lindwurmTail'
      ? { ...marker, position: tailShift }
      : marker,
  ),
  activation: null,
  activeUnitId: null,
  phase: 'activation',
  currentPlayer: 'player1',
}));
store.getState().beginActivation(worm.id);
store.getState().selectAction(surface.id);
state = store.getState();
if (!state.pendingSurface) throw new Error('Выход из-под Хвоста не открылся');
if (!state.pendingSurface.options.some(hex => hexKey(hex) === hexKey(center))) {
  throw new Error('Нельзя выйти в Гекс Хвоста');
}
if (
  !state.logs.some(
    entry =>
      entry.text.includes('Хвост Линдвурма') &&
      entry.text.includes(hexKey(tailShift)),
  )
) {
  throw new Error('Выход не использует позицию Хвоста Линдвурма');
}

const originalRandom = Math.random;
Math.random = () => 0;
try {
  if (!store.getState().resolveSurfacePlacement(center)) {
    throw new Error('Выход на поверхность не разрешился');
  }
} finally {
  Math.random = originalRandom;
}
state = store.getState();
wormNow = state.units.find(unit => unit.id === worm.id)!;
const enemyANow = state.units.find(unit => unit.id === enemyA.id)!;
const enemyBNow = state.units.find(unit => unit.id === enemyB.id)!;
if (wormNow.underground) throw new Error('Линдвурм остался под землёй');
if (state.scenarioMarkers.some(marker => marker.kind === 'lindwurmTail')) {
  throw new Error('Хвост не убран после выхода');
}
if (
  hexKey(enemyANow.position) === hexKey(enemyHexA) ||
  hexKey(enemyBNow.position) === hexKey(enemyHexB)
) {
  throw new Error('Вытолкнуты не все миниатюры');
}
if (enemyANow.hp >= 10 || enemyBNow.hp >= 10) {
  throw new Error('«Сотрясение Земли» задело не всех вытолкнутых');
}
const quakeLogs = state.logs.filter(entry => entry.text.includes('Сотрясение Земли'));
if (quakeLogs.length < 2) {
  throw new Error(`«Сотрясение Земли» сработало ${quakeLogs.length} раз вместо двух`);
}
if (state.logs.some(entry => entry.text.includes('Свободная Атака'))) {
  throw new Error('Выход Линдвурма спровоцировал Свободные Атаки');
}

console.log('OK lindwurm tail, surface push and earthquake for all pushed');
