/**
 * «Удар Щитом» бьёт только Миниатюры своего размера или меньше.
 */
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, MiniSize, RosterUnitInput } from '../src/types/game';

const shieldStrike: ActionTile = {
  id: 'shield-strike',
  name: 'УДАР ЩИТОМ',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 0,
  damageType: 'physical',
  pool: { attack: 2, agility: 1, mastery: 0 },
  noDamageAttack: true,
  push: 1,
};

const unit = (id: string, extra: Partial<RosterUnitInput> = {}): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 12,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  ...extra,
});

useGameStore.getState().startGameWithRosters(
  [unit('shield-attacker', { attackTiles: [shieldStrike] }), unit('shield-ally')],
  [unit('shield-target')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
if (!center) throw new Error('Нет центра Гексона для теста');

const canTarget = (
  attackerSize: MiniSize,
  targetSize: MiniSize,
): boolean => {
  useGameStore.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: null,
    activation: null,
    units: base.units.map(entry =>
      entry.name === 'shield-attacker'
        ? {
            ...entry,
            size: attackerSize,
            position: center,
            deployed: true,
            reserve: false,
            activated: false,
            attackTiles: [shieldStrike],
            timeMarkers: 2,
            hp: 12,
            maxHp: 12,
          }
        : entry.name === 'shield-target'
          ? {
              ...entry,
              size: targetSize,
              position: center,
              deployed: true,
              reserve: false,
              activated: false,
              hp: 12,
              maxHp: 12,
            }
          : { ...entry, deployed: false },
    ),
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const attacker = useGameStore
    .getState()
    .units.find(entry => entry.name === 'shield-attacker')!;
  const target = useGameStore
    .getState()
    .units.find(entry => entry.name === 'shield-target')!;
  useGameStore.getState().beginActivation(attacker.id);
  useGameStore.getState().selectAction(shieldStrike.id);
  return (useGameStore.getState().activation?.targetIds ?? []).includes(
    target.id,
  );
};

const cases: Array<[MiniSize, MiniSize, boolean]> = [
  ['infantry', 'infantry', true],
  ['infantry', 'largeInfantry', false],
  ['infantry', 'big', false],
  ['largeInfantry', 'infantry', true],
  ['largeInfantry', 'largeInfantry', true],
  ['largeInfantry', 'big', false],
  ['big', 'largeInfantry', true],
  ['big', 'big', true],
  ['big', 'huge', false],
  ['huge', 'big', true],
];

for (const [attackerSize, targetSize, expected] of cases) {
  const actual = canTarget(attackerSize, targetSize);
  if (actual !== expected) {
    throw new Error(
      `${attackerSize} → ${targetSize}: ожидалось ${expected ? 'можно' : 'нельзя'}, получено ${actual ? 'можно' : 'нельзя'}`,
    );
  }
}

console.log('OK: Удар Щитом ограничен размером');
