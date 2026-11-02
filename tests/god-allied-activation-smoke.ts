/**
 * «В начале Активации Союзной Миниатюры» должно быть доступно активному
 * игроку даже когда одновременно открыто окно Карт Богов для оппонента.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Лидер ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const ghostGate: GodCardInput = {
  slug: 'ghost_gate',
  name: 'Призрачные Врата',
  faithCost: 6,
  domains: ['death'],
  tags: ['Ноктиис'],
  rarity: 'rare',
  limit: 1,
  conditionText: 'В начале Активации Союзной Миниатюры.',
  effectText:
    'Выберите Гексон на игровом поле. Все Миниатюры в этом Гексоне проходят Проверку Уклонения.',
};

const enemyWindowCard: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 2,
  domains: ['otraaks'],
  tags: ['Отраакс'],
  rarity: 'common',
  limit: 3,
  conditionText: 'В начале Активации Вражеской Миниатюры.',
  effectText: 'Миниатюра получает маркер Оглушен. Провести Атаку: 1 1',
};

useGameStore.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;
useGameStore.setState(state => ({
  ...state,
  units: state.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
  })),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [ghostGate], player2: [enemyWindowCard] },
  godStack: [],
  godReactionWindow: null,
  godPriority: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  selectionStack: [],
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 6 },
    player2: { torgvar: 0, otraaks: 2, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 6, player2: 2 },
  crystals: { player1: 0, player2: 0 },
  logs: [],
  matchFinished: false,
}));
useGameStore.getState().beginActivation(p1.id);
const window = useGameStore.getState().godReactionWindow;
if (window?.player !== 'player2') {
  throw new Error('Не открылось окно для оппонента в начале Активации');
}
const status = useGameStore.getState().godCardStatus('ghost_gate');
if (!status.allowed) {
  throw new Error(
    `«Призрачные Врата» заблокированы в свою Активацию: ${status.reason ?? '—'}`,
  );
}
useGameStore.getState().prepareGodCard('ghost_gate');
if (useGameStore.getState().pendingGodCard?.slug !== 'ghost_gate') {
  throw new Error('«Призрачные Врата» не подготовились к розыгрышу');
}
console.log('god-allied-activation-smoke: ok');
