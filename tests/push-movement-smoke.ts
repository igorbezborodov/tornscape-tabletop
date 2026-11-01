/** «Выталкивание» позволяет завершить движение на Гексе Пехоты своего размера. */
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
const unit = (id: string, name: string, ability?: string) => ({
  id,
  slug: id,
  name,
  factionSlug: 'test',
  size: 'infantry' as const,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [],
  points: 30,
  abilities: ability ? [{ name: ability, text: '' }] : [],
});
store.getState().startGameWithRosters(
  [unit('pusher', 'Толкающий', 'ВЫТАЛКИВАНИЕ')],
  [unit('target', 'Цель')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const pusherBase = base.units.find(item => item.player === 'player1')!;
const targetBase = base.units.find(item => item.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const step: ActionTile = {
  id: 'push-step',
  name: 'Шаг',
  kind: 'step',
  timeCost: 1,
  range: 3,
  pool: { attack: 0, agility: 0, mastery: 0 },
};
const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  deployed: true,
  reserve: false,
  activated: false,
  timeMarkers: 2,
  stateMarkers: [],
  statuses: [],
  attackTiles: [],
  equipment: [],
});
store.setState({
  ...base,
  units: base.units.map(item =>
    item.id === pusherBase.id
      ? { ...clean(item, center), abilities: [{ name: 'ВЫТАЛКИВАНИЕ', text: '' }], attackTiles: [step] }
      : { ...clean(item, targetHex), attackTiles: [] },
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: pusherBase.id,
  activation: {
    unitId: pusherBase.id,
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
  },
  selectionStack: [],
  pendingFreeAttackPlan: null,
  logs: [],
  matchFinished: false,
});
store.getState().selectAction(step.id);
if (store.getState().pendingFreeAttackPlan) {
  store.getState().resolveFreeAttackPlan('none');
}
const reachable = store.getState().activation?.reachable ?? [];
if (!reachable.some(hex => hexKey(hex) === hexKey(targetHex))) {
  throw new Error('Занятый Гекс не попал в доступные для Выталкивания');
}
store.getState().moveActiveUnit(targetHex);
const after = store.getState();
const pusher = after.units.find(item => item.id === pusherBase.id)!;
const target = after.units.find(item => item.id === targetBase.id)!;
if (hexKey(pusher.position) !== hexKey(targetHex)) {
  throw new Error('Выталкивающая миниатюра не заняла Гекс цели');
}
if (hexKey(target.position) === hexKey(targetHex)) {
  throw new Error('Цель не была вытолкнута');
}

console.log('OK: Выталкивание при завершении движения');
