/**
 * Второстепенная цель Атаки по Площади может перебросить Кубики Защиты
 * Ловкостью и Кристаллами Эфира до применения урона.
 */
import { useGameStore } from '../src/store/gameStore';
import type { AttackContext } from '../src/lib/combat';
import type { DieResult, RosterUnitInput } from '../src/types/game';

const unit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
});

useGameStore.getState().startGameWithRosters(
  [unit('area-attacker')],
  [unit('area-target')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(entry => entry.name === 'area-attacker')!;
const target = base.units.find(entry => entry.name === 'area-target')!;
const die = (
  id: string,
  type: DieResult['type'],
  face: DieResult['face'],
): DieResult => ({ id, type, face });

const setup = (defenseDice: DieResult[]) => {
  useGameStore.setState({
    crystals: { player1: 0, player2: 2 },
    pendingAreaTargets: [
      {
        attackerId: attacker.id,
        attackerName: attacker.name,
        targetId: target.id,
        targetName: target.name,
        tileName: 'Залп по площади',
        areaLabel: 'Атака по Площади',
        attackKind: 'ranged',
        ctx: {} as AttackContext,
        attackDice: [die('attack', 'attack', 'success')],
        defenseDice,
      },
    ],
  });
};

const originalRandom = Math.random;
Math.random = () => 0;
try {
  setup([
    die('agility', 'agility', 'success'),
    die('defense', 'defense', 'blank'),
  ]);
  useGameStore.getState().rerollAreaDefense('agility', ['defense']);
  let state = useGameStore.getState();
  const rerolled = state.pendingAreaTargets[0]?.defenseDice.find(
    item => item.id !== 'agility',
  );
  if (rerolled?.face !== 'critical') {
    throw new Error('Ловкость не перебросила защиту второстепенной цели');
  }
  if (!state.pendingAreaTargets[0]?.agilityUsed) {
    throw new Error('Ловкость не отмечена использованной');
  }

  setup([die('defense', 'defense', 'blank')]);
  useGameStore.getState().rerollAreaDefense('ether', ['defense']);
  state = useGameStore.getState();
  if (state.pendingAreaTargets[0]?.defenseDice[0]?.face !== 'critical') {
    throw new Error('Кристалл не перебросил защиту второстепенной цели');
  }
  if (state.crystals.player2 !== 1) {
    throw new Error(`Кристалл не списан: ${state.crystals.player2}`);
  }
  if (!state.pendingAreaTargets[0]?.crystalUsed) {
    throw new Error('Кристалл не отмечен использованным');
  }
} finally {
  Math.random = originalRandom;
}

console.log('area-reroll-smoke: ok');
