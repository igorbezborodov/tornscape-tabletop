import { standardActionsFor } from '../src/lib/actions';
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexNeighbors, hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, TerrainData, Unit } from '../src/types/game';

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
const [playerUnit, ally, secondAlly] = base.units.filter(
  unit => unit.player === 'player1',
);
const enemy = base.units.find(unit => unit.player === 'player2');
if (!playerUnit || !ally || !secondAlly || !enemy) {
  throw new Error('Недостаточно миниатюр для теста Полёта');
}
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const adjacent = hexNeighbors(center)[0]!;
const quicksand: TerrainData = { type: 'quicksand', coverBonus: 0 };

const flightUnit = (level: 1 | 2, unit: Unit = playerUnit): Unit => ({
  ...unit,
  size: 'infantry',
  movement: 3,
  runMovement: 6,
  hp: 15,
  maxHp: 15,
  stateMarkers: [],
  statuses: [],
  timeMarkers: 0,
  activated: false,
  abilities: [
    {
      name: level === 1 ? 'ПОЛЁТ - УРОВЕНЬ 1' : 'ПОЛЁТ - УРОВЕНЬ 2',
      text: '',
    },
  ],
  keywords: [],
  equipment: [],
});

// Полёт не получает штраф Зыбучих Песков на дистанцию Шага.
for (const level of [1, 2] as const) {
  const flying = flightUnit(level);
  const grounded = {
    ...flying,
    abilities: [],
  };
  const flyingStep = standardActionsFor(flying, quicksand).find(
    tile => tile.id === 'step',
  );
  const groundedStep = standardActionsFor(grounded, quicksand).find(
    tile => tile.id === 'step',
  );
  console.log(
    `quicksand level ${level}`,
    flyingStep?.range,
    groundedStep?.range,
  );
  if (flyingStep?.range !== 3 || groundedStep?.range !== 2) {
    throw new Error('Полёт не игнорирует штраф Зыбучих Песков');
  }
}

const melee: ActionTile = {
  id: 'test-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 1, agility: 0, mastery: 0 },
};

// Полёт-2 не отменяет Свободные Атаки за заявление обычного действия из боя.
const flyer = {
  ...flightUnit(2),
  position: center,
  deployed: true,
  reserve: false,
  timeMarkers: 2,
  attackTiles: [melee],
};
const foe: Unit = {
  ...enemy,
  position: adjacent,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 15,
  maxHp: 15,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [],
  attackTiles: [melee],
  equipment: [],
};
store.setState({
  units: base.units.map(unit => {
    if (unit.id === flyer.id) return flyer;
    if (unit.id === foe.id) return foe;
    return {
      ...unit,
      deployed: false,
      reserve: false,
      hp: 1,
      stateMarkers: [],
      statuses: [],
    };
  }),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: flyer.id,
  activation: {
    unitId: flyer.id,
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
    startPosition: center,
    startOrientation: 0,
  },
  ethereal: emptyEtherealState(),
  pendingActionRoll: null,
  pendingWhirlwindDomain: null,
  pendingFaithAction: null,
  pendingSurface: null,
  pendingFaithChoices: [],
  pendingGodCard: null,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingStep11: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});
store.getState().selectAction('step');
const afterDeclaration = store.getState();
const freeAttackLog = afterDeclaration.logs.find(entry =>
  entry.text.includes('Свободные Атаки'),
);
console.log('engaged flight-2', freeAttackLog?.text ?? 'нет');
if (!freeAttackLog) {
  throw new Error('Полёт-2 ошибочно отменил Свободные Атаки за заявление действия');
}

// Полёт игнорирует Опасный Ландшафт в конце Активации.
const flameTerrain = new Map<string, TerrainData>([
  [hexKey(center), { type: 'flame', coverBonus: 0 }],
]);
const endFlyer = {
  ...flyer,
  position: center,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  hp: 15,
};
store.setState({
  units: base.units.map(unit =>
    unit.id === endFlyer.id
      ? endFlyer
      : {
          ...unit,
          deployed: false,
          reserve: false,
          hp: 1,
          stateMarkers: [],
          statuses: [],
        },
  ),
  terrain: flameTerrain,
  whirlwinds: [],
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: endFlyer.id,
  activation: {
    unitId: endFlyer.id,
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
    startPosition: center,
    startOrientation: 0,
  },
  pendingAttack: null,
  pendingAttackStage: null,
  pendingStep11: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});

store.getState().finishActivation();
const afterEnd = store.getState();
const finished = afterEnd.units.find(unit => unit.id === endFlyer.id)!;
console.log(
  'end hazard',
  finished.hp,
  finished.stateMarkers,
  afterEnd.logs.filter(entry => entry.text.includes('Опасный ландшафт')).length,
);
if (finished.hp !== 15 || finished.stateMarkers.includes('burning')) {
  throw new Error('Полёт получил эффект Опасного Ландшафта в конце Активации');
}

console.log('OK flight');
