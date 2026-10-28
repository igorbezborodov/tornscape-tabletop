import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import type { GodCardInput } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин'].forEach((name, index) => {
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
const target = base.units.find(unit => unit.player === 'player1')!;
const other = base.units.find(unit => unit.player === 'player1' && unit.id !== target.id)!;
const card: GodCardInput = {
  slug: 'arist_hammer',
  name: 'Молот Ариста',
  faithCost: 2,
  domains: ['torgvar'],
  tags: ['Торгвар', 'Араст'],
  rarity: 'common',
  limit: 3,
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText: 'До конца активации Союзник получает Действие: 1 3 2 2 1',
};

store.setState({
  units: base.units.map(unit =>
    unit.id === target.id
      ? {
          ...unit,
          hp: 10,
          maxHp: 10,
          deployed: true,
          reserve: false,
          activated: false,
          timeMarkers: 2,
          stateMarkers: [],
          statuses: [],
          temporaryActionTiles: [],
        }
      : unit.id === other.id
        ? { ...unit, hp: 10, maxHp: 10, deployed: true, reserve: false }
        : { ...unit, deployed: false, reserve: false, hp: 1 },
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: other.id,
  activation: {
    unitId: other.id,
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
  },
  godHand: { player1: [card], player2: [] },
  godDiscard: { player1: [], player2: [] },
  pendingGodCard: card,
  resolvingGodCardPlayer: 'player1',
  godPriority: 'player1',
  faithMarkers: { player1: 2, player2: 0 },
  faithByDomain: {
    player1: { torgvar: 2, otraaks: 0, rouna: 0, noktiis: 0 },
    player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
  },
  defenseChoice: 'defend',
  matchFinished: false,
});

store.getState().playGodCard(target.id);
const state = store.getState();
const updated = state.units.find(unit => unit.id === target.id)!;
const hammer = updated.temporaryActionTiles?.find(tile => tile.id === `arist_hammer-${target.id}`);
console.log('arist hammer', hammer?.timeCost, hammer?.damage, hammer?.pool, hammer?.ether);
if (
  !hammer ||
  hammer.timeCost !== 1 ||
  hammer.damage !== 3 ||
  hammer.pool?.attack !== 2 ||
  hammer.pool.agility !== 1 ||
  hammer.pool.mastery !== 2 ||
  !hammer.ether
) {
  throw new Error('Профиль «Молота Ариста» не совпадает с картой');
}

console.log('OK arist hammer');
