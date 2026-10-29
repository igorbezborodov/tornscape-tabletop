import { hexsonDistance, hexsonNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor } from '../src/agent/legal';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const store = useGameStore;
const ranged: ActionTile = {
  id: 'reflector-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const unit = (
  id: string,
  name: string,
  options: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'reflector-test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 30,
  ...options,
});

store.getState().startGameWithRosters(
  [
    unit('p1-shooter', 'Стрелок', {
      keywords: ['Лук'],
      attackTiles: [ranged],
    }),
    unit('p1-reflector', 'Рефлектор', {
      abilities: [{ name: 'ОПТИЧЕСКИЙ РЕФЛЕКТОР', text: '' }],
    }),
  ],
  [unit('p2-target', 'Цель')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = store.getState();
const shooter = base.units.find(item => item.name === 'Стрелок')!;
const reflector = base.units.find(item => item.name === 'Рефлектор')!;
const target = base.units.find(item => item.name === 'Цель')!;
const centers = [...base.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const center = centers.find(item => {
  const ring1 = hexsonNeighbors(item).filter(hex =>
    base.hexsonCenters.has(`${hex.q},${hex.r}`),
  );
  return (
    ring1.some(hex =>
      hexsonNeighbors(hex).some(next =>
        base.hexsonCenters.has(`${next.q},${next.r}`),
      ),
    )
  );
});
if (!center) throw new Error('Нет подходящего центра поля');
const ring2 = centers.filter(item => hexsonDistance(center, item) === 2);
const reflectorCenter = ring2[0];
const ring3 = centers.find(
  item =>
    hexsonDistance(center, item) === 3 &&
    hexsonDistance(reflectorCenter, item) === 1,
);
if (!reflectorCenter || !ring3) {
  throw new Error('Не найдены Гексоны для проверки Рефлектора');
}

store.setState({
  units: base.units.map(item =>
    item.id === shooter.id
      ? {
          ...shooter,
          position: center,
          deployed: true,
          reserve: false,
          hp: 10,
          maxHp: 10,
          timeMarkers: 2,
          activated: false,
          stateMarkers: [],
          statuses: [],
          effects: [],
          properties: undefined,
        }
      : item.id === reflector.id
        ? {
            ...reflector,
            position: reflectorCenter,
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
          }
        : {
            ...target,
            position: ring3,
            deployed: true,
            reserve: false,
            hp: 10,
            maxHp: 10,
          },
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: shooter.id,
  activation: {
    unitId: shooter.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    selectedTargetId: null,
    targetConfirmed: false,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    counterOptions: [],
    pendingCounters: [],
  },
  pendingAttackStage: null,
  pendingStep11: null,
  selectionStack: [],
  matchFinished: false,
});

store.getState().selectAction(ranged.id);
let state = store.getState();
const targetIds = state.activation?.targetIds ?? [];
if (!targetIds.includes(target.id)) {
  throw new Error('Цель через «Оптический Рефлектор» не попала в список целей');
}

const prompt = promptFor(state);
const isAttackTarget =
  prompt?.kind === 'attackTarget' ||
  (prompt?.kind === 'selection' &&
    prompt.payload?.purpose === 'attackTarget');
if (!prompt || !isAttackTarget) {
  throw new Error('Бот не получил окно выбора цели атаки');
}
const commands = legalCommandsFor(state, 'player1');
const policy = createHeuristicPolicy(1, undefined, 'normal', 'balanced');
const decision = policy({ state, observation: state as never, prompt, commands });
const chosenTarget =
  decision?.command.type === 'selectAttackTarget'
    ? decision.command.targetId
    : decision?.command.type === 'promptOption'
      ? decision.command.optionId
      : null;
if (chosenTarget !== target.id) {
  throw new Error('Эвристический бот не выбрал цель через «Оптический Рефлектор»');
}

console.log('OK: «Оптический Рефлектор» — цель в 3 Гексонах доступна, бот её выбирает');
