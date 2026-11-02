import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const heal: ActionTile = {
  id: 'test-heal',
  name: 'ИСЦЕЛЕНИЕ',
  kind: 'special',
  timeCost: 1,
  range: 2,
  pool: { attack: 3, mastery: 0, agility: 0 },
  description: 'Лечение +1 за каждый успех',
};
const attack: ActionTile = {
  id: 'test-melee',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 1, mastery: 0, agility: 0 },
};
const unit = (id: string, name: string, tiles: ActionTile[]): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'heal-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: tiles,
  points: 30,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-healer', 'Целитель', [heal, attack]), unit('p1-patient', 'Раненый', [attack])],
  [unit('p2-enemy', 'Враг', [attack])],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const healer = base.units.find(item => item.name === 'Целитель')!;
const patient = base.units.find(item => item.name === 'Раненый')!;
const enemy = base.units.find(item => item.name === 'Враг')!;
const positions = [base.grid[0]!, base.grid[1]!, base.grid[2]!];

store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: base.units.map(item => ({
    ...item,
    deployed: true,
    reserve: false,
    hp: item.id === patient.id ? 5 : item.hp,
    position:
      item.id === healer.id
        ? positions[0]
        : item.id === patient.id
          ? positions[1]
          : positions[2],
  })),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  selectionStack: [],
});

const originalRandom = Math.random;
Math.random = () => 0.1;
try {
  store.getState().beginActivation(healer.id);
  store.getState().selectAction(heal.id);
  let state = store.getState();
  if (state.pendingAbilityChoice?.id !== 'specialAction') {
    throw new Error('«Исцеление» не открыло выбор цели');
  }
  store.getState().resolveAbilityChoice(patient.id);
  state = store.getState();
  if (!state.pendingActionRoll) {
    throw new Error('«Исцеление» не открыло окно броска');
  }
  store.getState().continueActionRoll();
  state = store.getState();
  const healed = state.units.find(item => item.id === patient.id)!;
  const actor = state.units.find(item => item.id === healer.id)!;
  if (healed.hp !== 8) {
    throw new Error(`Лечение восстановило неверное число Жизней: ${healed.hp}`);
  }
  if (actor.timeMarkers !== 1) {
    throw new Error(`Лечение списало неверное число Маркеров Времени: ${actor.timeMarkers}`);
  }
  if (!state.activation?.usage.actionIds.includes(heal.id)) {
    throw new Error('Лечение не отмечено использованным');
  }
} finally {
  Math.random = originalRandom;
}

if (enemy.hp <= 0) throw new Error('Враг не должен затрагиваться лечением');
console.log('OK: особое «Исцеление» лечит цель и тратит Действие');
