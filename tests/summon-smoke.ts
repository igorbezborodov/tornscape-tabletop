import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин'].forEach((name, index) => {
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
const twinBase = base.units.find(unit => unit.player === 'player1')!;
const makeTwin = (): Unit => ({
  ...twinBase,
  name: 'Древесный Двойник',
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  timeMarkers: 0,
  stateMarkers: [],
  statuses: [],
  keywords: ['Живой', 'Древесный'],
  abilities: [],
  attackTiles: [],
  equipment: [],
  summoned: {
    kind: 'woody_twin',
    upkeepDomain: 'rouna',
    upkeepAmount: 1,
  },
});

const prepare = (rouna: number): Unit => {
  const twin = makeTwin();
  store.setState({
    units: base.units.map(item =>
      item.id === twin.id
        ? twin
        : { ...item, deployed: false, reserve: false, hp: 1 },
    ),
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    faithMarkers: { player1: rouna, player2: 0 },
    faithByDomain: {
      player1: { torgvar: 0, otraaks: 0, rouna, noktiis: 0 },
      player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    },
    matchFinished: false,
  });
  return twin;
};

let twin = prepare(0);
store.getState().beginActivation(twin.id);
let state = store.getState();
let after = state.units.find(unit => unit.id === twin.id)!;
console.log('no faith', after.dead, state.activation);
if (!after.dead || state.activation) {
  throw new Error('Призванный без оплаты не погиб');
}
if (!state.logs.some(entry => entry.text.includes('не оплатила'))) {
  throw new Error('Нет записи о неоплаченном содержании');
}

twin = prepare(1);
store.getState().beginActivation(twin.id);
state = store.getState();
after = state.units.find(unit => unit.id === twin.id)!;
console.log(
  'paid',
  after.dead,
  state.activation?.unitId,
  state.faithByDomain.player1.rouna,
  state.faithMarkers.player1,
);
if (after.dead || state.activation?.unitId !== twin.id) {
  throw new Error('Оплаченный призванный не активировался');
}
if (state.faithByDomain.player1.rouna !== 0 || state.faithMarkers.player1 !== 0) {
  throw new Error('Вера за содержание не списалась');
}

console.log('OK summon upkeep');
