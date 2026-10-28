import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexsonOf } from '../src/lib/hex';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';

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
    moveRun: 6,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'flame' },
);
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const flameKey = [...base.terrain.entries()].find(
  ([, terrain]) => terrain.type === 'flame',
)?.[0];
if (!flameKey) throw new Error('Пламенная Земля не расставлена');
const [q, r] = flameKey.split(',').map(Number);
const flameHex = { q, r };
const hazardHexson = hexsonOf(flameHex, base.hexsonCenters);

store.setState({
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    position: unit.id === active.id ? flameHex : unit.position,
    hp: 10,
    maxHp: 10,
    stateMarkers: [],
    statuses: [],
  })),
  whirlwinds: [
    {
      id: 'covered-flame',
      position: hazardHexson,
      etherCrystals: 3,
      allegiance: null,
      domain: null,
      orientation: 2,
    },
  ],
  selectionStack: [],
  ethereal: { ...emptyEtherealState(), deck: [], unreturned: [] },
  logs: [],
  matchFinished: false,
});

const originalRandom = Math.random;
Math.random = () => 0.1;
try {
  store.getState().beginActivation(active.id);
} finally {
  Math.random = originalRandom;
}

const covered = store.getState();
const coveredUnit = covered.units.find(unit => unit.id === active.id)!;
console.log(
  'covered flame',
  coveredUnit.stateMarkers,
  coveredUnit.hp,
  covered.activation?.hazardsTriggered,
  covered.logs.slice(0, 4).map(entry => entry.text),
);
if (coveredUnit.stateMarkers.includes('burning')) {
  throw new Error('Пламенная Земля под Вихрем не должна накладывать Горение');
}
if (covered.activation?.hazardsTriggered.length) {
  throw new Error('Пламенная Земля под Вихрем не должна считаться сработавшей');
}
if (covered.logs.some(entry => entry.text.includes('Пламенная Земля: Атака по'))) {
  throw new Error('Пламенная Земля под Вихрем не должна проводить Атаку');
}

// Убираем Вихрь с Гексона — ландшафт снова срабатывает.
store.setState({
  units: covered.units.map(unit => ({
    ...unit,
    activated: false,
    timeMarkers: 2,
    stateMarkers: [],
    statuses: [],
  })),
  activation: null,
  activeUnitId: null,
  whirlwinds: [],
  selectionStack: [],
  ethereal: { ...emptyEtherealState(), deck: [], unreturned: [] },
  logs: [],
});
Math.random = () => 0.1;
try {
  store.getState().beginActivation(active.id);
} finally {
  Math.random = originalRandom;
}
const open = store.getState();
const openUnit = open.units.find(unit => unit.id === active.id)!;
console.log(
  'open flame',
  openUnit.stateMarkers,
  openUnit.hp,
  open.activation?.hazardsTriggered,
);
if (!openUnit.stateMarkers.includes('burning')) {
  throw new Error('Без Вихря Пламенная Земля должна накладывать Горение');
}
if (!open.logs.some(entry => entry.text.includes('Пламенная Земля: Атака по'))) {
  throw new Error('Без Вихря Пламенная Земля должна проводить Атаку');
}

console.log('OK hazard under whirlwind');
