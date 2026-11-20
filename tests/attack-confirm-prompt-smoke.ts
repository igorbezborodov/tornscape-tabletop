/**
 * Подтверждение атаки двухфазное: первый confirm запоминает цель, второй
 * запускает броски. Окно между ними обязано оставаться attackConfirm —
 * иначе бот снова выбирает цель, сбрасывает подтверждение и зацикливается.
 */
import { promptFor } from '../src/agent/prompts';
import { useAgentConfigStore } from '../src/agent/configStore';
import { useGameStore } from '../src/store/gameStore';
import type { RosterUnitInput } from '../src/types/game';

const attackTile = {
  id: 'test-attack',
  name: 'Удар',
  kind: 'meleeAttack' as const,
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical' as const,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  player: 'player1' | 'player2',
): RosterUnitInput => ({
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
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [attackTile],
  points: 50,
});

useGameStore
  .getState()
  .startGameWithRosters(
    [unit('p1-attacker', 'player1')],
    [unit('p2-defender', 'player2')],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const defender = base.units.find(item => item.player === 'player2')!;

useAgentConfigStore.setState({
  controllers: {
    player1: {
      kind: 'bot',
      profile: 'balanced',
      difficulty: 'normal',
      seed: 1,
    },
    player2: {
      kind: 'bot',
      profile: 'balanced',
      difficulty: 'normal',
      seed: 2,
    },
  },
});

useGameStore.setState({
  ...base,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    timeMarkers: 3,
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
    selectedActionId: attackTile.id,
    reachable: [],
    targetIds: [defender.id],
    hazardsTriggered: [],
    selectedTargetId: defender.id,
    targetConfirmed: false,
    counterOptions: [],
    pendingCounters: [],
    startPosition: attacker.position,
    startOrientation: 0,
  } as never,
  // Окно выбора цели отсутствует: проверяем именно фазовую ветку
  // подсказки, в которой раньше терялось подтверждение.
  selectionStack: [],
  godReactionWindow: null,
  godStack: [],
  pendingGodCard: null,
  pendingAttackStage: null,
  pendingStep11: null,
  logs: [],
  matchFinished: false,
} as never);

const initialPrompt = promptFor(useGameStore.getState());
if (initialPrompt?.kind !== 'attackConfirm') {
  throw new Error(
    `До подтверждения ожидалось окно attackConfirm, получено ${initialPrompt?.kind}`,
  );
}

useGameStore.getState().confirmAttack(defender.id);
const confirmed = useGameStore.getState();
if (confirmed.activation?.targetConfirmed !== true) {
  throw new Error('Первый confirmAttack не запомнил цель');
}
if (confirmed.pendingAttackStage) {
  throw new Error('Первый confirmAttack не должен запускать броски');
}

const confirmPrompt = promptFor(confirmed);
if (confirmPrompt?.kind !== 'attackConfirm') {
  throw new Error(
    `После подтверждения цели ожидалось окно attackConfirm, получено ${confirmPrompt?.kind}: бот снова выбирает цель`,
  );
}

useGameStore.getState().confirmAttack(defender.id);
const staged = useGameStore.getState();
if (
  !staged.pendingAttackStage ||
  staged.pendingAttackStage.attackerId !== attacker.id ||
  staged.pendingAttackStage.targetId !== defender.id
) {
  throw new Error('Второй confirmAttack не запустил броски атаки');
}

console.log('OK: подтверждение атаки не сбрасывает окно в выбор цели');
