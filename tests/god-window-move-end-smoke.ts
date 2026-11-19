/**
 * «Пламенная Земля»: после Шага/Бега вражеской миниатюры без Полёта
 * защищающийся получает окно Карт Богов, а активный игрок не может
 * продолжать Активацию, пока окно не закрыто.
 */
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 2, agility: 0 },
  attackTiles: [],
  points: 50,
});

const flamingEarth: GodCardInput = {
  slug: 'flaming_earth',
  name: 'Пламенная Земля',
  faithCost: 3,
  domains: ['destruction'],
  tags: ['Отраакс'],
  rarity: 'common',
  limit: 3,
  conditionText:
    'После совершения действия Шаг или Бег Вражеской Миниатюрой без Полета.',
  effectText:
    'Миниатюра совершает бросок 1 за каждый пройденный Гекс.',
  imageUrl: null,
};

useGameStore.getState().startGameWithRosters(
  [unit('p1-runner', 'player1')],
  [unit('p2-holder', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const runner = base.units.find(item => item.player === 'player1')!;
const holder = base.units.find(item => item.player === 'player2')!;

useGameStore.setState({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
  })),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: [flamingEarth] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 3, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 0, player2: 3 },
  pendingFaithChoices: [],
  selectionStack: [],
  godStack: [],
  godReactionWindow: null,
  godReactionSkipKey: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  logs: [],
  matchFinished: false,
} as never);

useGameStore.getState().beginActivation(runner.id);
useGameStore.getState().selectAction('step');
let state = useGameStore.getState();
const reachable = state.activation?.reachable ?? [];
if (reachable.length === 0) {
  throw new Error('После «Шаг» нет доступных Гексов');
}
const destination = reachable[0]!;
if (!useGameStore.getState().moveActiveUnit(destination)) {
  throw new Error('Перемещение не выполнилось');
}
state = useGameStore.getState();
if (
  state.godReactionWindow?.player !== 'player2' ||
  state.godReactionWindow.timing !== 'moveEnd' ||
  !/Шаг\/Бег/.test(state.godReactionWindow.title)
) {
  throw new Error(
    `Окно «Пламенной Земли» не открылось: ${JSON.stringify(state.godReactionWindow)}`,
  );
}
const fireStatus = state.godCardStatus('flaming_earth');
if (!fireStatus.allowed) {
  throw new Error(
    `«Пламенная Земля» заблокирована в окне: ${fireStatus.reason}`,
  );
}

// Активный игрок не может продолжать Активацию, пока окно открыто.
useGameStore.getState().selectAction('step');
if (useGameStore.getState().activation?.selectedActionId) {
  throw new Error('Активный игрок продолжил Действие при открытом окне');
}
if (useGameStore.getState().moveActiveUnit(reachable[0]!)) {
  // Повторный moveActiveUnit может вернуть false из-за отсутствия reachable,
  // но при открытом окне он обязан быть заблокирован.
  throw new Error('Перемещение прошло при открытом окне Карт Богов');
}
if (!useGameStore.getState().godReactionWindow) {
  throw new Error('Окно Карт Богов закрылось само');
}

useGameStore.getState().passGodReactionWindow();
if (useGameStore.getState().godReactionWindow) {
  throw new Error('Окно «Пламенной Земли» не закрылось');
}

// «Чемпион»-проверка цели эффекта: карта запомнила последний Шаг.
const lastMove = useGameStore.getState().lastMove;
if (!lastMove || lastMove.unitId !== runner.id || lastMove.hexes <= 0) {
  throw new Error('Движение не записано в lastMove для эффекта карты');
}

console.log('OK: окно «Пламенной Земли» после Шага работает');
