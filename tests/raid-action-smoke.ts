/**
 * «Налёт»: разбор карты, стоимость Веры, первое движение 5, Атака и второе
 * движение 5 после неё.
 */
import heroCards from '../data/hero-cards.json';
import { cardActionToTile } from '../src/lib/rosterRules';
import {
  autoMovePathFor,
  useGameStore,
} from '../src/store/gameStore';
import { hexKey } from '../src/lib/hex';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const card = (heroCards as any).units.find(
  (item: any) => item.name === 'Айрис из Йорвика Дочь Грозы',
);
const rawAction = (card?.actions ?? []).find(
  (item: any) => item.name === 'НАЛЁТ',
);
if (!rawAction) throw new Error('Нет карты «Налёт»');
const raid = cardActionToTile(rawAction);
if (raid.kind !== 'rush' || raid.range !== 5) {
  throw new Error(`«Налёт» разобран неверно: ${raid.kind}, ${raid.range}`);
}

const melee: ActionTile = {
  id: 'raid-melee',
  name: 'УДАР КОПЬЁМ',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 2,
  damage: 2,
  damageType: 'electric',
  pool: { attack: 3, mastery: 0, agility: 0 },
};
const unit = (
  id: string,
  name: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'raid-test',
  size: 'largeInfantry',
  maxHp: 7,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: id === 'p1-ayris' ? [raid, melee] : [],
  points: 30,
  faithDomains: ['torgvar'],
  domain: 'torgvar',
  ...extra,
});

const store = useGameStore;
store.getState().startGameWithRosters(
  [unit('p1-ayris', 'Айрис')],
  [unit('p2-target', 'Цель')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const ayris = base.units.find(item => item.name === 'Айрис')!;
const target = base.units.find(item => item.name === 'Цель')!;
const start = base.grid[0]!;
const targetCell = base.grid[base.grid.length - 1]!;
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
    position: item.id === ayris.id ? start : targetCell,
    timeMarkers: 2,
  })),
  faithByDomain: {
    player1: { torgvar: 3, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  faithMarkers: { player1: 3, player2: 0 },
  terrain: new Map(),
  whirlwinds: [],
  poisonClouds: [],
  smokeCharges: [],
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

store.getState().beginActivation(ayris.id);
store.getState().selectAction(raid.id);
let state = store.getState();
if (state.activation?.selectedActionId !== raid.id) {
  throw new Error('«Налёт» не открыл выбор первого движения');
}
if (state.faithByDomain.player1.torgvar !== 0) {
  throw new Error('«Налёт» не списал 3 Веры');
}
const destination = state.activation.reachable.find(hex => {
  const path = autoMovePathFor(state, hex);
  return Boolean(path && path.length - 1 >= 4);
});
if (!destination) throw new Error('«Налёт» не дал движение на 5 Гексов');
const path = autoMovePathFor(state, destination)!;
if (!store.getState().moveActiveUnit(destination, path)) {
  throw new Error('Первое движение «Налёта» не выполнилось');
}
state = store.getState();
const actor = state.units.find(item => item.id === ayris.id)!;
const secondMove = actor.temporaryActionTiles?.find(
  tile => tile.kind === 'raidMove',
);
const followUpAttack = actor.temporaryActionTiles?.find(
  tile => tile.kind === 'meleeAttack' && tile.id.startsWith(`rush:${raid.id}:`),
);
if (!secondMove) {
  throw new Error('После первого движения не появилось второе движение');
}
if (!followUpAttack) {
  throw new Error('После первого движения не появилась Атака');
}
if (secondMove.range !== 5 || secondMove.timeCost !== 0) {
  throw new Error('Второе движение «Налёта» имеет неверные параметры');
}
if (!state.activation?.usage.actionIds.includes(raid.id)) {
  throw new Error('«Налёт» не отмечен использованным');
}

// Второе движение нельзя начать до Атаки.
store.getState().selectAction(secondMove.id);
state = store.getState();
if (state.activation?.selectedActionId === secondMove.id) {
  throw new Error('Второе движение «Налёта» открылось до Атаки');
}
store.setState({
  ...state,
  activation: state.activation
    ? {
        ...state.activation,
        usage: { ...state.activation.usage, attackUsed: true },
      }
    : null,
});
store.getState().selectAction(secondMove.id);
state = store.getState();
if (state.activation?.selectedActionId !== secondMove.id) {
  throw new Error('Второе движение «Налёта» не открылось после Атаки');
}

console.log('OK: «Налёт» — 5 Гексов, стоимость, Атака и второе движение');
