/**
 * Паника должна провоцировать Свободные Атаки при выходе из смежного
 * Гекса. Проверяем, что окно открывается до перемещения и цель атаки
 * находится в покидаемом Гексе.
 */
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const sword: ActionTile = {
  id: 'panic-test-sword',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};
const unit = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'panic-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 30,
});

useGameStore.getState().startGameWithRosters(
  [unit('p1-panicker', 'Паникующий')],
  [unit('p2-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const panicker = base.units.find(item => item.name === 'Паникующий')!;
const enemy = base.units.find(item => item.name === 'Враг')!;
const zones = base.deploymentZones.map((zone, index) => ({
  ...zone,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const ownZone = zones.find(zone => zone.player === 'player1')!;
const center = [...base.hexsonCenters]
  .map(key => {
    const [q, r] = key.split(',').map(Number);
    return { q, r };
  })
  .find(hex =>
    !ownZone.hexsons.some(zoneHex => hexKey(zoneHex) === hexKey(hex)),
  )!;
const enemyHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
)!;

useGameStore.setState({
  units: base.units.map(item =>
    item.id === panicker.id
      ? {
          ...panicker,
          position: center,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          stateMarkers: ['panic'],
          statuses: [],
          timeMarkers: 0,
          activated: false,
        }
      : {
          ...enemy,
          position: enemyHex,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          attackTiles: [sword],
          activated: false,
        },
  ),
  deploymentZones: zones,
  terrain: new Map(),
  whirlwinds: [],
  smokeCharges: [],
  poisonClouds: [],
  scenarioMarkers: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingSmokeCharge: null,
  pendingDeathConduit: null,
  selectionStack: [],
  matchFinished: false,
  freeAttackPolicy: { player1: 'allow', player2: 'allow' },
  logs: [],
});

useGameStore.getState().beginActivation(panicker.id);
const planned = useGameStore.getState();
const plan = planned.pendingFreeAttackPlan;
if (!plan) {
  throw new Error('Паника при выходе из смежности не открыла Свободные Атаки');
}
const opportunity = plan.opportunities.find(
  item => item.attackerId === enemy.id,
);
if (!opportunity) {
  throw new Error('В плане нет атаки смежного врага');
}
if (hexKey(opportunity.targetPosition ?? { q: 99, r: 99 }) !== hexKey(center)) {
  throw new Error('Свободная Атака направлена не в покидаемый Гекс');
}
if (!opportunity.reason.includes('выход из')) {
  throw new Error(`Неверная причина атаки: ${opportunity.reason}`);
}
if (plan.player !== 'player2') {
  throw new Error(`Окном владеет ${plan.player}, а не владелец врага`);
}
if (
  hexKey(
    planned.units.find(item => item.id === panicker.id)!.position,
  ) !== hexKey(center)
) {
  throw new Error('Миниатюра переместилась до решения о Свободных Атаках');
}

console.log('panic-free-attack-smoke: ok');
