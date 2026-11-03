/**
 * Бот должен целенаправленно взлетать, если «Удар с небес» даёт ему
 * выгодную позицию, и затем приземляться в лучшую из доступных точек.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexDistance, hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor, applyAgentCommand } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import type { ActionTile } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: tag === 'p1' ? 'Летун' : 'Цель',
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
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
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(
      whirlwind => hexKey(whirlwind.position) === hexKey(hex),
    ),
);
if (plainHexes.length < 10) throw new Error('Не найдены свободные гексы');
const flight: ActionTile = {
  id: 'test-flight',
  name: 'Взлететь в небо',
  kind: 'special',
  timeCost: 1,
  range: 0,
  pool: { attack: 0, agility: 0, mastery: 0 },
  description: 'Подняться в воздух.',
};
const airdrop: ActionTile = {
  id: 'test-airdrop',
  name: 'Удар с небес',
  kind: 'special',
  timeCost: 1,
  range: 0,
  pool: { attack: 0, agility: 0, mastery: 0 },
  description: 'Приземлиться в пределах 2 Гексонов.',
};
const melee: ActionTile = {
  id: 'test-melee',
  name: 'Атака Ближнего Боя',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const currentHex = plainHexes[0]!;
const enemyHex = plainHexes.find(
  hex => hexDistance(currentHex, hex) === 2,
)!;
if (!enemyHex) throw new Error('Не найдена цель на дистанции 2');
const unit = {
  ...p1,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  position: currentHex,
  timeMarkers: 2,
  airborne: false,
  airborneOrigin: undefined,
  attackTiles: [flight, airdrop, melee],
  specialAttackTiles: [],
  temporaryActionTiles: [],
  statuses: [],
  stateMarkers: [],
};
const enemy = {
  ...p2,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  position: enemyHex,
  attackTiles: [melee],
  statuses: [],
  stateMarkers: [],
};
store.setState({
  ...base,
  units: [unit, enemy],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: unit.id,
  activation: {
    unitId: unit.id,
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
    startPosition: currentHex,
  },
  pendingAbilityChoice: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingActionRoll: null,
  pendingTakeItem: null,
  pendingRampageCancel: null,
  pendingFeast: null,
  selectionStack: [],
  log: [],
  logs: [],
  matchFinished: false,
} as never);

const choose = (seed = 5) => {
  const state = useGameStore.getState();
  const prompt = promptFor(state);
  if (!prompt) throw new Error('Нет окна для бота');
  const commands = legalCommandsFor(state, prompt.player);
  if (commands.length === 0) throw new Error('Нет команд для бота');
  const decision = createHeuristicPolicy(seed, undefined, 'hard', 'aggressive')({
    state,
    observation: observationFor(state, prompt.player),
    prompt,
    commands,
  });
  if (!decision) throw new Error('Бот не принял решение');
  return { state, prompt, commands, decision };
};

let result = choose();
if (
  result.decision.command.type !== 'selectAction' ||
  result.decision.command.actionId !== flight.id
) {
  throw new Error(
    `Бот не взлетел для выгодного удара: ${JSON.stringify(result.decision.command)}`,
  );
}
if (!applyAgentCommand(result.decision.command)) {
  throw new Error('Взлёт не применился');
}
let afterFlight = useGameStore.getState();
if (!afterFlight.units.find(entry => entry.id === unit.id)?.airborne) {
  throw new Error('После взлёта миниатюра не в воздухе');
}
result = choose();
if (
  result.decision.command.type !== 'selectAction' ||
  result.decision.command.actionId !== airdrop.id
) {
  throw new Error(
    `Бот не выбрал «Удар с небес» после взлёта: ${JSON.stringify(result.decision.command)}`,
  );
}
if (!applyAgentCommand(result.decision.command)) {
  throw new Error('«Удар с небес» не применился');
}
const landingPrompt = promptFor(useGameStore.getState());
if (landingPrompt?.kind !== 'abilityChoice') {
  throw new Error(`Не открылся выбор приземления: ${landingPrompt?.kind}`);
}
const landingCommands = legalCommandsFor(
  useGameStore.getState(),
  landingPrompt.player,
);
const landingDecision = createHeuristicPolicy(
  5,
  undefined,
  'hard',
  'aggressive',
)({
  state: useGameStore.getState(),
  observation: observationFor(useGameStore.getState(), landingPrompt.player),
  prompt: landingPrompt,
  commands: landingCommands,
});
if (
  landingDecision?.command.type !== 'promptOption' ||
  !/^-?\d+,-?\d+$/.test(landingDecision.command.optionId)
) {
  throw new Error(
    `Бот не выбрал Гекс приземления: ${JSON.stringify(landingDecision?.command)}`,
  );
}
if (!applyAgentCommand(landingDecision.command)) {
  throw new Error('Приземление не применилось');
}
const landed = useGameStore.getState().units.find(entry => entry.id === unit.id)!;
if (landed.airborne || !landed.deployed) {
  throw new Error('После приземления миниатюра осталась в небе');
}
if (
  (landed.meleeAttackBonusUntilActivation ?? 0) <= 0 &&
  (landed.meleeMasteryBonusUntilActivation ?? 0) <= 0
) {
  throw new Error('«Удар с небес» не дал бонусы к атаке');
}

console.log('agent-flight-smoke: ok');
