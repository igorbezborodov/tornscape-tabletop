import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexsonNeighbors } from '../src/lib/hex';
import { createWhirlwind } from '../src/lib/whirlwinds';
import { useGameStore } from '../src/store/gameStore';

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
const active = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const center = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex =>
    hexsonNeighbors(hex).some(next => base.hexsonCenters.has(hexKey(next))),
  )!;
const adjacentCenter = hexsonNeighbors(center).find(next =>
  base.hexsonCenters.has(hexKey(next)),
)!;
const vortex = createWhirlwind(center, { domain: 'torgvar' });

store.setState({
  ...base,
  units: base.units.map(unit => {
    if (unit.id === active.id) {
      return {
        ...unit,
        position: adjacentCenter,
        deployed: true,
        reserve: false,
        activated: false,
        hp: 10,
        maxHp: 10,
        timeMarkers: 2,
        stateMarkers: [],
        statuses: [],
      };
    }
    if (unit.id === enemy.id) {
      return {
        ...unit,
        deployed: true,
        reserve: false,
        position: { q: 40, r: -40 },
      };
    }
    return { ...unit, deployed: false, reserve: false };
  }),
  terrain: new Map(),
  whirlwinds: [vortex],
  ethereal: { ...emptyEtherealState(), deck: [], unreturned: [] },
  scenarioMarkers: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});
const originalRandom = Math.random;
Math.random = () => 0;
try {
  store.getState().beginActivation(active.id);
  store.getState().selectAction('investigate');
} finally {
  Math.random = originalRandom;
}
const state = store.getState();
console.log(
  'investigate adjacent',
  state.logs.slice(0, 8).map(entry => entry.text),
  'crystals',
  state.whirlwinds[0]?.etherCrystals,
);
if (state.logs.some(entry => entry.text.includes('не находится в пределах дистанции'))) {
  throw new Error('Исследование из соседнего Гексона не разрешено');
}
if (!state.logs.some(entry => entry.text.includes('Исследовать') || entry.text.includes('Кристалл'))) {
  throw new Error('Исследование из соседнего Гексона не началось');
}

console.log('OK investigate from adjacent hexson');
