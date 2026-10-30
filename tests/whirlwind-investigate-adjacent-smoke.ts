import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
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
const plain = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const center = plain.find(hex =>
  hexNeighbors(hex).some(next => plain.some(cell => hexKey(cell) === hexKey(next))),
)!;
const nearHex = hexNeighbors(center).find(next =>
  plain.some(cell => hexKey(cell) === hexKey(next)),
)!;
const farHex = plain.find(
  hex =>
    hexDistance(hex, center) === 3 && hexKey(hex) !== hexKey(nearHex),
);
if (!center || !nearHex || !farHex) throw new Error('Не найдены Гексы для проверки');
const vortex = createWhirlwind(center, { domain: 'torgvar' });

const setup = (position: { q: number; r: number }) => {
  store.setState({
    ...base,
    units: base.units.map(unit => {
      if (unit.id === active.id) {
        return {
          ...unit,
          position,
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
  return store.getState();
};

// Смежный Гекс: действие доступно, и выбор единственного Вихря всё равно открыт.
let state = setup(nearHex);
const request = [...state.selectionStack]
  .reverse()
  .find(item => item.payload?.purpose === 'investigateWhirlwind');
if (!request || request.options.length !== 1) {
  throw new Error(
    `Выбор единственного Вихря не открылся: ${request?.options.length ?? 0} вариантов`,
  );
}
store.getState().chooseInvestigateWhirlwind(request.options[0]!.id);
state = store.getState();
if (!state.pendingActionRoll) {
  throw new Error('После выбора Вихря не начался бросок Исследования');
}

// Без напечатанной дальности Гекс через один от Вихря уже вне дистанции.
state = setup(farHex);
const blocked = state.selectionStack.find(
  item => item.payload?.purpose === 'investigateWhirlwind',
);
if (blocked) throw new Error('«Исследовать» открылось с двух Гексов без дальности');
if (!state.logs.some(entry => entry.text.includes('не находится в пределах дистанции'))) {
  throw new Error('Нет записи журнала о нехватке дистанции Исследования');
}

console.log('whirlwind-investigate-adjacent-smoke: ok');
