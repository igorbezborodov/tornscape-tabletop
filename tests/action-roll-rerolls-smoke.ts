/**
 * Перебросы неатакующего броска действия: успехи Ловкости, Кристаллы Эфира
 * и «Карты Судьбы».
 */
import { useGameStore } from '../src/store/gameStore';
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
  [unit('roll-hero')],
  [unit('roll-enemy')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const hero = base.units.find(entry => entry.name === 'roll-hero')!;
const die = (
  id: string,
  type: DieResult['type'],
  face: DieResult['face'],
): DieResult => ({ id, type, face });
const setupRoll = (dice: DieResult[]) => {
  useGameStore.setState({
    units: base.units.map(entry => ({
      ...entry,
      deployed: true,
      hp: 10,
      maxHp: 10,
      equipment:
        entry.name === 'roll-hero'
          ? [
              {
                slug: 'fate_cards',
                name: 'Карты Судьбы',
                points: 2,
                discarded: false,
              },
            ]
          : [],
    })),
    setupStage: 'complete',
    phase: 'activation',
    activeUnitId: hero.id,
    crystals: { player1: 2, player2: 0 },
    pendingActionRoll: {
      unitId: hero.id,
      actionId: 'investigate',
      dice,
    },
    logs: [],
  });
};

const originalRandom = Math.random;
Math.random = () => 0;
try {
  // Ловкость: зелёный успех перебрасывает один красный кубик.
  setupRoll([
    die('agility-success', 'agility', 'success'),
    die('red-blank', 'attack', 'blank'),
  ]);
  useGameStore.getState().rerollActionRoll('agility', ['red-blank']);
  let state = useGameStore.getState();
  const red = state.pendingActionRoll?.dice.find(item => item.id !== 'agility-success');
  if (red?.face !== 'critical') {
    throw new Error('Ловкость не перебросила выбранный кубик');
  }
  if (!state.pendingActionRoll?.agilityUsed) {
    throw new Error('Ловкость не отмечена использованной');
  }
  const afterAgility = state.pendingActionRoll?.dice;
  useGameStore.getState().rerollActionRoll('agility', ['red-blank']);
  state = useGameStore.getState();
  if (state.pendingActionRoll?.dice !== afterAgility) {
    throw new Error('Ловкость перебросила кубики повторно');
  }

  // Кристаллы Эфира: один кристалл на кубик.
  setupRoll([die('crystal-die', 'attack', 'blank')]);
  useGameStore.getState().rerollActionRoll('ether', ['crystal-die']);
  state = useGameStore.getState();
  if (state.pendingActionRoll?.dice[0]?.face !== 'critical') {
    throw new Error('Кристалл Эфира не перебросил выбранный кубик');
  }
  if (state.crystals.player1 !== 1) {
    throw new Error(`Кристалл не списан: ${state.crystals.player1}`);
  }
  if (!state.pendingActionRoll?.crystalUsed) {
    throw new Error('Кристалл не отмечен использованным');
  }

  // «Карты Судьбы» без выбранных кубиков не должны перебрасывать весь пул.
  setupRoll([
    die('fate-unselected', 'attack', 'blank'),
  ]);
  useGameStore
    .getState()
    .discardEquipment(hero.id, 'fate_cards', { allowBot: true });
  state = useGameStore.getState();
  if (
    state.pendingActionRoll?.dice.find(
      item => item.id === 'fate-unselected',
    )?.face !== 'blank'
  ) {
    throw new Error('«Карты Судьбы» перебросили кубик без выбора владельца');
  }
  if (
    state.units
      .find(entry => entry.id === hero.id)
      ?.equipment?.find(item => item.slug === 'fate_cards')?.discarded
  ) {
    throw new Error('«Карты Судьбы» сброшены без выбора кубиков');
  }

  // «Карты Судьбы» перебрасывают выбранные Кубики Атаки и сбрасываются.
  setupRoll([
    die('fate-chosen', 'attack', 'blank'),
    die('fate-kept', 'attack', 'success'),
  ]);
  useGameStore
    .getState()
    .discardEquipment(hero.id, 'fate_cards', {
      allowBot: true,
      fateDieIds: ['fate-chosen'],
    });
  state = useGameStore.getState();
  const chosen = state.pendingActionRoll?.dice.find(
    item => item.id === 'fate-chosen',
  );
  const kept = state.pendingActionRoll?.dice.find(
    item => item.id === 'fate-kept',
  );
  if (chosen?.face !== 'critical') {
    throw new Error('«Карты Судьбы» не перебросили выбранный Кубик Атаки');
  }
  if (kept?.face !== 'success') {
    throw new Error('«Карты Судьбы» перебросили невыбранный Кубик Атаки');
  }
  if (
    !state.units
      .find(entry => entry.id === hero.id)
      ?.equipment?.find(item => item.slug === 'fate_cards')?.discarded
  ) {
    throw new Error('«Карты Судьбы» не сброшены');
  }
} finally {
  Math.random = originalRandom;
}

console.log('action-roll-rerolls-smoke: ok');
