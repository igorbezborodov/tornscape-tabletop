/**
 * Выход из Резерва проходит общий старт Активации: Регенерация и эффекты
 * начала Активации срабатывают, а Маркеров Времени на один меньше.
 */
import { createEmptySelection, expandUnitsForBattle } from '../src/lib/rosterRules';
import { reservePlacementAnchors, useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const store = useGameStore;
const selection = createEmptySelection(300);
['Лидер', 'Воин'].forEach((name, index) => {
  selection.units.push({
    unitId: `reserve-${index}`,
    slug: `reserve-${index}`,
    name,
    points: 30,
    limit: 1,
    weight: index,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${index}`,
  });
});
selection.heroName = 'Лидер';
store.getState().startGameWithRosters(
  expandUnitsForBattle(selection),
  expandUnitsForBattle(selection),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const zones = base.deploymentZones.map((item, index) => ({
  ...item,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const reserveBase = base.units.find(unit => unit.player === 'player1')!;
const reserve: Unit = {
  ...reserveBase,
  reserve: true,
  deployed: false,
  hp: 5,
  maxHp: 10,
  activated: false,
  timeMarkers: 0,
  abilities: [{ name: 'РЕГЕНЕРАЦИЯ - УРОВЕНЬ 2', text: '' }],
  attackTiles: [],
  stateMarkers: [],
  statuses: [],
  keywords: [],
  equipment: [],
};
store.setState({
  ...base,
  units: base.units.map(unit =>
    unit.id === reserve.id
      ? reserve
      : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  deploymentZones: zones,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  whirlwinds: [],
  matchFinished: false,
});
const anchor = reservePlacementAnchors(store.getState(), reserve)[0]!;
const originalRandom = Math.random;
Math.random = () => 0;
try {
  if (!store.getState().activateFromReserve(reserve.id, anchor)) {
    throw new Error('Резерв не выставлен');
  }
} finally {
  Math.random = originalRandom;
}
const state = store.getState();
const after = state.units.find(unit => unit.id === reserve.id)!;
console.log('reserve start', after.hp, after.timeMarkers, state.activation?.unitId);
if (after.hp <= 5) {
  throw new Error('Регенерация не сработала при выходе из Резерва');
}
if (after.timeMarkers !== 1) {
  throw new Error(`Ожидался 1 Маркер Времени, получено ${after.timeMarkers}`);
}
if (!state.activation || state.activation.unitId !== reserve.id) {
  throw new Error('Резерв не начал Активацию');
}

console.log('OK: Резерв проходит Регенерацию и общий старт Активации');
