import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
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
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const targetHex = hexNeighbors(center)[0]!;
const strike: ActionTile = {
  id: 'thorny-strike',
  name: 'Удар Булавой',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 3,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const attacker: Unit = {
  ...attackerBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
  attackTiles: [strike],
  equipment: [
    {
      slug: 'thorny_mace',
      name: 'Терновая Булава',
      points: 5,
      discarded: false,
    },
  ],
  timeMarkers: 2,
};
const target: Unit = {
  ...targetBase,
  position: targetHex,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 3,
  maxHp: 3,
  activated: false,
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
  attackTiles: [],
  defensePool: { defense: 0, agility: 0 },
  equipment: [],
};
store.setState({
  units: base.units.map(unit =>
    unit.id === attacker.id
      ? attacker
      : unit.id === target.id
        ? target
        : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: strike.id,
    selectedTargetId: target.id,
    targetConfirmed: true,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  pendingAttackStage: null,
  pendingStep11: null,
  defenseChoice: 'defend',
  matchFinished: false,
});

Math.random = () => 0;
store.getState().confirmAttack(target.id, { skipReactions: true });
for (let step = 0; step < 12 && store.getState().pendingAttackStage; step += 1) {
  store.getState().continueAttack(true);
}
const state = store.getState();
const transformed = state.units.find(
  unit => unit.summoned?.kind === 'seeds_of_death',
);
const original = state.units.find(unit => unit.id === target.id);
console.log(
  'seeds',
  transformed?.name,
  transformed?.player,
  original?.dead,
  state.logs.some(entry => entry.text.includes('Семена Смерти') || entry.text.includes('трансформируется')),
);
if (!transformed || transformed.player !== 'player1') {
  throw new Error('Цель не трансформировалась в союзного Альрауна');
}
if (original && !original.dead) {
  throw new Error('Старая цель осталась на поле');
}
if (!state.logs.some(entry => entry.text.includes('трансформируется'))) {
  throw new Error('Нет записи о трансформации');
}

console.log('OK seeds of death');
