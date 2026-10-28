import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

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
const wormBase = base.units.find(unit => unit.player === 'player1')!;
const enemyBase = base.units.find(unit => unit.player === 'player2')!;
const gridKeys = new Set(base.grid.map(hex => `${hex.q},${hex.r}`));
const center = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex =>
    hexNeighbors(hex).every(next => gridKeys.has(`${next.q},${next.r}`)),
  )!;
// Большая миниатюра выходит только на центр Гексона; враг стоит там же,
// чтобы проверить выталкивание при выходе.
const enemyHex = center;

const surf: ActionTile = {
  id: 'lindwurm-surface',
  name: 'Выйти на поверхность',
  kind: 'surface',
  timeCost: 0,
  range: 2,
  reaction: false,
};
const worm: Unit = {
  ...wormBase,
  name: 'Линдвурм Терновника Голова',
  size: 'big',
  position: center,
  deployed: false,
  reserve: false,
  underground: true,
  burrowOrigin: center,
  burrowOriginOrientation: 0,
  hp: 30,
  maxHp: 30,
  activated: false,
  stateMarkers: [],
  statuses: [],
  keywords: [],
  abilities: [
    { name: 'СОТРЯСЕНИЕ ЗЕМЛИ', text: '' },
    { name: 'СОСТАВНАЯ МИНИАТУРА', text: '' },
  ],
  attackTiles: [surf],
  timeMarkers: 1,
  equipment: [],
};
const enemy: Unit = {
  ...enemyBase,
  position: enemyHex,
  deployed: true,
  reserve: false,
  underground: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
  attackTiles: [],
  defensePool: { defense: 0, agility: 0 },
  equipment: [],
};

store.setState({
  units: base.units.map(unit =>
    unit.id === worm.id
      ? worm
      : unit.id === enemy.id
        ? enemy
        : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  terrain: new Map(),
  scenarioMarkers: [
    {
      id: `lindwurm-tail-${worm.id}`,
      kind: 'lindwurmTail',
      position: center,
      owner: worm.player,
      carrierUnitId: null,
      revealed: true,
    },
  ],
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: worm.id,
  activation: {
    unitId: worm.id,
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
  },
  pendingSurface: null,
  pendingAttackStage: null,
  pendingStep11: null,
  defenseChoice: 'defend',
  matchFinished: false,
});

store.getState().selectAction(surf.id);
const pending = store.getState().pendingSurface;
console.log('surface options', pending?.options.length, 'enemy hex allowed', pending?.options.some(hex => hex.q === enemyHex.q && hex.r === enemyHex.r));
if (!pending) throw new Error('Окно Выхода не открылось');
if (!pending.options.some(hex => hex.q === enemyHex.q && hex.r === enemyHex.r)) {
  throw new Error('Выход на занятый Гекс не разрешён Линдвурму');
}

Math.random = () => 0;
if (!store.getState().resolveSurfacePlacement(enemyHex)) {
  throw new Error('Выход на поверхность не разрешился');
}
const state = store.getState();
const wormAfter = state.units.find(unit => unit.id === worm.id)!;
const enemyAfter = state.units.find(unit => unit.id === enemy.id)!;
console.log(
  'lindwurm surface',
  wormAfter.underground,
  enemyAfter.position,
  enemyAfter.hp,
  state.scenarioMarkers.some(marker => marker.kind === 'lindwurmTail'),
  state.logs.some(entry => entry.text.includes('Сотрясение Земли')),
);
if (wormAfter.underground) throw new Error('Линдвурм не вышел на поверхность');
if (enemyAfter.position.q === enemyHex.q && enemyAfter.position.r === enemyHex.r) {
  throw new Error('Врага не вытолкнули');
}
if (enemyAfter.hp >= 10) throw new Error('Сотрясение Земли не нанесло урон');
if (state.scenarioMarkers.some(marker => marker.kind === 'lindwurmTail')) {
  throw new Error('Хвост не убран после выхода');
}
if (!state.logs.some(entry => entry.text.includes('Сотрясение Земли'))) {
  throw new Error('Нет записи о Сотрясении Земли');
}

console.log('OK lindwurm');
