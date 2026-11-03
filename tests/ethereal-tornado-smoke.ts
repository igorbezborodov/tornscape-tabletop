/**
 * «Эфирный Смерч» по тексту карты:
 *  - положительный эффект — бросок Кубика Состояний, выбранный враг
 *    в пределах 2 Гексонов получает выпавший Маркер;
 *  - отрицательный — Исследователь теряет Маркер Времени, а если их
 *    не осталось, получает 3 урона.
 * Журнал показывает номер грани и выпавший Маркер.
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
import type { EtherealSide } from '../src/lib/etherealPhenomena';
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

const setup = (side: EtherealSide, timeMarkers = 2) => {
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
  if (nearby.length < 2) throw new Error('Нужны два Гекса рядом с Вихрём');
  const firstEnemy = { ...enemy, position: nearby[0]! };
  const secondEnemy = {
    ...enemy,
    id: `${enemy.id}-second`,
    name: `${enemy.name} 2`,
    position: nearby[1]!,
  };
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
      {
        ...investigator,
        deployed: true,
        reserve: false,
        activated: false,
        timeMarkers,
        stateMarkers: [],
        hp: 10,
        maxHp: 10,
      },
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
      draws: [makeEtherealDraw('ethereal_tornado', side)],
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
  return { store, investigator, firstEnemy, secondEnemy };
};

// Положительный эффект: один бросок, один выбранный враг.
{
  const { store, firstEnemy, secondEnemy } = setup('positive');
  Math.random = () => 0.5;
  try {
    store.getState().resolveNextEthereal();
  } finally {
    Math.random = originalRandom;
  }
  const request = [...store.getState().selectionStack]
    .reverse()
    .find(item => item.payload?.purpose === 'ethereal');
  if (!request || request.payload?.stage !== 'tornadoEnemy') {
    throw new Error('«Эфирный Смерч» не предложил выбрать врага');
  }
  if (request.options.length !== 2) {
    throw new Error('В выборе должны быть оба врага в пределах 2 Гексонов');
  }
  Math.random = () => 0;
  try {
    store.getState().chooseEtherealOption(firstEnemy.id);
  } finally {
    Math.random = originalRandom;
  }
  const state = store.getState();
  const chosen = state.units.find(unit => unit.id === firstEnemy.id)!;
  const other = state.units.find(unit => unit.id === secondEnemy.id)!;
  if (!chosen.stateMarkers.includes('poisoned')) {
    throw new Error(
      `Выбранный враг получил ${chosen.stateMarkers.join(', ')}, ожидалось Отравление`,
    );
  }
  if (other.stateMarkers.length > 0) {
    throw new Error('Второй враг не должен получать Маркер');
  }
  if (
    !state.logs.some(
      entry =>
        entry.text.includes('бросок Кубика Состояний — 1') &&
        entry.text.includes('Отравление'),
    )
  ) {
    throw new Error('Журнал не показывает грань и выпавший Маркер');
  }
  if (!state.logs.some(entry => entry.text.includes('Кубика Состояний'))) {
    throw new Error('Журнал не показывает бросок Кубика Состояний');
  }
}

// Отрицательный эффект: потеря Маркера Времени.
{
  const { store, investigator } = setup('negative', 2);
  Math.random = () => 0.5;
  try {
    store.getState().resolveNextEthereal();
  } finally {
    Math.random = originalRandom;
  }
  const state = store.getState();
  const subject = state.units.find(unit => unit.id === investigator.id)!;
  if (subject.timeMarkers !== 1) {
    throw new Error(
      `Ожидался 1 Маркер Времени после эффекта, получено ${subject.timeMarkers}`,
    );
  }
  if (subject.stateMarkers.length > 0) {
    throw new Error('Отрицательный эффект не должен накладывать Маркеры');
  }
  if (!state.logs.some(entry => entry.text.includes('теряет 1 Маркер Времени'))) {
    throw new Error('Журнал не показывает потерю Маркера Времени');
  }
}

// Отрицательный эффект без Маркеров Времени: 3 урона.
{
  const { store, investigator } = setup('negative', 0);
  Math.random = () => 0.5;
  try {
    store.getState().resolveNextEthereal();
  } finally {
    Math.random = originalRandom;
  }
  const state = store.getState();
  const subject = state.units.find(unit => unit.id === investigator.id)!;
  if (subject.hp !== 7) {
    throw new Error(
      `Ожидалось 7 Жизней после 3 урона, получено ${subject.hp}`,
    );
  }
  if (!state.logs.some(entry => entry.text.includes('3 урона'))) {
    throw new Error('Журнал не показывает 3 урона');
  }
}

console.log('OK: Эфирный Смерч — один Кубик Состояний по карте');
