/**
 * «В начале/конце Хода» — это общий рубеж для обоих игроков: второй игрок
 * тоже должен получать окно Карт Богов («Провидение», «Возвращение»,
 * «Порча»), иначе его рука заблокирована до конца раунда.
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

const card = (
  slug: string,
  name: string,
  faithCost: number,
  domain: 'rouna' | 'noktiis',
  conditionText: string,
  effectText: string,
): GodCardInput => ({
  slug,
  name,
  faithCost,
  domains: [domain === 'rouna' ? 'life' : 'death'],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText,
  effectText,
  imageUrl: null,
});

const providence = card(
  'providence',
  'Провидение',
  2,
  'rouna',
  'В начале Хода перед совершением Броска Инициативы.',
  'Получите +3 красный кубик при броске Инициативы.',
);
const returnCard = card(
  'return',
  'Возвращение',
  5,
  'noktiis',
  'В конце Хода.',
  'Призыв Пехотного Союзника из убитых в этом Ходу.',
);

useGameStore.getState().startGameWithRosters(
  [unit('p1-unit', 'player1'), unit('p1-unit-2', 'player1')],
  [unit('p2-unit', 'player2'), unit('p2-unit-2', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();

const stateFor = (hand: GodCardInput[], phase: 'startOfTurn' | 'endOfTurn') => ({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
  })),
  setupStage: 'complete' as const,
  phase,
  turn: 1,
  currentPlayer: 'player1' as const,
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: hand },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 2, noktiis: 5 },
  },
  faithMarkers: { player1: 0, player2: 7 },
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

// Начало Хода: окно у второго игрока.
useGameStore.setState(stateFor([providence], 'startOfTurn'));
useGameStore.getState().advancePhase();
let state = useGameStore.getState();
if (
  state.phase !== 'startOfTurn' ||
  state.godReactionWindow?.player !== 'player2' ||
  state.godReactionWindow.timing !== 'turnStart'
) {
  throw new Error(
    `Окно начала Хода не открылось: ${JSON.stringify({
      phase: state.phase,
      window: state.godReactionWindow,
    })}`,
  );
}
const providenceStatus = state.godCardStatus('providence');
if (!providenceStatus.allowed) {
  throw new Error(`«Провидение» заблокировано: ${providenceStatus.reason}`);
}
if (state.godCardStatus('return').allowed) {
  throw new Error('«Возвращение» не должно быть доступно в начале Хода');
}

useGameStore.getState().passGodReactionWindow();
useGameStore.getState().advancePhase();
state = useGameStore.getState();
if (state.phase !== 'drawGodCard') {
  throw new Error(`Фаза не сменилась после окна начала Хода: ${state.phase}`);
}

// Конец Хода открывается автоматически при входе в фазу.
const endOfTurnState = stateFor(
  [returnCard, providence],
  'whirlwindMovement',
) as Record<string, unknown> & { units: Array<Record<string, unknown>> };
useGameStore.setState({
  ...endOfTurnState,
  whirlwinds: [],
  // «Возвращению» нужна погибшая в этом Ходу Пехота [Живой].
  units: endOfTurnState.units.map(unit =>
    unit.name === 'p2-unit'
      ? {
          ...unit,
          dead: true,
          hp: 0,
          diedTurn: 1,
          keywords: ['Живой'],
          transformed: false,
        }
      : unit,
  ),
} as never);
useGameStore.getState().startWhirlwindMovement();
state = useGameStore.getState();
if (
  state.phase !== 'endOfTurn' ||
  state.godReactionWindow?.player !== 'player2' ||
  state.godReactionWindow.timing !== 'turnEnd'
) {
  throw new Error(
    `Окно конца Хода не открылось при входе в фазу: ${JSON.stringify({
      phase: state.phase,
      window: state.godReactionWindow,
    })}`,
  );
}
const returnStatus = state.godCardStatus('return');
if (!returnStatus.allowed) {
  throw new Error(`«Возвращение» заблокировано: ${returnStatus.reason}`);
}

useGameStore.getState().passGodReactionWindow();
useGameStore.getState().advancePhase();
state = useGameStore.getState();
if (state.turn !== 2 || state.phase !== 'startOfTurn') {
  throw new Error(
    `Ход не перешёл к следующему: turn ${state.turn}, phase ${state.phase}`,
  );
}
// Новый Ход тоже сразу открывает окно второго игрока («Провидение»).
if (
  state.godReactionWindow?.player !== 'player2' ||
  state.godReactionWindow.timing !== 'turnStart' ||
  state.godReactionWindow.key !== 'turnStart:2'
) {
  throw new Error(
    `Окно начала нового Хода не открылось автоматически: ${JSON.stringify(
      state.godReactionWindow,
    )}`,
  );
}
useGameStore.getState().passGodReactionWindow();
useGameStore.getState().advancePhase();
state = useGameStore.getState();
if (state.phase !== 'drawGodCard') {
  throw new Error(
    `Фаза не сменилась после окна нового Хода: ${state.phase}`,
  );
}

console.log('OK: окна начала и конца Хода открываются для обоих игроков');
