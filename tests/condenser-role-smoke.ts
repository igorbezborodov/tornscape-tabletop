/**
 * Конденсатор Молний должен доставаться миниатюре, которой не хватает
 * дальней атаки, а не стрелку с уже имеющейся цепной атакой.
 */
import { AgentRunner } from '../src/agent/runner';
import { itemRoleFit } from '../src/lib/itemUtility';
import { unitDistance } from '../src/lib/footprint';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const meleeTile: ActionTile = {
  id: 'condenser-melee',
  name: 'УДАР МЕЧОМ',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 1, agility: 1 },
};
const chainTile: ActionTile = {
  id: 'condenser-chain',
  name: 'ЦЕПНАЯ СТРЕЛА',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  damageType: 'physical',
  chain: 'small',
  pool: { attack: 3, mastery: 0, agility: 1 },
};
const unit = (
  id: string,
  name: string,
  attackTiles: ActionTile[],
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'condenser-role',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles,
  points: 30,
  ...extra,
});
const condenser = unit('condenser', 'Конденсатор Молний', [], {
  keywords: ['Предмет', 'Ангельн', 'Машина'],
  abilities: [
    { name: 'ПОХОДНОЕ СНАРЯЖЕНИЕ', text: 'Не активируется.' },
    { name: 'УДАР МОЛНИИ', text: 'Связанный союзник получает дальнюю атаку.' },
  ],
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [
    unit('melee', 'Мечник', [meleeTile], {
      abilities: [
        { name: 'ГЕНЕРАТОР МОЛНИЙ', text: 'Может быть выбран целью способностей с Генератором Молний.' },
      ],
    }),
    unit('shooter', 'Стрелок', [chainTile]),
    condenser,
  ],
  [unit('enemy', 'Враг', [meleeTile])],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const melee = base.units.find(unit => unit.name === 'Мечник')!;
const shooter = base.units.find(unit => unit.name === 'Стрелок')!;
const item = base.units.find(unit => unit.name === 'Конденсатор Молний')!;
if (!item.isItem) throw new Error('Конденсатор не распознан как предмет');
const meleeFit = itemRoleFit(item, melee);
const shooterFit = itemRoleFit(item, shooter);
if (meleeFit <= shooterFit || meleeFit <= 0) {
  throw new Error(`Неверная роль Конденсатора: мечник=${meleeFit}, стрелок=${shooterFit}`);
}

// Авторазмещение: предмет должен оказаться рядом с мечником, а не со стрелком.
const zones = base.deploymentZones.map((entry, index) => ({
  ...entry,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const zone = zones.find(entry => entry.player === 'player1')!;
const center = zone.hexsons[0]!;
store.setState({
  ...base,
  setupStage: 'deployment',
  phase: 'startOfTurn',
  currentPlayer: 'player1',
  deployingPlayer: 'player1',
  units: base.units.map(unit => ({
    ...unit,
    deployed:
      unit.id === melee.id || unit.id === shooter.id ||
      unit.player === 'player2',
    reserve: unit.player === 'player2',
    position:
      unit.id === melee.id
        ? center
        : unit.id === shooter.id
          ? { q: center.q + 1, r: center.r }
          : unit.position,
  })),
  deploymentZones: zones,
  selectionStack: [],
  matchFinished: false,
});
store.getState().finishDeployment();
const afterDeploy = store.getState();
const placed = afterDeploy.units.find(unit => unit.id === item.id)!;
const meleeAfter = afterDeploy.units.find(unit => unit.id === melee.id)!;
const shooterAfter = afterDeploy.units.find(unit => unit.id === shooter.id)!;
if (!placed.deployed) throw new Error('Конденсатор не выставлен автоматически');
if (unitDistance(placed, meleeAfter, afterDeploy.hexsonCenters) > 1) {
  throw new Error('Конденсатор выставлен не рядом с мечником');
}
if (unitDistance(placed, shooterAfter, afterDeploy.hexsonCenters) < unitDistance(placed, meleeAfter, afterDeploy.hexsonCenters)) {
  throw new Error('Конденсатор оказался ближе к стрелку, чем к мечнику');
}

// Бот на первом Ходу должен подобрать предмет мечником, чтобы получить
// дальнюю атаку на будущие Ходы.
const enemy = afterDeploy.units.find(unit => unit.player === 'player2')!;
const enemyHex = afterDeploy.grid[afterDeploy.grid.length - 1]!;
store.setState({
  ...afterDeploy,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: afterDeploy.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    activated: false,
    timeMarkers: 2,
    position: unit.id === enemy.id ? enemyHex : unit.position,
  })),
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  selectionStack: [],
  pendingTakeItem: null,
  logs: [],
  matchFinished: false,
});
store.getState().beginActivation(melee.id);
const runner = new AgentRunner({
  controllers: {
    player1: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 7 },
    player2: { kind: 'bot', difficulty: 'hard', profile: 'balanced', seed: 8 },
  },
  maxSteps: 100,
});
for (let step = 0; step < 60; step += 1) {
  const state = store.getState();
  if (state.units.find(unit => unit.id === item.id)?.boundToUnitId === melee.id) {
    break;
  }
  if (!runner.step()) break;
}
const finalState = store.getState();
if (finalState.units.find(unit => unit.id === item.id)?.boundToUnitId !== melee.id) {
  throw new Error('Бот не подобрал Конденсатор Молний мечником');
}

console.log('OK: Конденсатор Молний выбран мечнику и подобран ботом');
