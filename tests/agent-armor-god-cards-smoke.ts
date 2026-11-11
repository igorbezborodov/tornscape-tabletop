/**
 * «Воля Света» защищает от огня/холода/электричества/яда, а «Укрепить
 * Доспех» — от физического урона. Бот не должен путать карты местами.
 */
import { useGameStore } from '../src/store/gameStore';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import type { AgentPrompt } from '../src/agent/types';
import type { RosterUnitInput } from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 6,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 2, agility: 0 },
  attackTiles: [],
  points: 50,
});

useGameStore.getState().startGameWithRosters(
  [unit('p1-attacker', 'player1')],
  [unit('p2-defender', 'player2'), unit('p2-ally', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const defenders = base.units.filter(item => item.player === 'player2');
const defender = defenders[0]!;
const ally = defenders[1]!;

const setAttack = (damageType: 'physical' | 'poison') => {
  useGameStore.setState({
    ...base,
    units: base.units.map(item =>
      item.id === attacker.id || item.id === defender.id
        ? { ...item, deployed: true, reserve: false, hp: 6, maxHp: 6 }
        : item.id === ally.id
          ? { ...item, deployed: true, reserve: false, hp: 6, maxHp: 6 }
          : item,
    ),
    pendingAttackStage: {
      ctx: {
        action: {
          id: 'test-attack',
          name: 'Выстрел',
          kind: 'rangedAttack',
          timeCost: 1,
          range: 3,
          damage: 2,
          damageType,
          pool: { attack: 3, mastery: 0, agility: 0 },
        },
        kind: 'ranged',
        defender: {
          name: defender.name,
          size: defender.size,
          defensePool: defender.defensePool,
        },
      },
      targetName: defender.name,
      steps: [],
      attackDice: [
        { id: 'die-1', type: 'attack', face: 'success' },
        { id: 'die-2', type: 'attack', face: 'success' },
      ],
      defenseDice: [],
      phase: 'attackerReroll',
      attackerId: attacker.id,
      targetId: defender.id,
    },
    godReactionWindow: {
      player: 'player2',
      timing: 'combat',
      title: 'Перед Броском Защиты',
      key: 'test-window',
    },
    logs: [],
    matchFinished: false,
  } as never);
};

const choose = (prompt: AgentPrompt, commands: Parameters<
  ReturnType<typeof createHeuristicPolicy>
>[0]['commands']) => {
  const state = useGameStore.getState();
  return createHeuristicPolicy(1, undefined, 'hard', 'balanced')({
    state,
    observation: observationFor(state, prompt.player),
    prompt,
    commands,
  });
};

const cardPrompt = (): AgentPrompt => ({
  id: 'test-armor-card',
  kind: 'godCard',
  player: 'player2',
  title: 'Окно Карт Богов',
  required: false,
  options: [
    { id: 'card:will_of_light', label: 'Воля Света' },
    { id: 'card:strengthen_the_armor', label: 'Укрепить Доспех' },
    { id: 'pass', label: 'Пропустить' },
  ],
  payload: { stage: 'reactionWindow', pendingSlug: null, priority: 'player2' },
});
const cardCommands = [
  { type: 'promptOption' as const, optionId: 'card:will_of_light' },
  { type: 'promptOption' as const, optionId: 'card:strengthen_the_armor' },
  { type: 'promptOption' as const, optionId: 'pass' },
];

setAttack('physical');
let decision = choose(cardPrompt(), cardCommands);
if (decision?.command.type !== 'promptOption' || decision.command.optionId !== 'card:strengthen_the_armor') {
  throw new Error(`Против физического урона выбрана не та карта: ${JSON.stringify(decision?.command)}`);
}

setAttack('poison');
decision = choose(cardPrompt(), cardCommands);
if (decision?.command.type !== 'promptOption' || decision.command.optionId !== 'card:will_of_light') {
  throw new Error(`Против яда выбрана не та карта: ${JSON.stringify(decision?.command)}`);
}

const targetPrompt: AgentPrompt = {
  id: 'test-armor-target',
  kind: 'godCard',
  player: 'player2',
  title: 'Выберите цель',
  required: true,
  options: [
    { id: `target:${defender.id}`, label: 'Защитник' },
    { id: `target:${ally.id}`, label: 'Союзник' },
  ],
  payload: { stage: 'chooseTarget', pendingSlug: 'will_of_light', priority: 'player2' },
};
const targetDecision = choose(targetPrompt, [
  { type: 'promptOption', optionId: `target:${defender.id}` },
  { type: 'promptOption', optionId: `target:${ally.id}` },
]);
if (
  targetDecision?.command.type !== 'promptOption' ||
  targetDecision.command.optionId !== `target:${defender.id}`
) {
  throw new Error(`Карта наложена не на защищающегося: ${JSON.stringify(targetDecision?.command)}`);
}

console.log('OK: бот выбирает Карту Бога по виду урона и цель атаки');
