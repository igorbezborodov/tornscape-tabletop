import { readFileSync } from 'node:fs';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor } from '../src/agent/legal';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';

const fixture = JSON.parse(
  readFileSync('tests/fixtures/investigate-ui.json', 'utf8'),
);
const saved = fixture.state ?? fixture;
saved.terrain = new Map(saved.terrain.__tornscapeMap ?? saved.terrain);
saved.hexsonCenters = new Set(
  saved.hexsonCenters.__tornscapeSet ?? saved.hexsonCenters,
);

const store = useGameStore;
store.getState().hydrateGame(saved);
const base = store.getState();
const attacker = base.units.find(item => item.player === 'player1')!;
const defender = base.units.find(item => item.player === 'player2')!;

const stage = {
  attackerId: attacker.id,
  targetId: defender.id,
  phase: 'comparison' as const,
  attackDice: [{ id: 'a1', type: 'attack' as const, face: 'critical' as const }],
  defenseDice: [{ id: 'd1', type: 'defense' as const, face: 'critical' as const }],
  steps: [],
  ctx: {
    kind: 'melee' as const,
    action: {
      id: 'test-melee',
      name: 'Удар',
      kind: 'meleeAttack' as const,
      timeCost: 1,
      range: 1,
      pool: { attack: 1, agility: 0, mastery: 0 },
    },
  },
  staged: {
    attackCrystalUsed: false,
    defenseCrystalUsed: false,
    attackerStep4: 0,
    defenderStep5: 0,
    defenderStep8: 0,
    attackerStep9: 0,
  },
};

store.setState({
  pendingAttackStage: stage as never,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  godStack: [],
  godPriority: null,
  pendingStep11: null,
  pendingActionRoll: null,
  pendingFreeAttackPlan: null,
  selectionStack: [],
  ethereal: emptyEtherealState(),
  phase: 'activation',
  currentPlayer: 'player1',
  setupStage: 'complete',
});

const prompt = promptFor(store.getState());
if (!prompt || prompt.kind !== 'attackStage') {
  throw new Error('Для сравнения кубиков не создан промпт');
}
if (prompt.player !== 'player2') {
  throw new Error(`Окно Критов Защиты принадлежит ${prompt.player}, а не защитнику`);
}
const ids = prompt.options.map(option => option.id);
for (const id of [
  'defenseCritical:cancelCritical',
  'defenseCritical:counter',
  'continue',
]) {
  if (!ids.includes(id)) throw new Error(`В окне нет опции ${id}`);
}

const botCommands = legalCommandsFor(store.getState(), 'player2');
for (const id of ['defenseCritical:cancelCritical', 'defenseCritical:counter']) {
  if (
    !botCommands.some(
      command => command.type === 'promptOption' && command.optionId === id,
    )
  ) {
    throw new Error(`Бот не получил команду ${id}`);
  }
}
if (legalCommandsFor(store.getState(), 'player1').length > 0) {
  throw new Error('Атакующий получил управление в окне защитника');
}

store.getState().setDefenseCriticalStrategy('cancelCritical');
if (
  store.getState().pendingAttackStage?.ctx.defenseCriticalStrategy !==
  'cancelCritical'
) {
  throw new Error('Бот не смог выбрать стратегию Критов Защиты');
}
const afterChoice = promptFor(store.getState());
if (
  !afterChoice ||
  afterChoice.options.some(option => option.id.startsWith('defenseCritical:'))
) {
  throw new Error('Окно Критов Защиты повторно предлагает выбор стратегии');
}
const afterCommands = legalCommandsFor(store.getState(), 'player2');
if (
  !afterCommands.some(
    command => command.type === 'promptOption' && command.optionId === 'continue',
  )
) {
  throw new Error('После выбора стратегии бот не может рассчитать урон');
}

console.log('OK: бот-защитник выбирает Критические Успехи Защиты');
