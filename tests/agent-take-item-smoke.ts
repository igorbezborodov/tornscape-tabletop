/**
 * Бот и окно «Взять предмет».
 *
 * Регресс: при двух объектах окно открывается без выбранной цели. Раньше
 * эвристика выбирала «Подтвердить» (оценка 2 против 1 у объектов), движок
 * ничего не делал, окно повторялось — партия зависала. Бот обязан сначала
 * выбрать объект, и только затем подтверждать.
 */
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { observationFor } from '../src/agent/observation';
import type { AgentPrompt } from '../src/agent/types';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

const melee: ActionTile = {
  id: 'take-item-test-melee',
  name: 'Атака',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 1, agility: 0, mastery: 0 },
};
const unit = (id: string): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 8,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [melee],
  points: 100,
  isLeader: true,
  keywords: [],
  abilities: [],
  equipment: [],
});
useGameStore
  .getState()
  .startGameWithRosters([unit('take-item-a')], [unit('take-item-b')], {
    scenario: 'meetingEngagement',
    hazard: 'none',
  });
const state = useGameStore.getState();
const observation = observationFor(state, 'player1');
const policy = createHeuristicPolicy(11, undefined, 'hard', 'balanced');

const makePrompt = (selectedId: string | null): AgentPrompt => ({
  id: 'take-item-prompt',
  kind: 'takeItem',
  player: 'player1',
  title: '«Взять предмет»: выберите объект',
  required: true,
  selectedIds: selectedId ? [selectedId] : [],
  options: [
    { id: 'item:first', label: 'Первый' },
    { id: 'item:second', label: 'Второй' },
    { id: 'resolve', label: 'Подтвердить' },
    { id: 'cancel', label: 'Отменить' },
  ],
  payload: {
    unitId: 'take-item-a',
    actionId: 'takeItem',
    selectedId,
  },
});

const choose = (selectedId: string | null): string => {
  const prompt = makePrompt(selectedId);
  const decision = policy({
    state,
    observation,
    prompt,
    commands: prompt.options.map(option => ({
      type: 'promptOption' as const,
      optionId: option.id,
    })),
  });
  if (!decision || decision.command.type !== 'promptOption') {
    throw new Error('Политика не выбрала вариант окна «Взять предмет»');
  }
  return decision.command.optionId;
};

const withoutSelection = choose(null);
if (withoutSelection === 'resolve') {
  throw new Error('Бот подтвердил «Взять предмет» без выбранного объекта');
}
if (!withoutSelection.startsWith('item:')) {
  throw new Error(`Бот выбрал не объект: ${withoutSelection}`);
}
if (choose('item:first') !== 'resolve') {
  throw new Error('После выбора объекта бот не подтвердил действие');
}

console.log('agent-take-item-smoke: ok');
