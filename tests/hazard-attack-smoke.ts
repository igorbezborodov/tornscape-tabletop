import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Боец ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`,
    health: 10, defenseDice: 0, moveStep: 3, moveRun: 6, size: 'infantry',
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
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: null, activation: null,
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    position: unit.id === active.id ? { q, r } : unit.position,
    hp: 10,
    maxHp: 10,
    stateMarkers: [],
    statuses: [],
  })),
  selectionStack: [], logs: [], matchFinished: false,
});
const random = Math.random;
Math.random = () => 0.1;
try {
  store.getState().beginActivation(active.id);
} finally {
  Math.random = random;
}
const state = store.getState();
const damaged = state.units.find(unit => unit.id === active.id)!;
console.log(
  'hazard attack',
  damaged.stateMarkers,
  damaged.hp,
  state.logs.slice(0, 5).map(entry => entry.text),
);
if (!damaged.stateMarkers.includes('burning')) {
  throw new Error('Пламенная Земля не наложила Горение');
}
if (!state.logs.some(entry => entry.text.includes('Пламенная Земля: Атака по'))) {
  throw new Error('Пламенная Земля не провела Атаку');
}
console.log('OK hazard attack');
