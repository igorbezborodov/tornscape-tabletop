/**
 * Бот не должен считать угрозой обычную атаку уже активированной миниатюры:
 * она не сможет выстрелить повторно в этом Ходу.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { threatAt } from '../src/agent/tactics';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Стрелок', 'Пехотинец'].forEach((name, index) => {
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
  selection.heroName = tag;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const allyBase = base.units.find(unit => unit.player === 'player1')!;
const enemyBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const enemyHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const rangedTile: ActionTile = {
  id: 'test-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 4,
  damage: 3,
  pool: { attack: 2, agility: 0, mastery: 1 },
};
const ally = { ...allyBase, position: center, deployed: true, reserve: false, hp: 10, maxHp: 10 };
const enemy = {
  ...enemyBase,
  position: enemyHex,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  activated: false,
  attackTiles: [rangedTile],
};
store.setState({
  units: base.units.map(unit => {
    if (unit.id === ally.id) return ally;
    if (unit.id === enemy.id) return enemy;
    return { ...unit, deployed: false, reserve: false, hp: 1 };
  }),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: ally.id,
  activation: null,
  matchFinished: false,
});
const activeThreat = threatAt(store.getState(), 'player1', ally, ally.position);
if (activeThreat <= 0) throw new Error('Угроза от активного стрелка не учтена');
store.setState({
  units: store.getState().units.map(unit =>
    unit.id === enemy.id ? { ...unit, activated: true } : unit,
  ),
});
const spentThreat = threatAt(store.getState(), 'player1', ally, ally.position);
if (spentThreat !== 0) {
  throw new Error(`Активированный стрелок всё ещё угрожает: ${spentThreat}`);
}
store.setState({
  units: store.getState().units.map(unit =>
    unit.id === enemy.id
      ? {
          ...unit,
          activated: true,
          attackTiles: [{ ...rangedTile, id: 'reaction-shot', reaction: true }],
        }
      : unit,
  ),
});
const reactionThreat = threatAt(
  store.getState(),
  'player1',
  ally,
  ally.position,
);
if (reactionThreat !== 0) {
  throw new Error(
    `Активированная миниатюра не может заявлять Реакцию, но угроза ${reactionThreat}`,
  );
}
console.log('OK activated threat');
