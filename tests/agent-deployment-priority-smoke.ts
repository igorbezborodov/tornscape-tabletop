/**
 * Расстановка: бот смотрит на уже выставленного соперника и выбирает,
 * кого выставить следующим. Против стрелков — быстрый ближний бой,
 * а не ещё один хрупкий стрелок.
 */
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { legalCommandsFor } from '../src/agent/legal';
import { promptFor } from '../src/agent/prompts';
import { hexKey } from '../src/lib/hex';
import { zoneHexKeys } from '../src/lib/setup';
import { useGameStore } from '../src/store/gameStore';
import type {
  ActionTile,
  RosterUnitInput,
} from '../src/types/game';

const rangedTile: ActionTile = {
  id: 'ranged',
  name: 'ВЫСТРЕЛ',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const meleeTile: ActionTile = {
  id: 'melee',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const unit = (
  id: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  ...extra,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [
    unit('p1-shooter', {
      attackTiles: [rangedTile],
      maxHp: 8,
      points: 50,
    }),
    unit('p1-brawler', {
      attackTiles: [meleeTile],
      maxHp: 14,
      movement: 5,
      runMovement: 10,
      defensePool: { defense: 2, agility: 0 },
      points: 50,
    }),
  ],
  [
    unit('p2-shooter-1', {
      attackTiles: [rangedTile],
      maxHp: 8,
    }),
    unit('p2-shooter-2', {
      attackTiles: [rangedTile],
      maxHp: 8,
    }),
    unit('p2-brawler', {
      attackTiles: [meleeTile],
      maxHp: 12,
    }),
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = store.getState();
const zones = base.deploymentZones.map((zone, index) => ({
  ...zone,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const p2Zone = zones.find(zone => zone.player === 'player2')!;
const p2Keys = zoneHexKeys(p2Zone);
const p2Cells = base.grid.filter(hex => p2Keys.has(hexKey(hex))).slice(0, 3);
if (p2Cells.length < 3) throw new Error('Нужны три Гекса в зоне соперника');
const byName = (name: string) =>
  base.units.find(entry => entry.name === name)!;
const p2Shooter1 = byName('p2-shooter-1');
const p2Shooter2 = byName('p2-shooter-2');
const p2Brawler = byName('p2-brawler');
const p1Shooter = byName('p1-shooter');
const p1Brawler = byName('p1-brawler');

store.setState({
  ...base,
  setupStage: 'deployment',
  phase: 'startOfTurn',
  currentPlayer: 'player1',
  deployingPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  deploymentZones: zones,
  units: base.units.map(entry => {
    if (entry.id === p1Shooter.id || entry.id === p1Brawler.id) {
      return {
        ...entry,
        deployed: false,
        reserve: false,
        flankReady: false,
        ambushReady: false,
      };
    }
    if (entry.id === p2Shooter1.id) {
      return { ...entry, position: p2Cells[0]!, deployed: true, reserve: false };
    }
    if (entry.id === p2Shooter2.id) {
      return { ...entry, position: p2Cells[1]!, deployed: true, reserve: false };
    }
    if (entry.id === p2Brawler.id) {
      return { ...entry, position: p2Cells[2]!, deployed: true, reserve: false };
    }
    return entry;
  }),
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

const prompt = promptFor(store.getState());
if (!prompt || prompt.kind !== 'deployment') {
  throw new Error('Не открылось окно расстановки');
}
const commands = legalCommandsFor(store.getState(), 'player1');
const policy = createHeuristicPolicy(1, undefined, 'normal', 'balanced');
const decision = policy({
  state: store.getState(),
  observation: { player: 'player1' } as never,
  prompt,
  commands,
});
if (
  !decision ||
  decision.command.type !== 'deployUnit' ||
  decision.command.unitId !== p1Brawler.id
) {
  throw new Error(
    `Против двух стрелков бот должен выставить быстрого бойца, получено ${JSON.stringify(decision?.command ?? null)}`,
  );
}

console.log('OK: приоритет расстановки по составу соперника');
