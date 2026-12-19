/**
 * ID окна атаки должен меняться на каждом этапе: иначе headless-раннер
 * принимает длинную серию законных фаз за зависание.
 */
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 8,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 50,
});

useGameStore.getState().startGameWithRosters(
  [unit('p1-attacker', 'player1')],
  [unit('p2-defender', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const defender = base.units.find(item => item.player === 'player2')!;

const stage = (phase: 'attackAgility' | 'attackerReroll') => ({
  attackerId: attacker.id,
  targetId: defender.id,
  phase,
  attackDice: [{ id: 'die-1', type: 'attack', face: 'success' }],
  defenseDice: [],
  steps: [],
  ctx: {
    action: {
      id: 'test-attack',
      name: 'Удар',
      kind: 'meleeAttack',
      timeCost: 1,
      range: 1,
      damage: 2,
      pool: { attack: 2, mastery: 0, agility: 0 },
    },
    kind: 'melee',
  },
});

useGameStore.setState({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 8,
    maxHp: 8,
  })),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: 'test-attack',
    reachable: [],
    targetIds: [defender.id],
    hazardsTriggered: [],
    selectedTargetId: defender.id,
    targetConfirmed: true,
    counterOptions: [],
    pendingCounters: [],
    startPosition: attacker.position,
    startOrientation: 0,
  } as never,
  pendingAttackStage: stage('attackAgility') as never,
  pendingAreaTargets: [],
  pendingStep11: null,
  godReactionWindow: null,
  godStack: [],
  pendingGodCard: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
} as never);

const first = promptFor(useGameStore.getState());
if (!first || first.kind !== 'attackStage') {
  throw new Error(`Ожидалось окно этапа атаки, получено ${first?.kind ?? 'null'}`);
}
useGameStore.setState({ pendingAttackStage: stage('attackerReroll') as never });
const second = promptFor(useGameStore.getState());
if (!second || second.kind !== 'attackStage') {
  throw new Error(`Второй этап атаки не открылся: ${second?.kind ?? 'null'}`);
}
if (first.id === second.id) {
  throw new Error(
    `ID окна атаки не меняется между этапами: ${first.id}`,
  );
}

useGameStore.setState({
  pendingAttackStage: null,
  godReactionWindow: {
    player: 'player2',
    timing: 'activationStart',
    title: 'Окно 1',
    key: 'window-1',
  },
} as never);
const windowFirst = promptFor(useGameStore.getState());
useGameStore.setState({
  godReactionWindow: {
    player: 'player2',
    timing: 'activationStart',
    title: 'Окно 2',
    key: 'window-2',
  },
} as never);
const windowSecond = promptFor(useGameStore.getState());
if (!windowFirst || !windowSecond || windowFirst.id === windowSecond.id) {
  throw new Error('ID окна Карт Богов не учитывает ключ окна');
}

// Выбор Гекса не должен повторно провоцировать атаку, пока разыгрывается «Молния».
useGameStore.setState({
  pendingGodCard: { slug: 'lightning', name: 'Молния', effectText: '' },
  pendingGodCardPlayer: 'player2',
  selectionStack: [{ id: 'vortex', title: 'Воздуховорот', kind: 'hex',
    payload: { purpose: 'ethereal', stage: 'move', player: 'player1' }, options: [] }],
} as never);
const lightning = promptFor(useGameStore.getState());
if (lightning?.kind !== 'godCard' || lightning.payload?.pendingSlug !== 'lightning') {
  throw new Error('Перемещение перекрыло выбор карты в начале активации');
}
useGameStore.setState({ pendingGodCard: null, godReactionWindow: null,
  godStack: [{ slug: 'lightning' }], godHand: { player1: [], player2: [] } } as never);
if (promptFor(useGameStore.getState())?.payload?.stackSize !== 1) {
  throw new Error('Эфирное перемещение не дождалось разрешения стека карт');
}
useGameStore.setState({ godStack: [] });
if (promptFor(useGameStore.getState())?.payload?.selectionId !== 'vortex') {
  throw new Error('После карты потерян выбор Гекса');
}

// Большой отряд выставляется подряд, когда у соперника кончились миниатюры.
const deployment = {
  ...base, setupStage: 'deployment' as const, deployingPlayer: 'player1' as const,
  units: Array.from({ length: 12 }, (_, i) => ({
    ...attacker, id: 'fighter-' + i, deployed: false, reserve: false,
  })),
};
const seen = new Set<string>();
for (const fighter of deployment.units) {
  const prompt = promptFor(deployment);
  if (prompt?.kind !== 'deployment' || seen.has(prompt.id) || promptFor(deployment)?.id !== prompt.id) {
    throw new Error('ID расстановки должен меняться только при прогрессе');
  }
  seen.add(prompt.id);
  if (seen.size % 2) fighter.deployed = true;
  else fighter.reserve = true;
}
console.log('OK: ID окон различают этапы атаки, карты и прогресс расстановки');
