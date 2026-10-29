import { hexDistance, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const store = useGameStore;

const ranged: ActionTile = {
  id: 'lord-guard-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const melee: ActionTile = {
  id: 'lord-guard-melee',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  name: string,
  points: number,
  tiles: ActionTile[],
  isLeader = false,
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'lord-guard-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: tiles,
  points,
  isLeader,
});

store.getState().startGameWithRosters(
  [unit('p1-shooter', 'Стрелок', 50, [ranged, melee])],
  [
    unit('p2-leader', 'Лидер', 50, [melee], true),
    unit('p2-guard', 'Телохранитель', 20, [melee]),
    unit('p2-other', 'Запасной', 10, [melee]),
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = store.getState();
const shooterBase = base.units.find(item => item.player === 'player1')!;
const leaderBase = base.units.find(item => item.name === 'Лидер')!;
const guardBase = base.units.find(item => item.name === 'Телохранитель')!;
const otherBase = base.units.find(item => item.name === 'Запасной')!;

const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const inGrid = (hex: { q: number; r: number }) =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r);
const atDistance = (distance: number) =>
  base.grid.find(hex => hexDistance(center, hex) === distance && !base.terrain.get(`${hex.q},${hex.r}`))!;

const hexAt = (leaderDistance: number, guardDistance: number) => {
  const leaderHex = atDistance(leaderDistance);
  const guardHex = hexNeighbors(leaderHex).find(
    hex => inGrid(hex) && hexDistance(center, hex) === guardDistance,
  );
  if (!guardHex) throw new Error('Не найден соседний Гекс для телохранителя');
  return { leaderHex, guardHex };
};

const strip = (source: typeof shooterBase, patch: Record<string, unknown>) => ({
  ...source,
  deployed: true,
  reserve: false,
  dead: false,
  hp: 10,
  maxHp: 10,
  stateMarkers: [],
  statuses: [],
  equipment: [],
  equipmentBonuses: undefined,
  keywords: [],
  abilities: [],
  effects: [],
  properties: undefined,
  defenseArcs: undefined,
  technique: undefined,
  defenseBonus: 0,
  ...patch,
});

const prepare = (options: {
  tile?: ActionTile;
  leaderSize?: 'infantry' | 'largeInfantry' | 'big' | 'huge';
  leaderIsLeader?: boolean;
  guardPoints?: number;
  guardKeywords?: string[];
  guardPosition?: { q: number; r: number } | null;
  guardDeployed?: boolean;
  leaderDistance?: number;
  guardDistance?: number;
}) => {
  const tile = options.tile ?? ranged;
  const geometry = hexAt(
    options.leaderDistance ?? 2,
    options.guardDistance ?? 3,
  );
  const leader = strip(leaderBase, {
    position: geometry.leaderHex,
    size: options.leaderSize ?? 'infantry',
    isLeader: options.leaderIsLeader ?? true,
    points: 50,
    attackTiles: [melee],
    activated: false,
  });
  const guard = strip(guardBase, {
    position: options.guardPosition ?? geometry.guardHex,
    size: 'infantry' as const,
    isLeader: false,
    points: options.guardPoints ?? 20,
    keywords: options.guardKeywords ?? [],
    deployed: options.guardDeployed ?? true,
    attackTiles: [melee],
  });
  const shooter = strip(shooterBase, {
    position: center,
    attackTiles: [tile],
    timeMarkers: 2,
    activated: false,
  });
  store.setState({
    units: base.units.map(item => {
      if (item.id === shooter.id) return shooter;
      if (item.id === leader.id) return leader;
      if (item.id === guard.id) return guard;
      if (item.id === otherBase.id) return { ...item, deployed: false, hp: 1 };
      return { ...item, deployed: false, hp: 1 };
    }),
    terrain: new Map(),
    whirlwinds: [],
    smokeCharges: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: shooter.id,
    activation: {
      unitId: shooter.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null,
      selectedTargetId: null,
      targetConfirmed: false,
      reachable: [],
      targetIds: [],
      hazardsTriggered: [],
      counterOptions: [],
      pendingCounters: [],
    },
    pendingAttackStage: null,
    pendingStep11: null,
    selectionStack: [],
    matchFinished: false,
  });
  store.getState().selectAction(tile.id);
  return store.getState().activation?.targetIds ?? [];
};

let targets = prepare({});
if (!targets.includes(guardBase.id)) {
  throw new Error('Союзник 20+ очков не попал в цели Дистанционной Атаки');
}
if (targets.includes(leaderBase.id)) {
  throw new Error('Лидер остался целью, хотя рядом пехотный союзник 20+ очков');
}

targets = prepare({ guardPoints: 19 });
if (!targets.includes(leaderBase.id)) {
  throw new Error('Лидер скрыт за союзником дешевле 20 очков без Щита');
}

targets = prepare({ guardPoints: 10, guardKeywords: ['Щит'] });
if (targets.includes(leaderBase.id)) {
  throw new Error('Союзник со Щитом дешевле 20 очков не прикрыл Лидера');
}

targets = prepare({ leaderSize: 'largeInfantry' });
if (!targets.includes(leaderBase.id)) {
  throw new Error('Крупный Лидер ошибочно получил защиту «Берегитесь, Милорд!»');
}

targets = prepare({ guardDeployed: false });
if (!targets.includes(leaderBase.id)) {
  throw new Error('Невыставленный союзник ошибочно прикрыл Лидера');
}

targets = prepare({ tile: melee, leaderDistance: 1, guardDistance: 2 });
if (!targets.includes(leaderBase.id)) {
  throw new Error('Правило ошибочно запретило ближнюю атаку по Лидеру');
}

console.log('OK: «Берегитесь, Милорд!» — Лидер скрыт только за легальной пехотной целью 20+ очков или со Щитом');
