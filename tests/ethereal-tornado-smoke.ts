/**
 * «Эфирный Смерч», положительный эффект: один бросок Кубика Состояний,
 * результат получают ВСЕ враги в пределах 2 Гексонов от Вихря.
 * Журнал должен показывать номер выпавшей грани и Маркер.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import {
  emptyEtherealState,
  makeEtherealDraw,
  rollStateDie,
} from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import type { StateMarker } from '../src/types/game';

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

// Таблица граней Кубика Состояний.
const faces: Array<[number, StateMarker]> = [
  [0, 'poisoned'],
  [0.2, 'slowed'],
  [0.4, 'stunned'],
  [0.6, 'burning'],
  [0.8, 'slowed'],
  [0.99, 'bleeding'],
];
const originalRandom = Math.random;
for (let index = 0; index < faces.length; index += 1) {
  const [randomValue, expected] = faces[index]!;
  Math.random = () => randomValue;
  const roll = rollStateDie();
  if (roll.face !== index + 1 || roll.marker !== expected) {
    throw new Error(
      `Грань ${index + 1}: ожидалось «${expected}», получено ${roll.face} «${roll.marker}»`,
    );
  }
}

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const investigator = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const centers = [...base.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const center = centers[0]!;
const nearby = hexNeighbors(center).filter(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
);
if (nearby.length < 2) throw new Error('Нужны два Гекса рядом с Вихрем');
const secondEnemy = {
  ...enemy,
  id: `${enemy.id}-second`,
  name: `${enemy.name} 2`,
  position: nearby[0]!,
};
const firstEnemy = { ...enemy, position: nearby[1]! };
const whirlwind = {
  id: 'tornado-ww',
  position: center,
  etherCrystals: 3,
  allegiance: null,
  domain: null,
  orientation: 0,
};

store.setState({
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: investigator.id,
  activation: {
    unitId: investigator.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: investigator.position,
    startOrientation: 0,
    whirlwindHits: [],
    whirlwindStabilized: [],
  },
  units: [
    { ...investigator, deployed: true, reserve: false, activated: false },
    { ...firstEnemy, deployed: true, reserve: false, activated: false },
    { ...secondEnemy, deployed: true, reserve: false, activated: false },
  ],
  whirlwinds: [whirlwind],
  terrain: new Map(),
  scenarioMarkers: [],
  selectionStack: [],
  logs: [],
  matchFinished: false,
  ethereal: {
    ...emptyEtherealState(),
    deck: [],
    unreturned: ['ethereal_tornado'],
    draws: [makeEtherealDraw('ethereal_tornado', 'positive')],
    context: {
      unitId: investigator.id,
      player: 'player1',
      whirlwindId: whirlwind.id,
      whirlwindPosition: center,
      source: 'researchSuccess',
      domain: 'torgvar',
      activeUnitId: investigator.id,
      startPosition: investigator.position,
      startOrientation: 0,
    },
    resolving: true,
  },
});

Math.random = () => 0;
try {
  store.getState().resolveNextEthereal();
} finally {
  Math.random = originalRandom;
}

const state = store.getState();
for (const id of [firstEnemy.id, secondEnemy.id]) {
  const target = state.units.find(unit => unit.id === id)!;
  if (!target.stateMarkers.includes('poisoned')) {
    throw new Error(`«${target.name}» не получила Маркер «Отравлен»`);
  }
}
if (!state.logs.some(entry => entry.text.includes('Кубика Состояний — 1'))) {
  throw new Error('Журнал не показывает выпавшую грань Кубика Состояний');
}
if (!state.logs.some(entry => entry.text.includes('Отравлен'))) {
  throw new Error('Журнал не показывает выпавший Маркер');
}
if (state.ethereal.context || state.ethereal.draws.length > 0) {
  throw new Error('«Эфирный Смерч» не завершил эффект');
}

console.log('OK: Эфирный Смерч — результат кубика и все цели');
