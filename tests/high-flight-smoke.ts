import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexKey, hexsonDistance, hexsonOf } from '../src/lib/hex';
import {
  reservePlacementAnchors,
  useGameStore,
} from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const flyerBase = base.units.find(unit => unit.player === 'player1')!;
const zones = base.deploymentZones.map((item, index) => ({
  ...item,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const zone = zones.find(item => item.player === 'player1')!;

const makeFlyer = (): Unit => ({
  ...flyerBase,
  size: 'infantry',
  deployed: false,
  reserve: true,
  hp: 10,
  maxHp: 10,
  activated: false,
  stateMarkers: [],
  statuses: [],
  abilities: [{ name: 'ВЫСОКИЙ ПОЛЕТ', text: '' }],
  keywords: ['Живой'],
  attackTiles: [],
  timeMarkers: 0,
  equipment: [],
});

const prepare = (unit: Unit): void => {
  store.setState({
    units: base.units.map(item =>
      item.id === unit.id
        ? unit
        : { ...item, deployed: false, reserve: false, hp: 1 },
    ),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    deploymentZones: zones,
    whirlwinds: [],
    pendingAttackStage: null,
    pendingStep11: null,
    matchFinished: false,
  });
};

let flyer = makeFlyer();
prepare(flyer);
let state = store.getState();
console.log('zone', zone.player, zone.hexsons.length, 'centers', state.hexsonCenters.size, 'flyer', flyer.reserve, flyer.abilities);
const options = reservePlacementAnchors(state, flyer);
console.log('high flight options', options.length);
if (options.length === 0) throw new Error('Нет вариантов выставления Высокого Полёта');
const zoneKeys = new Set(
  zone.hexsons.map(hex => hexKey(hexsonOf(hex, state.hexsonCenters))),
);
const outsideZone = options.find(
  hex => !zoneKeys.has(hexKey(hexsonOf(hex, state.hexsonCenters))),
);
console.log('outside zone option', outsideZone);
if (!outsideZone) {
  throw new Error('Высокий Полёт не разрешает выставление за пределами Зоны');
}
if (!store.getState().activateFromReserve(flyer.id, outsideZone)) {
  throw new Error('Не удалось выставить Высокий Полёт за пределами Зоны');
}
state = store.getState();
flyer = state.units.find(unit => unit.id === flyerBase.id)!;
console.log('deployed', flyer.deployed, flyer.reserve, flyer.timeMarkers);
if (!flyer.deployed || flyer.reserve || flyer.timeMarkers !== 1) {
  throw new Error('Высокий Полёт выставлен неверно');
}

// Слишком далеко от Зоны — нельзя.
flyer = makeFlyer();
prepare(flyer);
state = store.getState();
const farHex = state.grid.find(
  hex =>
    !state.units.some(
      unit =>
        unit.deployed &&
        hexKey(unit.position) === hexKey(hex),
    ) &&
    zone.hexsons.every(
      zoneHex => hexsonDistance(hexsonOf(hex, state.hexsonCenters), zoneHex) > 3,
    ),
)!;
if (!farHex) throw new Error('Не найден дальний Гекс для проверки');
if (store.getState().activateFromReserve(flyer.id, farHex)) {
  throw new Error('Высокий Полёт выставлен слишком далеко от Зоны');
}

// Можно остаться в Резерве, пропустив Активацию.
flyer = makeFlyer();
prepare(flyer);
if (!store.getState().skipReserveDeployment(flyer.id)) {
  throw new Error('Не удалось остаться в Резерве');
}
state = store.getState();
flyer = state.units.find(unit => unit.id === flyerBase.id)!;
console.log('skip', flyer.reserve, flyer.activated, state.activation);
if (!flyer.reserve || !flyer.activated || state.activation) {
  throw new Error('Пропуск выставления Высокого Полёта сработал неверно');
}

console.log('OK high flight');
