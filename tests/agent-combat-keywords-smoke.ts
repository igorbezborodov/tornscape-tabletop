/**
 * Бот должен выбирать вторичные цели Мультиатаки по их боевой ценности.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import type { ActionTile, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  for (let index = 0; index < 3; index += 1) {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${tag === 'p1' ? 'Рубака' : 'Враг'} ${index}`,
      points: index === 0 ? 100 : 40,
      limit: 3,
      weight: 0,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
      health: 20,
      defenseDice: 0,
      moveStep: 3,
      size: 'infantry',
    });
  }
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const p1 = base.units.filter(unit => unit.player === 'player1');
const p2 = base.units.filter(unit => unit.player === 'player2');
const attackerBase = p1[0]!;
const [targetBase, secondaryBase, thirdBase] = p2;
const plain = base.grid.filter(hex => !base.terrain.has(hexKey(hex)));
const center = plain[0]!;
const neighbors = hexNeighbors(center).filter(hex =>
  plain.some(cell => hexKey(cell) === hexKey(hex)),
);
if (neighbors.length < 3) throw new Error('Нужны три смежные цели');
const multiTile: ActionTile = {
  id: 'bot-multi',
  name: 'Мультиудар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 3, mastery: 1, agility: 0 },
  multi: 2,
};
const clean = (unit: Unit, position: { q: number; r: number }, hp = 20): Unit => ({
  ...unit,
  position,
  deployed: true,
  reserve: false,
  hp,
  maxHp: 20,
  attackTiles: [],
  stateMarkers: [],
  statuses: [],
  defensePool: { defense: 0, agility: 0 },
});
const attacker: Unit = {
  ...clean(attackerBase, center),
  attackTiles: [multiTile],
  timeMarkers: 2,
};
const target = clean(targetBase!, neighbors[0]!, 20);
const secondary = clean(secondaryBase!, neighbors[1]!, 2);
const third = clean(thirdBase!, neighbors[2]!, 20);
store.setState({
  ...base,
  units: [attacker, target, secondary, third],
  terrain: new Map(),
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
    selectedActionId: multiTile.id,
    selectedTargetId: target.id,
    targetConfirmed: false,
    reachable: [],
    targetIds: [target.id],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
  },
  pendingAttackStage: null,
  pendingStep11: null,
  pendingAreaTargets: [],
  matchFinished: false,
} as never);
const state = store.getState();
const prompt = promptFor(state);
if (!prompt || prompt.kind !== 'attackConfirm') {
  throw new Error(`Не открылось подтверждение атаки: ${prompt?.kind}`);
}
const commands = legalCommandsFor(state, prompt.player);
const withMulti = commands.filter(
  command =>
    command.type === 'confirmAttack' &&
    (command.secondaryMultiTargets?.length ?? 0) > 0,
);
if (withMulti.length === 0) {
  throw new Error('Бот не получил вариантов выбора вторичных целей Мультиатаки');
}
const decision = createHeuristicPolicy(
  17,
  undefined,
  'hard',
  'balanced',
)({
  state,
  observation: observationFor(state, prompt.player),
  prompt,
  commands,
});
if (
  decision?.command.type !== 'confirmAttack' ||
  !(decision.command.secondaryMultiTargets?.length)
) {
  throw new Error(
    `Бот не выбрал вторичную цель Мультиатаки: ${JSON.stringify(decision?.command)}`,
  );
}
if (!decision.command.secondaryMultiTargets.includes(secondary.id)) {
  throw new Error(
    `Бот не выбрал раненую цель Мультиатаки: ${JSON.stringify(decision.command.secondaryMultiTargets)}`,
  );
}

console.log('agent-combat-keywords-smoke: ok');
