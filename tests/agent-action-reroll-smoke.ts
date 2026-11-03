/**
 * Бот анализирует перебросы броска действия: бесплатная Ловкость и трата
 * Кристаллов Эфира применяются только при ожидаемой выгоде.
 */
import { legalCommandsFor } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
import { promptFor } from '../src/agent/prompts';
import { useGameStore } from '../src/store/gameStore';
import type { DieResult, RosterUnitInput } from '../src/types/game';

const unit = (id: string, hp = 10): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  hp,
} as RosterUnitInput);

useGameStore.getState().startGameWithRosters(
  [unit('reroll-bot')],
  [unit('reroll-target')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const bot = base.units.find(entry => entry.name === 'reroll-bot')!;
const target = base.units.find(entry => entry.name === 'reroll-target')!;
const die = (
  id: string,
  type: DieResult['type'],
  face: DieResult['face'],
): DieResult => ({ id, type, face });

const choose = (
  dice: DieResult[],
  options: {
    crystals?: number;
    fate?: boolean;
    resolution?: {
      kind: 'specialHeal' | 'specialDamage';
      targetHp: number;
    };
  } = {},
) => {
  useGameStore.setState({
    units: base.units.map(entry => {
      if (entry.id === target.id) {
        return { ...entry, hp: options.resolution?.targetHp ?? entry.hp };
      }
      if (entry.id === bot.id && options.fate) {
        return {
          ...entry,
          equipment: [
            {
              slug: 'fate_cards',
              name: 'Карты Судьбы',
              points: 2,
              discarded: false,
            },
          ],
        };
      }
      return entry;
    }),
    crystals: { player1: options.crystals ?? 0, player2: 0 },
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    pendingActionRoll: {
      unitId: bot.id,
      actionId: options.resolution ? 'special-action' : 'investigate',
      dice,
      ...(options.resolution
        ? {
            resolution: {
              kind: options.resolution.kind,
              targetId: target.id,
              tileName: 'Тестовое действие',
              timeCost: 1,
            },
          }
        : {}),
    },
  });
  const state = useGameStore.getState();
  const prompt = promptFor(state);
  if (!prompt || prompt.kind !== 'actionRoll') {
    throw new Error('Нет окна броска действия');
  }
  const commands = legalCommandsFor(state, 'player1');
  const decision = createHeuristicPolicy(1, undefined, 'hard', 'balanced')({
    state,
    observation: observationFor(state, 'player1'),
    prompt,
    commands,
  });
  if (!decision) throw new Error('Политика не выбрала команду');
  return decision.command;
};

// Бесплатная Ловкость: зелёный успех + пустой красный кубик.
{
  const command = choose(
    [die('green', 'agility', 'success'), die('red', 'attack', 'blank')],
    { crystals: 2, resolution: { kind: 'specialHeal', targetHp: 5 } },
  );
  if (
    command.type !== 'promptOption' ||
    !command.optionId.startsWith('actionReroll:agility:')
  ) {
    throw new Error(`Бот не использовал Ловкость: ${JSON.stringify(command)}`);
  }
}

// Только эфир: пустой кубик можно перебросить за Кристалл.
{
  const command = choose([die('red', 'attack', 'blank')], { crystals: 2 });
  if (
    command.type !== 'promptOption' ||
    !command.optionId.startsWith('actionReroll:ether:')
  ) {
    throw new Error(`Бот не потратил эфир на переброс: ${JSON.stringify(command)}`);
  }
}

// Лечение при полных Жизнях: результат уже не улучшить, эфир сохраняется.
{
  const command = choose([die('red', 'attack', 'blank')], {
    crystals: 2,
    resolution: { kind: 'specialHeal', targetHp: 10 },
  });
  if (command.type !== 'promptOption' || command.optionId !== 'continue') {
    throw new Error(`Бот потратил эфир без выгоды: ${JSON.stringify(command)}`);
  }
}

// «Карты Судьбы»: бот выбирает только пустой Кубик Атаки, а успех сохраняет.
{
  const command = choose(
    [
      die('fate-success', 'attack', 'success'),
      die('fate-blank', 'attack', 'blank'),
    ],
    {
      fate: true,
      resolution: { kind: 'specialHeal', targetHp: 5 },
    },
  );
  if (
    command.type !== 'promptOption' ||
    !command.optionId.startsWith('actionReroll:fate:') ||
    !command.optionId.includes('fate-blank') ||
    command.optionId.includes('fate-success')
  ) {
    throw new Error(
      `Бот не выбрал кубики для «Карт Судьбы»: ${JSON.stringify(command)}`,
    );
  }
}

console.log('agent-action-reroll-smoke: ok');
