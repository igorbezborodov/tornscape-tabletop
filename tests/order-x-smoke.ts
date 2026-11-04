/**
 * «ПРИКАЗ» с переменной стоимостью X: игрок сам выбирает X, а не платит
 * ровно HP цели автоматически.
 */
import { useGameStore } from '../src/store/gameStore';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'order-x',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 20,
  faithDomains: ['noktiis'],
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-commander', 'Командир'), unit('p1-ally', 'Союзник')],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const tile: ActionTile = {
  id: 'order-x-test',
  name: 'ПРИКАЗ',
  kind: 'special',
  timeCost: 1,
  range: 2,
  description:
    'Стоимость Веры: X · Реактивация Союзника с оставшимся количеством Единиц Жизней не больше X.',
};
const base = store.getState();
const commander = base.units.find(item => item.player === 'player1')!;
const ally = base.units.find(
  item => item.player === 'player1' && item.id !== commander.id,
);
if (!ally) throw new Error('Не найден союзник для ПРИКАЗА');
store.setState({
  ...base,
  units: base.units.map(item =>
    item.id === commander.id
      ? {
          ...item,
          position: { q: 9, r: 0 },
          deployed: true,
          reserve: false,
          timeMarkers: 2,
          activated: false,
          attackTiles: [tile],
          faithDomains: ['noktiis'],
        }
      : item.id === ally.id
        ? {
            ...item,
            position: { q: 9, r: 2 },
            deployed: true,
            reserve: false,
            hp: 4,
            maxHp: 10,
            activated: true,
            timeMarkers: 0,
          }
        : { ...item, deployed: false, reserve: false },
  ),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  scenarioMarkers: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: commander.id,
  activation: {
    unitId: commander.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    selectedTargetId: null,
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 5 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 5, player2: 0 },
  pendingAbilityChoice: null,
  pendingReactivation: null,
  selectionStack: [],
  ethereal: emptyEtherealState(),
  logs: [],
  matchFinished: false,
});

store.getState().selectAction(tile.id);
let state = store.getState();
if (!state.pendingAbilityChoice?.options.some(option => option.id === ally.id)) {
  throw new Error('ПРИКАЗ не открыл выбор союзника');
}
store.getState().resolveAbilityChoice(ally.id);
state = store.getState();
if (
  !state.pendingAbilityChoice?.options.some(option => option.id === 'x:4') ||
  !state.pendingAbilityChoice?.options.some(option => option.id === 'x:5')
) {
  throw new Error(`ПРИКАЗ не предложил выбор X: ${JSON.stringify(state.pendingAbilityChoice?.options)}`);
}
if (state.faithByDomain.player1.noktiis !== 5) {
  throw new Error('ПРИКАЗ списал Веру до выбора X');
}
store.getState().resolveAbilityChoice('x:5');
state = store.getState();
if (state.faithByDomain.player1.noktiis !== 0) {
  throw new Error('ПРИКАЗ не списал выбранный X Веры');
}
if (state.pendingReactivation?.unitId !== ally.id) {
  throw new Error('ПРИКАЗ не поставил союзника в очередь реактивации');
}
if (!state.activation?.usage.actionIds.includes(tile.id)) {
  throw new Error('ПРИКАЗ не отмечен использованным');
}
if (state.activation.usage.timeSpent !== 1) {
  throw new Error('ПРИКАЗ не списал Маркер Времени');
}
const allyAfter = state.units.find(item => item.id === ally.id)!;
if (allyAfter.activated) {
  throw new Error('Цель ПРИКАЗА не переведена в реактивацию');
}

console.log('OK: «ПРИКАЗ» с X — явный выбор стоимости');
