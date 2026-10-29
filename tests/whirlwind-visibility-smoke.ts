import { hexKey, hexNeighbors, hexesOfHexson, hexsonDistance, hexsonNeighbors } from '../src/lib/hex';
import { canSee } from '../src/lib/visibility';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const store = useGameStore;
const ranged: ActionTile = {
  id: 'ww-visibility-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 1, agility: 0, mastery: 0 },
};
const unit = (id: string, name: string, tiles: ActionTile[] = []): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'ww-visibility',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: tiles,
  points: 30,
});

store.getState().startGameWithRosters(
  [unit('p1-shooter', 'Стрелок', [ranged])],
  [unit('p2-target', 'Цель'), unit('p2-far', 'Дальняя')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const shooter = base.units.find(item => item.name === 'Стрелок')!;
const target = base.units.find(item => item.name === 'Цель')!;
const far = base.units.find(item => item.name === 'Дальняя')!;
const centers = [...base.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const start = centers[0]!;
const emptyTerrain = new Map();
const farCenter = centers.find(item => hexsonDistance(start, item) === 5);
if (!farCenter) throw new Error('Нет Гексона на дистанции 5');

// Ищем Гексон цели в 4 Гексонах и соседний Вихрь в 3 Гексонах,
// за которым цель действительно скрыта. Цель должна стоять в Гексе,
// который касается Гексона Вихря.
let targetPosition: { q: number; r: number } | null = null;
let coverCenter: { q: number; r: number } | null = null;
for (const candidate of centers.filter(item => hexsonDistance(start, item) === 4)) {
  for (const cover of hexsonNeighbors(candidate)) {
    if (hexsonDistance(start, cover) >= hexsonDistance(start, candidate)) continue;
    const coverHexKeys = new Set(
      hexesOfHexson(cover).map(hex => hexKey(hex)),
    );
    for (const targetHex of hexesOfHexson(candidate)) {
      if (
        !hexNeighbors(targetHex).some(hex =>
          coverHexKeys.has(hexKey(hex)),
        )
      ) {
        continue;
      }
      const hidden = !canSee(
        { ...shooter, position: start },
        { ...target, position: targetHex },
        emptyTerrain,
        base.hexsonCenters,
        new Set([hexKey(cover)]),
      ).visible;
      if (hidden) {
        targetPosition = targetHex;
        coverCenter = cover;
        break;
      }
    }
    if (targetPosition) break;
  }
  if (targetPosition) break;
}
if (!targetPosition || !coverCenter) {
  throw new Error('Не найдена геометрия «цель за Вихрем»');
}

const prepare = (withWhirlwind: boolean) => {
  store.setState({
    units: base.units.map(item =>
      item.id === shooter.id
        ? {
            ...shooter,
            position: start,
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
            timeMarkers: 2,
            activated: false,
            stateMarkers: [],
            statuses: [],
            effects: [],
            properties: undefined,
          }
        : item.id === target.id
          ? {
              ...target,
              position: targetPosition!,
              deployed: true,
              reserve: false,
              hp: 10,
              maxHp: 10,
            }
          : item.id === far.id
            ? {
                ...far,
                position: farCenter,
                deployed: true,
                reserve: false,
                hp: 10,
                maxHp: 10,
              }
            : item,
    ),
    terrain: emptyTerrain,
    whirlwinds: withWhirlwind
      ? [
          {
            id: 'ww-cover',
            position: coverCenter!,
            domain: 'torgvar',
            etherCrystals: 3,
            orientation: 0,
            initial: true,
            special: false,
          },
        ]
      : [],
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
    pendingSmokeCharge: null,
    pendingDeathConduit: null,
    selectionStack: [],
    matchFinished: false,
  });
  store.getState().selectAction(ranged.id);
  return store.getState().activation?.targetIds ?? [];
};

const withoutWhirlwind = prepare(false);
if (!withoutWhirlwind.includes(target.id)) {
  throw new Error('Без Вихря цель в 4 Гексонах должна быть доступна');
}
if (withoutWhirlwind.includes(far.id)) {
  throw new Error('Цель в 5 Гексонах ошибочно попала в цели атаки с дальностью 4');
}
const withWhirlwind = prepare(true);
if (withWhirlwind.includes(target.id)) {
  throw new Error('Цель за Укрывающим Вихрем ошибочно осталась доступной');
}

console.log('OK: Эфирный Вихрь скрывает цель из видимости дистанционной атаки');
