/**
 * Помощник связки без живого Лидера должен активироваться самостоятельно,
 * а не пропускать Ход и не удерживать Фазу IV.
 */
import { legalCommandsFor } from '../src/agent/legal';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'orphan-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const unit = (
  id: string,
  name: string,
  linkRole?: 'leader' | 'member',
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'orphan-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [melee],
  points: 50,
  isLeader: linkRole === 'leader',
  ...(linkRole
    ? { linkGroupId: 'orphan-group', linkRole }
    : {}),
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [
    unit('p1-leader', 'Лидер связки', 'leader'),
    unit('p1-orphan', 'Гомункул Помощник', 'member'),
  ],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const leader = base.units.find(item => item.name === 'Лидер связки')!;
const orphan = base.units.find(item => item.name === 'Гомункул Помощник')!;
const enemy = base.units.find(item => item.name === 'Враг')!;
const plain = base.grid.filter(hex => !base.terrain.has(hexKey(hex)));
const positions = plain.filter(hex => {
  const point = { q: hex.q, r: hex.r };
  return !base.whirlwinds.some(
    whirlwind =>
      whirlwind.position.q === point.q && whirlwind.position.r === point.r,
  );
});
store.setState({
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: enemy.id,
  units: base.units.map((item, index) => ({
    ...item,
    deployed: true,
    reserve: false,
    position: positions[index] ?? item.position,
    activated: item.id === enemy.id,
    hp: item.id === leader.id ? 0 : item.hp,
    dead: item.id === leader.id,
    timeMarkers: 0,
    defenseBonus: 0,
    defenseAgilityBonus: 0,
  })),
  activation: {
    unitId: enemy.id,
    owner: 'player2',
    controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: enemy.position,
  },
  selectionStack: [],
});
store.getState().finishActivation();
let state = store.getState();
if (state.activation) {
  throw new Error('Активация врага не завершилась');
}
if (state.phase !== 'activation' || state.currentPlayer !== 'player1') {
  throw new Error(
    `Очередь не перешла к помощнику: ${state.currentPlayer}, ${state.phase}`,
  );
}
const legal = legalCommandsFor(state, 'player1');
if (
  !legal.some(
    command =>
      command.type === 'beginActivation' && command.unitId === orphan.id,
  )
) {
  throw new Error('Бот не видит Активацию помощника без живого Лидера');
}

store.getState().beginActivation(orphan.id);
state = store.getState();
if (state.activation?.unitId !== orphan.id) {
  throw new Error('Помощник без живого Лидера не смог начать Активацию');
}
if (state.pendingActivationGroupId) {
  throw new Error('Одинокий помощник ошибочно удерживает окно связанной группы');
}

store.getState().finishActivation();
state = store.getState();
if (state.phase !== 'whirlwindMovement') {
  throw new Error(`Ожидалась Фаза V, получена ${state.phase}`);
}
if (
  !state.logs.some(
    entry =>
      entry.text.includes('Все миниатюры активированы') ||
      entry.text.includes('следующая активация') ||
      entry.text.includes('Следующая активация'),
  )
) {
  throw new Error('Нет журнальной записи о завершении Активации');
}
console.log('linked-orphan-smoke: ok');
