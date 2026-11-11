/**
 * Старое сохранение могло держать подтверждённую атаку по цели, которая
 * после исправления видимости оказалась в Слепой Зоне стрелка у Вихря.
 * При загрузке такой выбор должен быть снят.
 */
import { createWhirlwind } from '../src/lib/whirlwinds';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const unit = (id: string, size: 'infantry' | 'largeInfantry'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size,
  maxHp: 6,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
});
const ranged: ActionTile = {
  id: 'test-ranged',
  name: 'Тестовый выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 2,
  damageType: 'electric',
  pool: { attack: 2, mastery: 0, agility: 0 },
};

useGameStore.getState().startGameWithRosters(
  [unit('target', 'infantry')],
  [unit('attacker', 'largeInfantry')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player2')!;
const target = base.units.find(item => item.player === 'player1')!;
const whirlwind = createWhirlwind({ q: 11, r: -6 }, { domain: 'torgvar' });

useGameStore.setState({
  ...base,
  terrain: new Map(),
  whirlwinds: [whirlwind],
  units: base.units.map(item =>
    item.id === attacker.id
      ? {
          ...item,
          size: 'largeInfantry',
          orientation: 0,
          position: { q: 9, r: -7 },
          deployed: true,
          reserve: false,
          hp: 6,
          maxHp: 6,
          attackTiles: [ranged],
        }
      : item.id === target.id
        ? {
            ...item,
            size: 'infantry',
            position: { q: 14, r: -6 },
            deployed: true,
            reserve: false,
            hp: 6,
            maxHp: 6,
          }
        : item,
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player2',
    controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: ranged.id,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    selectedTargetId: target.id,
    targetConfirmed: true,
    humanReactionPending: 'player1',
    counterOptions: [],
    pendingCounters: [],
  },
  selectionStack: [
    {
      id: 'test-attack-target',
      kind: 'unit',
      title: 'Выберите цель',
      required: true,
      options: [{ id: target.id, label: target.name }],
      payload: { purpose: 'attackTarget' },
    },
  ],
  pendingAttackStage: null,
  pendingStep11: null,
  logs: [],
  matchFinished: false,
} as never);

const snapshot = useGameStore.getState() as unknown as Record<string, unknown>;
useGameStore.getState().hydrateGame(snapshot);
const after = useGameStore.getState();
if (after.activation?.selectedActionId) {
  throw new Error('Загрузка оставила атаку по невидимой цели');
}
if (
  after.activation?.selectedTargetId ||
  after.activation?.targetConfirmed ||
  after.activation?.humanReactionPending
) {
  throw new Error('Загрузка оставила подтверждение/Реакцию нелегальной цели');
}
if (
  after.selectionStack.some(
    request => request.payload?.purpose === 'attackTarget',
  )
) {
  throw new Error('Загрузка оставила окно выбора нелегальной цели');
}
if (!after.logs.some(entry => /больше не видна или вне дальности/.test(entry.text))) {
  throw new Error('Загрузка не записала причину снятия атаки');
}

console.log('OK: сохранение с нелегальной целью атаки исправлено при загрузке');
