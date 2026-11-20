/**
 * Окно «Перед Броском Атаки»: sun_mark/enchant_weapon должны успеть
 * усилиться до броска. Первый confirm цели открывает окно, после
 * пропуска/розыгрыша второй confirm запускает броски.
 */
import { readFileSync } from 'node:fs';
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput, RosterUnitInput } from '../src/types/game';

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
  factionSlug: 'pre-attack-test',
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

const catalog = JSON.parse(
  readFileSync('data/option-cards.json', 'utf8'),
) as Array<GodCardInput & { kind: string }>;
const sunMark = catalog.find(card => card.slug === 'sun_mark');
if (!sunMark) throw new Error('В каталоге нет «Солнечной Метки»');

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
    targetConfirmed: true,
    counterOptions: [],
    pendingCounters: [],
    startPosition: attacker.position,
    startOrientation: 0,
  } as never,
  selectionStack: [],
  godHand: { player1: [sunMark], player2: [] },
  faithByDomain: {
    player1: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
    player2: { torgvar: 5, otraaks: 5, rouna: 5, noktiis: 5 },
  },
  faithMarkers: { player1: 20, player2: 20 },
  godReactionWindow: null,
  godStack: [],
  pendingGodCard: null,
  pendingAttackStage: null,
  pendingStep11: null,
  logs: [],
  matchFinished: false,
} as never);

// Первый confirm после подтверждения цели открывает окно, но не бросает.
useGameStore.getState().confirmAttack(defender.id, { skipReactions: true });
const windowed = useGameStore.getState();
if (
  windowed.godReactionWindow?.timing !== 'preAttack' ||
  windowed.godReactionWindow.player !== 'player1'
) {
  throw new Error(
    `Окно перед Броском Атаки не открылось: ${JSON.stringify(windowed.godReactionWindow)}`,
  );
}
if (windowed.pendingAttackStage) {
  throw new Error('Броски атаки начались до окна «Перед Броском Атаки»');
}
const preAttackPrompt = promptFor(windowed);
if (
  preAttackPrompt?.kind !== 'godCard' ||
  !preAttackPrompt.options.some(option => option.id === 'card:sun_mark')
) {
  throw new Error(
    `«Солнечная Метка» недоступна в окне перед атакой: ${JSON.stringify(preAttackPrompt)}`,
  );
}

// Пропуск окна не запускает атаку сам по себе, но и не блокирует её.
useGameStore.getState().passGodReactionWindow();
const passed = useGameStore.getState();
if (passed.godReactionWindow || passed.pendingAttackStage) {
  throw new Error('Пропуск окна не вернул атаку в ожидание подтверждения');
}
useGameStore.getState().confirmAttack(defender.id, { skipReactions: true });
const staged = useGameStore.getState();
if (!staged.pendingAttackStage) {
  throw new Error('Повторный confirm не запустил броски после окна');
}
if (staged.godReactionWindow) {
  throw new Error('Окно перед атакой открылось повторно');
}

console.log('OK: окно «Перед Броском Атаки» открывается и пропускается');
