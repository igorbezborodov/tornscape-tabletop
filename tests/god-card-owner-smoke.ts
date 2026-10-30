/** Карту, разыгранную человеком в окне Активации бота, должен разрешать он сам. */
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';

const store = useGameStore;
store.getState().startGameWithRosters(
  [{ id: 'p1', name: 'Человек', size: 'infantry', maxHp: 10, movement: 3, runMovement: 6, defensePool: { defense: 1, agility: 1 }, attackTiles: [], points: 50, isLeader: true }],
  [{ id: 'p2', name: 'Бот', size: 'infantry', maxHp: 10, movement: 3, runMovement: 6, defensePool: { defense: 1, agility: 1 }, attackTiles: [], points: 50, isLeader: true }],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const card = {
  slug: 'lightning', name: 'Молния', kind: 'spell' as const, points: null,
  faithCost: 2, domains: ['creation'], rarity: 'common' as const, limit: 3,
  tags: ['Торгвар'],
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает маркер Оглушение. Провести Атаку: 1 1',
  imageUrl: null,
};
store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  godPriority: 'player2',
  godHand: { player1: [card], player2: [] },
  godStack: [],
  godPasses: 0,
  godReactionWindow: {
    player: 'player1',
    timing: 'activationStart',
    title: 'Начало Активации',
    key: 'test-window',
  },
  faithByDomain: {
    player1: { torgvar: 5, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 5, player2: 0 },
  units: base.units.map(unit => ({ ...unit, deployed: true, reserve: false })),
  activeUnitId: base.units.find(unit => unit.player === 'player2')!.id,
  activation: {
    unitId: base.units.find(unit => unit.player === 'player2')!.id,
    owner: 'player2', controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
  },
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  selectionStack: [],
});
store.getState().prepareGodCard('lightning');
let state = store.getState();
if (state.pendingGodCardPlayer !== 'player1') {
  throw new Error(`Владелец Карты Бога определён как ${state.pendingGodCardPlayer}`);
}
const prompt = promptFor(state);
if (prompt?.kind !== 'godCard' || prompt.player !== 'player1') {
  throw new Error(`Цель Карты Бога выбирает ${prompt?.player}, а не player1`);
}
store.getState().playGodCard(state.units.find(unit => unit.player === 'player2')!.id);
state = store.getState();
if (state.godStack[0]?.player !== 'player1') {
  throw new Error('Карта ушла в стек от имени бота');
}

console.log('god-card-owner-smoke: ok');
