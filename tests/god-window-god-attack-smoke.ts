/**
 * Атака, начатая Картой Бога, тоже открывает защищающемуся боевое окно
 * («Воля Света», «Укрепить Доспех»), но не перезаписывает окно, из
 * которого была разыграна сама карта.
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

const willOfLight: GodCardInput = {
  slug: 'will_of_light',
  name: 'Воля Света',
  faithCost: 2,
  domains: ['creation'],
  tags: [],
  rarity: 'common',
  limit: 3,
  conditionText: 'Перед совершением броска кубиков Защиты.',
  effectText: '+2 Защиты от огня, холода, электричества и яда.',
  imageUrl: null,
};

useGameStore.getState().startGameWithRosters(
  [unit('p1-unit', 'player1')],
  [unit('p2-defender', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const defender = base.units.find(item => item.player === 'player2')!;

const stateFor = (outerWindow: unknown) => ({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 6,
    maxHp: 6,
  })),
  setupStage: 'complete' as const,
  phase: 'activation' as const,
  currentPlayer: 'player1' as const,
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: [willOfLight] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 2, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 0, player2: 2 },
  pendingAttackStage: {
    ctx: {
      action: {
        id: 'god-test-attack',
        name: 'Атака Карты Бога',
        kind: 'rangedAttack',
        timeCost: 1,
        range: 3,
        damage: 2,
        pool: { attack: 3, mastery: 0, agility: 0 },
      },
      kind: 'ranged',
      godCardAttack: true,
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
    phase: 'attackerReroll',
    role: 'god',
    attackerId: attacker.id,
    targetId: defender.id,
  } as never,
  pendingGodAttack: null,
  godReactionWindow: outerWindow,
  godReactionSkipKey: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  selectionStack: [],
  godStack: [],
  logs: [],
  matchFinished: false,
} as never);

// 1. Без внешнего окна защищающийся получает боевое окно.
useGameStore.setState(stateFor(null));
useGameStore.getState().continueAttack(false);
let state = useGameStore.getState();
if (
  state.godReactionWindow?.player !== 'player2' ||
  state.godReactionWindow.timing !== 'combat' ||
  !/Перед Броском Защиты/.test(state.godReactionWindow.title)
) {
  throw new Error(
    `Окно против атаки Карты Бога не открылось: ${JSON.stringify(state.godReactionWindow)}`,
  );
}
const status = state.godCardStatus('will_of_light');
if (!status.allowed) {
  throw new Error(`«Воля Света» заблокирована: ${status.reason}`);
}

// 2. Вложенная атака: внутреннее окно открывается, внешнее откладывается.
const outer = {
  player: 'player2' as const,
  timing: 'activationStart' as const,
  title: 'Начало Активации',
  key: 'outer-window',
};
useGameStore.setState(stateFor(outer));
useGameStore.getState().continueAttack(false);
state = useGameStore.getState();
if (
  state.godReactionWindow?.player !== 'player2' ||
  state.godReactionWindow.timing !== 'combat'
) {
  throw new Error(
    `Вложенное окно атаки Карты Бога не открылось: ${JSON.stringify(state.godReactionWindow)}`,
  );
}
if (
  (state.godWindowSuspended ?? []).length !== 1 ||
  state.godWindowSuspended?.[0]?.key !== 'outer-window'
) {
  throw new Error(
    `Внешнее окно не отложено: ${JSON.stringify(state.godWindowSuspended)}`,
  );
}

// Пропускаем внутреннее окно, затем убираем тестовый этап и продолжаем
// фазу — отложенное внешнее окно должно вернуться.
useGameStore.getState().passGodReactionWindow();
useGameStore.setState({ pendingAttackStage: null });
useGameStore.getState().advancePhase();
state = useGameStore.getState();
if (
  state.godReactionWindow?.key !== 'outer-window' ||
  (state.godWindowSuspended ?? []).length !== 0
) {
  throw new Error(
    `Внешнее окно не вернулось: ${JSON.stringify({
      window: state.godReactionWindow,
      suspended: state.godWindowSuspended,
    })}`,
  );
}

console.log('OK: вложенные окна атаки Карты Бога работают');
