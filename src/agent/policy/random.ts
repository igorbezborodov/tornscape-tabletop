import type {
  AgentCommand,
  AgentDecision,
  AgentObservation,
  AgentPrompt,
} from '../types';
import type { GameState } from '../../store/gameStore';

export type AgentPolicyInput = {
  state: GameState;
  observation: AgentObservation;
  prompt: AgentPrompt;
  commands: AgentCommand[];
};

export type AgentPolicy = (input: AgentPolicyInput) => AgentDecision | null;

/** Детерминированный генератор для выбора случайной легальной команды. */
export const createSeededRandom = (seed: number): (() => number) => {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const describeCommand = (command: AgentCommand): string => {
  switch (command.type) {
    case 'promptOption':
      return `вариант «${command.optionId}»`;
    case 'beginActivation':
      return `Активация «${command.unitId}»`;
    case 'activateFromReserve':
      return `Активация из Резерва «${command.unitId}»`;
    case 'deployUnit':
      return `выставление «${command.unitId}» в ${command.hex.q},${command.hex.r}`;
    case 'deployToReserve':
      return `Резерв «${command.unitId}»`;
    case 'deployToFlank':
      return `Атака с Фланга «${command.unitId}»`;
    case 'deployToAmbush':
      return `Засада «${command.unitId}»`;
    case 'finishDeployment':
      return 'завершение расстановки';
    case 'discardEquipment':
      return `сброс снаряжения «${command.slug}»`;
    case 'selectAction':
      return `Действие «${command.actionId}»`;
    case 'move':
      return `перемещение в ${command.to.q},${command.to.r}`;
    case 'selectAttackTarget':
      return `цель «${command.targetId}»`;
    case 'rotateRegionAttack':
      return `поворот региона ${command.orientation + 1}/6`;
    case 'confirmRegionAttack':
      return 'подтверждение региона атаки';
    case 'confirmAttack':
      return `подтверждение атаки по «${command.targetId}»`;
    case 'finishActivation':
      return 'завершение Активации';
    case 'advancePhase':
      return 'переход к следующей фазе';
    case 'rollInitiative':
      return 'бросок инициативы';
    case 'endTurn':
      return 'завершение хода';
    case 'startWhirlwindMovement':
      return 'начало движения Вихрей';
    case 'selectWhirlwind':
      return `Вихрь «${command.whirlwindId}»`;
    case 'rollWhirlwindMovement':
      return 'бросок движения Вихря';
    case 'rotateWhirlwind':
      return `поворот Вихря ${command.orientation}`;
    default:
      return 'команда';
  }
};

/** Первая версия политики: равномерно случайный легальный ход. */
export const createRandomPolicy = (seed: number): AgentPolicy => {
  const random = createSeededRandom(seed);
  return ({ prompt, commands }) => {
    if (commands.length === 0) return null;
    const index = Math.floor(random() * commands.length);
    const command = commands[index]!;
    return {
      promptId: prompt.id,
      command,
      rationale: `Случайный легальный ход: ${describeCommand(command)}.`,
      score: 0,
    };
  };
};

export { describeCommand };
