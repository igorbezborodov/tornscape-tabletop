/**
 * «Исследовать» измеряется в Гексах, а не в Гексонах.
 * Шарифа печатает дальность 3: с трёх Гексов Вихрь доступен, с четырёх — нет.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexDistance, hexKey } from '../src/lib/hex';
import { createWhirlwind } from '../src/lib/whirlwinds';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const investigate: ActionTile = {
  id: 'investigate',
  name: 'ИССЛЕДОВАТЬ',
  kind: 'investigate',
  timeCost: 1,
  range: 3,
  damage: 0,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Шарифа ${tag}`,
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

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const plain = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const unitHex = plain[0]!;
const findAt = (distance: number) =>
  plain.find(hex => hexDistance(hex, unitHex) === distance);
const atThree = findAt(3);
const atFour = findAt(4);
const atFive = findAt(5);
const atTwo = findAt(2);
if (!unitHex || !atThree || !atFour || !atFive || !atTwo) {
  throw new Error('Не найдены Гексы на нужных дистанциях');
}

const setup = (whirlwindHex: { q: number; r: number }) => {
  store.setState({
    ...base,
    units: base.units.map(unit => {
      if (unit.id === active.id) {
        return {
          ...unit,
          position: unitHex,
          attackTiles: [investigate],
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
    whirlwinds: [createWhirlwind(whirlwindHex, { domain: 'torgvar' })],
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
  return store.getState();
};

const opened = (state: ReturnType<typeof setup>) =>
  state.selectionStack.some(
    item => item.payload?.purpose === 'investigateWhirlwind',
  );

if (!opened(setup(atTwo))) throw new Error('Дальность 2 Гекса должна работать');
if (!opened(setup(atThree))) throw new Error('Дальность 3 Гекса должна работать');
if (!opened(setup(atFour))) throw new Error('Дальность 4 Гекса до центра Вихря должна работать (3 до его Гекса)');

const five = setup(atFive);
if (opened(five)) throw new Error('Дальность 5 Гексов до центра Вихря не должна работать');
if (!five.logs.some(entry => entry.text.includes('не находится в пределах дистанции'))) {
  throw new Error('Нет записи журнала о нехватке дистанции Исследования');
}

console.log('sharifa-investigate-range-smoke: ok');
