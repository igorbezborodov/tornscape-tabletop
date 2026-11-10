import { readFileSync } from 'node:fs';
import { useGameStore } from '../src/store/gameStore';
import { useAgentConfigStore } from '../src/agent/configStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor } from '../src/agent/legal';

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

useAgentConfigStore.getState().resetControllers();
useAgentConfigStore.getState().setBot('player1', true, 1);
useAgentConfigStore.getState().setController('player2', { kind: 'human' });

store.setState({
  pendingAttack: null,
  pendingAttackStage: null,
  pendingStep11: null,
  pendingActionRoll: null,
  selectionStack: [],
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: 'test-melee',
    reachable: [],
    targetIds: [defender.id],
    hazardsTriggered: [],
    selectedTargetId: defender.id,
    targetConfirmed: true,
    counterOptions: [
      {
        unitId: defender.id,
        name: defender.name,
        tiles: [{ id: 'test-melee', name: 'Удар' }],
      },
    ],
    pendingCounters: [],
    humanReactionPending: 'player2',
  },
  phase: 'activation',
  currentPlayer: 'player1',
  setupStage: 'complete',
});

const prompt = promptFor(store.getState());
if (!prompt || prompt.player !== 'player2') {
  throw new Error(
    `Окно Реакций принадлежит ${prompt?.player ?? '—'}, а не защитнику`,
  );
}
if (prompt.payload?.purpose !== 'humanReaction') {
  throw new Error('Окно Реакций защитника не отмечено');
}
if (legalCommandsFor(store.getState(), 'player1').length > 0) {
  throw new Error('Бот-атакующий продолжает действовать в окне Реакций');
}
const humanCommands = legalCommandsFor(store.getState(), 'player2');
if (
  !humanCommands.some(
    command => command.type === 'promptOption' && command.optionId === 'continue',
  )
) {
  throw new Error('Защитник не получил возможность продолжить атаку');
}

// Результат предыдущей атаки не должен подавлять окно Реакции: именно
// из-за этого бот зацикливался на «подтвердить атаку» и партия зависала.
store.setState({
  pendingAttack: {
    attackerId: attacker.id,
    targetId: defender.id,
    attackerName: attacker.name,
    targetName: defender.name,
    result: {} as never,
  },
});
const stalePrompt = promptFor(store.getState());
if (stalePrompt?.payload?.purpose !== 'humanReaction') {
  throw new Error('Старый результат атаки скрыл окно Реакции защитника');
}

// «Продолжить без Встречной Атаки» должно снимать ожидание Реакции.
store.getState().confirmAttack(defender.id, { skipReactions: true });
if (store.getState().activation?.humanReactionPending) {
  throw new Error('Окно Реакции осталось висеть после продолжения атаки');
}

console.log('OK: при атаке бота окно Реакций принадлежит защитнику-человеку');
