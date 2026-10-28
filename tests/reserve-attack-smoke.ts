import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexNeighbors } from '../src/lib/hex';
import {
  reservePlacementAnchors,
  useGameStore,
} from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const zones = base.deploymentZones.map((item, index) => ({
  ...item,
  player: index === 0 ? ('player1' as const) : ('player2' as const),
}));
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const enemyBase = base.units.find(unit => unit.player === 'player2')!;
const meleeTile: ActionTile = {
  id: 'reserve-strike',
  name: 'Удар из Резерва',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, agility: 0, mastery: 0 },
};

const provisional: Unit = {
  ...attackerBase,
  reserve: true,
  deployed: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  attackTiles: [meleeTile],
  size: 'infantry',
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
} as Unit;

store.setState({
  units: base.units.map(unit =>
    unit.id === attackerBase.id
      ? provisional
      : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  deploymentZones: zones,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  whirlwinds: [],
  pendingAttackStage: null,
  pendingStep11: null,
  matchFinished: false,
});

const options = reservePlacementAnchors(store.getState(), provisional);
const anchor = options[0]!;
const enemyHex = hexNeighbors(anchor).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
)!;
const enemy: Unit = {
  ...enemyBase,
  position: enemyHex,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  size: 'infantry',
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
  attackTiles: [],
  equipment: [],
};
store.setState({
  units: store.getState().units.map(unit =>
    unit.id === enemy.id ? enemy : unit,
  ),
});

if (!store.getState().activateFromReserve(attackerBase.id, anchor)) {
  throw new Error('Резерв не выставился');
}
let state = store.getState();
const placed = state.units.find(unit => unit.id === attackerBase.id)!;
console.log('placed', placed.deployed, placed.timeMarkers, state.activation?.unitId);
if (!placed.deployed || placed.timeMarkers !== 1) {
  throw new Error('Резерв выставлен без 1 Маркера Времени');
}
store.getState().selectAction(meleeTile.id);
state = store.getState();
console.log('targets', state.activation?.targetIds, enemy.id);
if (!state.activation?.targetIds.includes(enemy.id)) {
  throw new Error('После выставления из Резерва атака недоступна');
}
console.log('OK reserve attack');
