import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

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
const bomberBase = base.units.find(unit => unit.player === 'player2')!;
const victimBase = base.units.find(unit => unit.player === 'player1')!;
const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const victimHex = hexNeighbors(center)[0]!;

const bomber: Unit = {
  ...bomberBase,
  position: center,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 0,
  maxHp: 10,
  dead: false,
  activated: true,
  stateMarkers: [],
  statuses: [],
  keywords: ['Нежить'],
  abilities: [{ name: 'СМЕРТЕЛЬНЫЙ ФИНАЛ', text: '' }],
  effects: [],
  attackTiles: [],
  equipment: [],
  points: 40,
};
const victim: Unit = {
  ...victimBase,
  position: victimHex,
  size: 'infantry',
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  dead: false,
  activated: false,
  stateMarkers: [],
  statuses: [],
  abilities: [],
  keywords: [],
  effects: [],
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  equipment: [],
};

store.setState({
  units: base.units.map(unit =>
    unit.id === bomber.id
      ? bomber
      : unit.id === victim.id
        ? victim
        : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingStep11: {
    attackerId: victim.id,
    targetId: bomber.id,
    kind: 'melee',
    damageType: 'physical',
    dyingIds: [bomber.id],
  },
  pendingAttack: null,
  matchFinished: false,
});

Math.random = () => 0;
store.getState().finishStep11();
const state = store.getState();
const bomberAfter = state.units.find(unit => unit.id === bomber.id)!;
const victimAfter = state.units.find(unit => unit.id === victim.id)!;
console.log(
  'death finale',
  bomberAfter.dead,
  victimAfter.hp,
  victimAfter.stateMarkers,
  state.logs.some(entry => entry.text.includes('Смертельный Финал')),
);
if (!bomberAfter.dead) throw new Error('Носитель не погиб');
if (victimAfter.hp >= 10) {
  throw new Error('«Смертельный Финал» не нанёс урон всем в 1 Гексе');
}
if (!victimAfter.stateMarkers.includes('poisoned')) {
  throw new Error('Критический «Смертельный Финал» не наложил Отравление');
}
if (!state.logs.some(entry => entry.text.includes('Смертельный Финал'))) {
  throw new Error('Нет записи о «Смертельном Финале»');
}

console.log('OK death finale');
