import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { useGameStore, reactionChoicesFor } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const defendTile: ActionTile = {
  id: 'test-defend',
  name: 'Защита',
  kind: 'defend',
  timeCost: 2,
  range: 0,
  reaction: true,
};

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Боец ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`,
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const active = base.units.find(unit => unit.player === 'player1')!;
const reacting = base.units.find(unit => unit.player === 'player2')!;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (plainHexes.length < 2) throw new Error('Не найдены равнинные гексы');
store.setState({
  setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
  activeUnitId: active.id,
  activation: {
    unitId: active.id, owner: 'player1', controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
    selectedTargetId: null, counterOptions: [], pendingCounters: [],
    startPosition: plainHexes[0],
  },
  units: base.units.map(unit => ({
    ...unit,
    deployed: true,
    reserve: false,
    activated: false,
    position: unit.id === active.id ? plainHexes[0] : plainHexes[1],
    statuses:
      unit.id === reacting.id ? ['hunger' as const, 'rampage' as const] : [],
    attackTiles: unit.id === reacting.id ? [defendTile] : unit.attackTiles,
    stateMarkers: [],
  })),
  whirlwinds: [], terrain: new Map(),
  pendingGodCard: null, selectionStack: [], logs: [], matchFinished: false,
});
let choices = reactionChoicesFor(store.getState());
console.log('hunger/rampage reaction', choices.some(choice => choice.unitId === reacting.id));
if (!choices.some(choice => choice.unitId === reacting.id)) {
  throw new Error('Голод/Разгул ошибочно блокируют Реакцию');
}
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === reacting.id ? { ...unit, stateMarkers: ['bleeding'] } : unit,
  ),
}));
choices = reactionChoicesFor(store.getState());
console.log('marker reaction', choices.some(choice => choice.unitId === reacting.id));
if (choices.some(choice => choice.unitId === reacting.id)) {
  throw new Error('Маркер Состояния не заблокировал Реакцию');
}
console.log('OK status reaction separation');
