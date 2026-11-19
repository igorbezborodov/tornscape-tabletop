/**
 * «Помеха» играется защищающимся после Броска Атаки соперника:
 * в этот момент должно открываться окно Карт Богов, иначе рука
 * заблокирована фразой «Сейчас ход другого игрока».
 */
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 6,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 2, agility: 0 },
  attackTiles: [],
  points: 50,
});

const interference: GodCardInput = {
  slug: 'interference',
  name: 'Помеха',
  faithCost: 3,
  domains: ['creation'],
  tags: ['Торгвар'],
  rarity: 'uncommon',
  limit: 2,
  conditionText:
    'После совершения броска кубиков для определения успеха Действия: Атаки.',
  effectText: 'Игрок перебрасывает все успешные Кубики Атаки.',
  imageUrl: null,
};

useGameStore.getState().startGameWithRosters(
  [unit('p1-attacker', 'player1')],
  [unit('p2-defender', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const defender = base.units.find(item => item.player === 'player2')!;

useGameStore.setState({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 6,
    maxHp: 6,
  })),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: [interference] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 3, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 0, player2: 3 },
  pendingAttackStage: {
    ctx: {
      action: {
        id: 'test-attack',
        name: 'Выстрел',
        kind: 'rangedAttack',
        timeCost: 1,
        range: 3,
        damage: 2,
        pool: { attack: 3, mastery: 0, agility: 0 },
      },
      kind: 'ranged',
      defender: {
        name: defender.name,
        size: defender.size,
        defensePool: defender.defensePool,
      },
    },
    targetName: defender.name,
    steps: [],
    attackDice: [
      { id: 'die-1', type: 'attack', face: 'success' },
      { id: 'die-2', type: 'attack', face: 'success' },
    ],
    defenseDice: [],
    phase: 'attackAgility',
    attackerId: attacker.id,
    targetId: defender.id,
  } as never,
  godReactionWindow: null,
  godReactionSkipKey: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  selectionStack: [],
  godStack: [],
  logs: [],
  matchFinished: false,
} as never);

// Атакующий завершает Шаг 2 — защищающийся получает окно «После Броска Атаки».
useGameStore.getState().continueAttack(false);
let state = useGameStore.getState();
if (
  state.godReactionWindow?.player !== 'player2' ||
  state.godReactionWindow.timing !== 'combat' ||
  !/После Броска Атаки/.test(state.godReactionWindow.title)
) {
  throw new Error(
    `Окно «После Броска Атаки» не открылось: ${JSON.stringify(state.godReactionWindow)}`,
  );
}
if (!state.godCardStatus('interference').allowed) {
  throw new Error(
    `«Помеха» заблокирована внутри окна: ${state.godCardStatus('interference').reason}`,
  );
}

// Защищающийся выбирает карту прямо в ход соперника.
useGameStore.getState().prepareGodCard('interference');
state = useGameStore.getState();
if (
  state.pendingGodCard?.slug !== 'interference' ||
  state.pendingGodCardPlayer !== 'player2'
) {
  throw new Error('«Помеха» не подготовлена к розыгрышу защищающимся');
}

useGameStore.getState().playGodCard();
state = useGameStore.getState();
if (state.godStack.length !== 1 || state.godStack[0]!.player !== 'player2') {
  throw new Error('«Помеха» не попала в стек розыгрыша');
}
if ((state.faithByDomain.player2.torgvar ?? 0) !== 0) {
  throw new Error('За «Помеху» не списаны Маркеры Веры');
}

// Оба игрока пропускают ответ; карта разрешается и перебрасывает успехи.
useGameStore.getState().passGodPriority();
useGameStore.getState().passGodPriority();
state = useGameStore.getState();
if (!state.pendingAttackStage?.steps.some(step => step.title === 'Помеха')) {
  throw new Error(
    `Эффект «Помехи» не применился: ${JSON.stringify(state.pendingAttackStage?.steps)}`,
  );
}
if (!state.godReactionWindow) {
  throw new Error('Окно Карт Богов закрылось до ответа защищающегося');
}

// Окно закрывается штатно, и атака больше не ждёт Карт Богов.
useGameStore.setState({ pendingAttackStage: null });
useGameStore.getState().passGodReactionWindow();
if (useGameStore.getState().godReactionWindow) {
  throw new Error('Окно Карт Богов не закрылось');
}

console.log('OK: «Помеха» разыгрывается после Броска Атаки соперника');
