import { hexDistance, hexKey, hexNeighbors } from '../src/lib/hex';
import { cardActionToTile } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const parsedRush = cardActionToTile({
  source: 'front',
  row: 1,
  sortOrder: 0,
  name: 'ЯРОСТНЫЙ РЫВОК',
  kind: 'action',
  timeCost: 2,
  costGems: 2,
  range: null,
  damage: null,
  damageType: null,
  pool: { attack: 0, mastery: 0, agility: 0 },
  properties: [],
  text: 'Может совершить движение на дистанцию 7 Гексов, после чего использовать Действие Атака Ближнего Боя.',
} as never);
if (
  parsedRush.kind !== 'rush' ||
  parsedRush.range !== 7 ||
  parsedRush.rushAttackNames?.join('|') !== 'Атака Ближнего Боя'
) {
  throw new Error(
    `Разбор «Яростного рывка»: ${parsedRush.kind}, ${parsedRush.range}, ${parsedRush.rushAttackNames?.join('|')}`,
  );
}

const melee: ActionTile = {
  id: 'rush-test-melee',
  name: 'УДАР ТОПОРАМИ',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
};
const rush: ActionTile = {
  id: 'rush-test',
  name: 'ЯРОСТНЫЙ РЫВОК',
  kind: 'rush',
  timeCost: 2,
  range: 7,
  rushAttackNames: ['Атака Ближнего Боя'],
};
const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'rush-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: id.startsWith('p1') ? [melee, rush] : [],
  points: 30,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-rush', 'Бегун')],
  [unit('p2-target', 'Цель')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.find(item => item.player === 'player1')!;
const p2 = base.units.find(item => item.player === 'player2')!;
const gridKeys = new Set(base.grid.map(hexKey));
const start = base.grid[0]!;
const mid = hexNeighbors(start).find(hex => gridKeys.has(hexKey(hex)))!;
const end = hexNeighbors(mid).find(
  hex => gridKeys.has(hexKey(hex)) && hexKey(hex) !== hexKey(start),
)!;
if (hexDistance(start, end) !== 2) {
  throw new Error('Не удалось построить маршрут длиной 2');
}

store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(item =>
    item.id === p1.id
      ? { ...item, position: start, deployed: true, reserve: false }
      : { ...item, position: end, deployed: true, reserve: false },
  ),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  selectionStack: [],
  matchFinished: false,
});

store.getState().beginActivation(p1.id);
store.getState().selectAction(rush.id);
let state = store.getState();
if (state.activation?.selectedActionId !== rush.id) {
  throw new Error('«Яростный рывок» не открыл выбор маршрута');
}
if (!state.activation.reachable.some(hex => hexKey(hex) === hexKey(mid))) {
  throw new Error('Промежуточный Гекс не входит в доступные для рывка');
}

const moved = store.getState().moveActiveUnit(mid, [start, mid]);
if (!moved) throw new Error('Перемещение «Яростным рывком» не применилось');
state = store.getState();
const runner = state.units.find(item => item.id === p1.id)!;
const followUp = runner.temporaryActionTiles?.find(tile =>
  tile.id.startsWith(`rush:${rush.id}:`),
);
if (!followUp) {
  throw new Error('После рывка не появилась разрешённая Атака');
}
if (followUp.kind !== 'meleeAttack' || followUp.timeCost !== 0) {
  throw new Error(`Неверная Атака после рывка: ${followUp.kind}, ◆${followUp.timeCost}`);
}
if (runner.timeMarkers !== 0) {
  throw new Error(`Рывок списал неверное число Маркеров Времени: ${runner.timeMarkers}`);
}

store.getState().selectAction(followUp.id);
state = store.getState();
if (!state.activation?.targetIds.includes(p2.id)) {
  throw new Error('После рывка цель не попала в доступные для Атаки');
}

console.log('OK: «Яростный рывок» двигает и открывает Атаку после движения');
