/**
 * Бот должен сам разыгрывать Карту Бога в окне начала Активации врага,
 * а после разрешения — закрывать окно, не зацикливаясь на второй карте.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { AgentRunner } from '../src/agent/runner';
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

const lightning: GodCardInput = {
  slug: 'lightning',
  name: 'Молния',
  faithCost: 2,
  domains: ['otraaks'],
  tags: [],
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
  units: state.units.map(unit =>
    unit.id === p1.id
      ? { ...unit, deployed: true, reserve: false, hp: 10, maxHp: 10 }
      : unit.id === p2.id
        ? { ...unit, deployed: true, reserve: false, hp: 10, maxHp: 10 }
        : unit,
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  godHand: { player1: [], player2: [lightning] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 4, rouna: 0, noktiis: 0 },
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
}));

useGameStore.getState().beginActivation(p1.id);
let state = useGameStore.getState();
if (state.godReactionWindow?.player !== 'player2') {
  throw new Error('Окно начала Активации не открылось для бота');
}

const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'human' },
    player2: {
      kind: 'bot',
      difficulty: 'normal',
      profile: 'balanced',
      seed: 3,
    },
  },
  maxSteps: 50,
  reactions: false,
});
const first = runner.step();
if (!first || !useGameStore.getState().pendingGodCard) {
  throw new Error('Бот не выбрал Карту Бога в окне активации');
}
const second = runner.step();
if (!second) throw new Error('Бот не выбрал цель Карты Бога');
state = useGameStore.getState();
if (state.godStack.length !== 1) {
  throw new Error('Карта Бога бота не попала в стек');
}

// Оба игрока пропускают ответ; карта разрешается, окно ещё открыто.
useGameStore.getState().passGodPriority();
useGameStore.getState().passGodPriority();
for (
  let guard = 0;
  guard < 24 && useGameStore.getState().pendingAttackStage;
  guard += 1
) {
  const currentPrompt = promptFor(useGameStore.getState());
  if (currentPrompt?.kind === 'attackStage' && currentPrompt.player === 'player2') {
    runner.step();
  } else {
    // Защиту цели-человека в тесте проходит сам игрок.
    useGameStore.getState().continueAttack(true);
  }
}
state = useGameStore.getState();
if (state.godStack.length !== 0 || !state.godReactionWindow) {
  throw new Error('Окно Карт Богов не вернулось после разрешения карты');
}

const third = runner.step();
if (
  !third ||
  third.command.type !== 'promptOption' ||
  third.command.optionId !== 'pass'
) {
  throw new Error('Бот попытался разыграть вторую карту в том же окне');
}
if (useGameStore.getState().godReactionWindow) {
  throw new Error('Окно Карт Богов не закрылось после карты бота');
}
console.log('agent-god-window-smoke: ok');

// В очереди остаётся цель атаки по площади, пока разыгрывается ответ.
const area = { attackerId: p1.id, targetId: p2.id, targetName: p2.name,
  areaLabel: 'Атака по площади', attackDice: [], defenseDice: [] } as typeof base.pendingAreaTargets[number];
const waiting = { ...base, pendingAreaTargets: [area] };
const response = promptFor({ ...waiting, pendingGodCard: lightning, pendingGodCardPlayer: 'player1' });
if (response?.kind !== 'godCard' || response.player !== 'player1' ||
    promptFor(waiting)?.kind !== 'areaTarget') throw new Error('Потерян приоритет карты перед уроном по площади');

const interrupted = {
  ...base, pendingAttackStage: { attackerId: p1.id, targetId: p2.id, phase: 'attackerReroll',
    attackDice: [], defenseDice: [] } as NonNullable<typeof base.pendingAttackStage>,
  units: [...base.units, { ...p2, id: 'bystander', hp: 0, dead: false,
    pendingDeathSave: { ability: 'zombie' as const, roll: [] } }],
};
const rescue = promptFor(interrupted);
if (rescue?.kind !== 'deathSave' || rescue.player !== 'player2' ||
    rescue.payload?.unitId !== 'bystander' ||
    promptFor({ ...interrupted, units: base.units })?.kind !== 'attackStage') {
  throw new Error('Потеряно окно спасения во время атаки');
}

// Вложенный розыгрыш Карты Бога не должен заново запускать движение,
// вызвавшее Свободную Атаку. Проверяем и обычный выход, и Портал.
for (const stage of ['move', 'portalMove']) {
  const request = { id: 'ether', kind: 'hex' as const, title: 'Выход',
    options: [{ id: 'stay', label: 'Остаться' }],
    payload: { purpose: 'ethereal', stage, unitId: p1.id, provokeFreeAttacks: true } };
  const board = { ...base, selectionStack: [request] };
  const card = promptFor({ ...board, pendingGodCard: lightning, pendingGodCardPlayer: 'player2' });
  if (card?.kind !== 'godCard' || card.player !== 'player2' || promptFor(board)?.kind !== 'selection') {
    throw new Error('Потерян приоритет карты при эфирном перемещении');
  }
  useGameStore.setState({ selectionStack: [request],
    pendingFreeAttackPlan: { kind: 'ethereal' } as NonNullable<typeof base.pendingFreeAttackPlan> });
  useGameStore.getState().chooseEtherealOption('stay');
  if (useGameStore.getState().selectionStack.at(-1) !== request) {
    throw new Error('Повторный выбор отменил уже объявленную Свободную Атаку');
  }
}
