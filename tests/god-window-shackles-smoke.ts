/**
 * «Оковы Света» должны открывать окно в начале Активации вражеской
 * Пехоты/Крупной Пехоты — и не открывать для Огромной или Союзной.
 */
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

const unit = (
  id: string,
  player: 'player1' | 'player2',
  size: 'infantry' | 'largeInfantry' | 'big' | 'huge' = 'infantry',
): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size,
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 2, agility: 0 },
  attackTiles: [],
  points: 50,
});

const shackles: GodCardInput = {
  slug: 'shackles_of_light',
  name: 'Оковы Света',
  faithCost: 4,
  domains: ['creation'],
  tags: ['Торгвар'],
  rarity: 'common',
  limit: 3,
  conditionText:
    'В начале Активации Вражеской Пехотной или Крупной Пехотной Миниатюры.',
  effectText: 'Миниатюра немедленно заканчивает свою Активацию.',
  imageUrl: null,
};

useGameStore.getState().startGameWithRosters(
  [unit('p1-infantry', 'player1')],
  [unit('p2-holder', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const p1 = base.units.find(item => item.player === 'player1')!;
const p2 = base.units.find(item => item.player === 'player2')!;

const stateFor = (activeSize: 'infantry' | 'largeInfantry' | 'huge') => ({
  ...base,
  units: base.units.map(item => {
    if (item.id === p1.id) {
      return {
        ...item,
        size: activeSize,
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
      };
    }
    return { ...item, deployed: true, reserve: false, hp: 10, maxHp: 10 };
  }),
  setupStage: 'complete' as const,
  phase: 'activation' as const,
  currentPlayer: 'player1' as const,
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: [shackles] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 4, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 0, player2: 4 },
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

// Пехотная цель: окно открывается, карта доступна.
useGameStore.setState(stateFor('infantry'));
useGameStore.getState().beginActivation(p1.id);
let state = useGameStore.getState();
if (state.godReactionWindow?.player !== 'player2') {
  throw new Error(
    `«Оковы Света» не открыли окно для Пехоты: ${JSON.stringify(state.godReactionWindow)}`,
  );
}
const infantryStatus = state.godCardStatus('shackles_of_light');
if (!infantryStatus.allowed) {
  throw new Error(
    `«Оковы Света» заблокированы в окне: ${infantryStatus.reason}`,
  );
}

// Крупная Пехота тоже подходит.
useGameStore.setState(stateFor('largeInfantry'));
useGameStore.getState().beginActivation(p1.id);
if (useGameStore.getState().godReactionWindow?.player !== 'player2') {
  throw new Error('«Оковы Света» не открыли окно для Крупной Пехоты');
}

// Огромная цель: окно не открывается.
useGameStore.setState(stateFor('huge'));
useGameStore.getState().beginActivation(p1.id);
if (useGameStore.getState().godReactionWindow) {
  throw new Error('«Оковы Света» открыли окно для Огромной миниатюры');
}

console.log('OK: «Оковы Света» открывают окно только для Пехоты');
