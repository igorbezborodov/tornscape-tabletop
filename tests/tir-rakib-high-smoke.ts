/**
 * «ВЫСОКИЙ» Тир-Ракиба: может выбирать цель Дистанционной Атаки, даже
 * когда враг смежен, но такое объявление сначала открывает окно Свободных
 * Атак от смежных врагов.
 */
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const blast: ActionTile = {
  id: 'tir-light-blast',
  name: 'СВЕТОВОЙ ЗАЛП',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  damageType: null,
  pool: { attack: 4, mastery: 0, agility: 0 },
  properties: ['Атака по площади', 'Световое'],
};
const sword: ActionTile = {
  id: 'enemy-sword',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const setup = () => {
  useGameStore.getState().startGameWithRosters(
    [
      {
        id: 'tir-rakib',
        name: 'Тир-Ракиб',
        size: 'big',
        maxHp: 16,
        movement: 1,
        runMovement: 2,
        defensePool: { defense: 2, agility: 0 },
        attackTiles: [blast],
        abilities: [
          { name: 'ВЫСОКИЙ', text: '' },
          { name: 'ТЕХНИКА', text: '' },
        ],
        keywords: ['Машина', 'Стрелок', 'Световое'],
        points: 80,
        isLeader: true,
      },
    ],
    [
      {
        id: 'enemy',
        name: 'Пехотинец',
        size: 'infantry',
        maxHp: 10,
        movement: 3,
        runMovement: 6,
        defensePool: { defense: 1, agility: 0 },
        attackTiles: [sword],
        points: 50,
        isLeader: true,
      },
    ],
    { scenario: 'meetingEngagement', hazard: 'none' },
  );
  const base = useGameStore.getState();
  const tower = base.units.find(unit => unit.player === 'player1')!;
  const enemy = base.units.find(unit => unit.player === 'player2')!;
  const towerHex = base.grid[0]!;
  const enemyHex = hexNeighbors(towerHex).find(hex =>
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
  )!;
  useGameStore.setState({
    ...base,
    units: base.units.map(unit =>
      unit.id === tower.id
        ? {
            ...unit,
            position: towerHex,
            deployed: true,
            reserve: false,
            hp: 16,
            maxHp: 16,
            timeMarkers: 5,
            activated: false,
          }
        : {
            ...unit,
            position: enemyHex,
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
            timeMarkers: 2,
            activated: false,
          },
    ),
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: tower.id,
    activation: {
      unitId: tower.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      reachable: [],
      targetIds: [],
      hazardsTriggered: [],
      selectedTargetId: null,
      counterOptions: [],
      pendingCounters: [],
      startPosition: towerHex,
      startOrientation: 0,
    },
    pendingFreeAttackPlan: null,
    pendingAttack: null,
    pendingAttackStage: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
    freeAttackPolicy: { player1: 'allow', player2: 'allow' },
  });
  return { tower, enemy };
};

// Без окна Свободных Атак (например, пропуск) смежный враг остаётся
// легальной целью, несмотря на обычный запрет стрельбы в упор.
const first = setup();
useGameStore.getState().selectAction(blast.id, { skipFreeAttacks: true });
let state = useGameStore.getState();
if (state.pendingFreeAttackPlan) {
  throw new Error('При skipFreeAttacks окно Свободных Атак не должно открываться');
}
if (!state.activation?.targetIds.includes(first.enemy.id)) {
  throw new Error('«Высокий» не смог выбрать смежного врага целью стрельбы');
}

// Обычное объявление провоцирует Свободные Атаки до выбора цели.
const { tower, enemy } = setup();
useGameStore.getState().selectAction(blast.id);
state = useGameStore.getState();
const plan = state.pendingFreeAttackPlan;
if (!plan) throw new Error('Не открылось окно Свободных Атак перед стрельбой');
if (plan.player !== 'player2') {
  throw new Error(`Окном владеет ${plan.player}, а не владелец врага`);
}
const opportunity = plan.opportunities.find(
  item => item.attackerId === enemy.id,
);
if (!opportunity) throw new Error('В плане нет атаки смежного врага');
if (opportunity.targetId !== tower.id) {
  throw new Error('Свободная Атака направлена не в Тир-Ракиба');
}
if (state.activation?.selectedActionId !== null) {
  throw new Error('Цель стрельбы выбрана до разрешения Свободных Атак');
}
if (state.units.find(unit => unit.id === tower.id)!.hp !== 16) {
  throw new Error('Свободная Атака разрешилась до решения игрока');
}

console.log('tir-rakib-high-smoke: ok');
