import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';
import { hexKey } from '../src/lib/hex';

const store = useGameStore;

const buildRoster = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  const picks = [
    { id: `${tag}-leader`, name: `Лидер ${tag}`, points: 120 },
    { id: `${tag}-warrior`, name: `Воин ${tag}`, points: 60 },
    { id: `${tag}-archer`, name: `Стрелок ${tag}`, points: 55 },
  ];
  picks.forEach((pick, index) => {
    selection.units.push({
      unitId: pick.id,
      slug: pick.id,
      name: pick.name,
      points: pick.points,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `option-${pick.id}`,
    });
  });
  selection.heroName = picks[0].name;
  return selection;
};

const p1 = expandUnitsForBattle(buildRoster('p1'));
const p2 = expandUnitsForBattle(buildRoster('p2'));
store.getState().startGameWithRosters(p1, p2, { scenario: 'meetingEngagement' });

let state = store.getState();
let whirlwind = state.whirlwinds[0];
if (!whirlwind) {
  const center = Array.from(state.hexsonCenters)[0].split(',').map(Number);
  whirlwind = {
    id: 'test-whirlwind',
    position: { q: center[0], r: center[1] },
    etherCrystals: 3,
    allegiance: null,
    domain: null,
  };
}
const unit = state.units.find(item => item.size === 'infantry') ?? state.units[0];
const units = state.units.map(item =>
  item.id === unit.id
    ? {
        ...item,
        position: whirlwind.position,
        deployed: true,
        reserve: false,
        activated: false,
        hp: item.maxHp,
        stateMarkers: [],
        statuses: [],
        timeMarkers: 0,
        attackTiles: [
          ...item.attackTiles,
          { id: 'test-investigate', name: 'Исследовать', kind: 'investigate' as const, timeCost: 1, range: 1, pool: { attack: 1, agility: 0, mastery: 0 } },
        ],
      }
    : item,
);
store.setState({
  units,
  whirlwinds: state.whirlwinds.length ? state.whirlwinds : [whirlwind],
  setupStage: 'complete',
  phase: 'activation',
  turn: 1,
  currentPlayer: unit.player,
  activeUnitId: null,
  activation: null,
  ethereal: emptyEtherealState(),
  pendingEtherealReactivation: null,
  matchFinished: false,
});

const resolveEffects = (label: string) => {
  for (let guard = 0; guard < 30; guard += 1) {
    const current = store.getState();
    const request = [...current.selectionStack]
      .reverse()
      .find(item => item.payload?.purpose === 'ethereal');
    if (request) {
      console.log(`  [${label}] choice: ${request.title} -> ${request.options[0]?.label}`);
      current.chooseEtherealOption(request.options[0]!.id);
      continue;
    }
    if (current.ethereal.context) {
      console.log(`  [${label}] STUCK:`, current.ethereal.draws, current.ethereal.context);
      return false;
    }
    return true;
  }
  console.log(`  [${label}] guard exhausted`);
  return false;
};

console.log(`Units ${state.units.length}, whirlwinds ${store.getState().whirlwinds.length}, test unit ${unit.name} at ${hexKey(whirlwind.position)}`);
store.getState().beginActivation(unit.id);
state = store.getState();
console.log(`Activation: ${state.activation ? 'active' : 'none'}, ethereal cards ${state.ethereal.draws.length}`);
resolveEffects('hit');
state = store.getState();
console.log(`After hit: ethereal draws ${state.ethereal.draws.length}, active ${state.activation?.unitId}, phase ${state.phase}`);
if (state.activation) {
  const actor = state.units.find(item => item.id === state.activation?.unitId);
  const tile = actor?.attackTiles.find(item => item.kind === 'investigate');
  console.log(`Investigate tile: ${tile?.name ?? 'none'}; time ${actor?.timeMarkers}`);
  if (tile) {
    store.getState().selectAction(tile.id);
    state = store.getState();
    if (state.pendingActionRoll) {
      console.log('  continue action roll');
      state.continueActionRoll();
    }
    resolveEffects('research');
  }
}
state = store.getState();
console.log(`Final: logs top:`);
for (const entry of state.logs.slice(0, 18)) console.log(`- [${entry.step ?? ''}] ${entry.text}`);
console.log(`Deck size ${state.ethereal.deck.length}, unreturned ${state.ethereal.unreturned.length}, draws ${state.ethereal.draws.length}`);
