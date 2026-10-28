import {
  useGameStore,
  type GameState,
} from '../store/gameStore';
import type { PlayerId } from '../types/game';
import type {
  AgentCommand,
  AgentDecision,
  AgentPrompt,
  ControllerConfig,
} from './types';
import { observationFor } from './observation';
import { promptFor } from './prompts';
import { applyAgentCommand, legalCommandsFor } from './legal';
import { createRandomPolicy, type AgentPolicy } from './policy/random';

export type AgentRunnerConfig = {
  controllers: Record<PlayerId, ControllerConfig>;
  /** Максимум шагов одного запуска; защита от бесконечного цикла. */
  maxSteps?: number;
  /** Задержка между решениями при запуске через start(). */
  intervalMs?: number;
  /** Колбэк для UI/тестов: решение и состояние до его применения. */
  onDecision?: (decision: AgentDecision, state: GameState) => void;
  /** Колбэк автоматической остановки: партия завершена или ход человека. */
  onStop?: () => void;
};

export type AgentRunResult = {
  steps: number;
  finished: boolean;
  reason: 'finished' | 'human-turn' | 'no-prompt' | 'stuck' | 'max-steps';
  lastPromptId: string | null;
};

/**
 * Ведёт партию за ботов, используя те же публичные действия, что и интерфейс.
 *
 * Раннер не хранит копию правил: он получает окно ввода из `promptFor`,
 * команды из `legalCommandsFor` и применяет их через `applyAgentCommand`.
 */
export class AgentRunner {
  private readonly config: AgentRunnerConfig;
  private readonly policies: Record<PlayerId, AgentPolicy>;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(config: AgentRunnerConfig) {
    this.config = config;
    const policyFor = (player: PlayerId): AgentPolicy => {
      const controller = config.controllers[player];
      if (controller.kind !== 'bot') {
        return () => null;
      }
      return createRandomPolicy(controller.seed);
    };
    this.policies = {
      player1: policyFor('player1'),
      player2: policyFor('player2'),
    };
  }

  /** Один шаг: выбрать команду и применить её. */
  step(): AgentDecision | null {
    const state = useGameStore.getState();
    if (state.matchFinished) return null;
    const prompt = promptFor(state);
    if (!prompt) return null;
    const controller = this.config.controllers[prompt.player];
    if (controller.kind !== 'bot') return null;

    let commands = legalCommandsFor(state, prompt.player);
    if (commands.length === 0) {
      const fallback = fallbackCommand(prompt);
      if (!fallback) {
        return null;
      }
      commands = [fallback];
    }

    const observation = observationFor(state, prompt.player);
    for (let attempt = 0; attempt < Math.min(commands.length, 6); attempt += 1) {
      const decision = this.policies[prompt.player]({
        state,
        observation,
        prompt,
        commands,
      });
      if (!decision) return null;
      if (applyAgentCommand(decision.command)) {
        useGameStore.getState().logAgentDecision(decision.rationale, {
          promptId: prompt.id,
          promptKind: prompt.kind,
          player: prompt.player,
          commandType: decision.command.type,
          command: decision.command,
        });
        this.config.onDecision?.(decision, state);
        return decision;
      }
      // Команда не применилась: исключаем её и пробуем другой легальный ход.
      commands = commands.filter(
        command => command !== decision.command,
      );
    }
    return null;
  }

  /**
   * Headless-прогон до завершения партии, хода человека или исчерпания лимита.
   * Одинаковое окно ввода подряд означает, что команда не меняет состояние.
   */
  run(maxSteps = this.config.maxSteps ?? 5000): AgentRunResult {
    let steps = 0;
    let samePromptCount = 0;
    let lastPrompt = promptFor(useGameStore.getState());

    while (steps < maxSteps) {
      const state = useGameStore.getState();
      if (state.matchFinished) {
        return { steps, finished: true, reason: 'finished', lastPromptId: lastPrompt?.id ?? null };
      }
      const decision = this.step();
      if (!decision) {
        const prompt = promptFor(useGameStore.getState());
        if (!prompt) {
          return {
            steps,
            finished: useGameStore.getState().matchFinished,
            reason: useGameStore.getState().matchFinished ? 'finished' : 'no-prompt',
            lastPromptId: lastPrompt?.id ?? null,
          };
        }
        const controller = this.config.controllers[prompt.player];
        return {
          steps,
          finished: false,
          reason: controller.kind === 'human' ? 'human-turn' : 'stuck',
          lastPromptId: prompt.id,
        };
      }
      steps += 1;
      const nextPrompt = promptFor(useGameStore.getState());
      if (lastPrompt && nextPrompt && lastPrompt.id === nextPrompt.id) {
        samePromptCount += 1;
        if (samePromptCount >= 8) {
          return {
            steps,
            finished: false,
            reason: 'stuck',
            lastPromptId: nextPrompt.id,
          };
        }
      } else {
        samePromptCount = 0;
      }
      lastPrompt = nextPrompt;
    }
    return {
      steps,
      finished: useGameStore.getState().matchFinished,
      reason: 'max-steps',
      lastPromptId: lastPrompt?.id ?? null,
    };
  }

  /** Запуск с интервалом для режима наблюдателя. */
  start(): void {
    if (this.timer) return;
    const tick = () => {
      this.timer = null;
      const state = useGameStore.getState();
      if (state.matchFinished) {
        this.config.onStop?.();
        return;
      }
      const decision = this.step();
      if (!decision) {
        const prompt = promptFor(state);
        if (
          prompt &&
          this.config.controllers[prompt.player].kind === 'human'
        ) {
          // Ждём хода человека и продолжаем следить за партией.
          this.timer = setTimeout(
            tick,
            Math.max(100, this.config.intervalMs ?? 250),
          );
          return;
        }
        this.config.onStop?.();
        return;
      }
      this.timer = setTimeout(tick, Math.max(0, this.config.intervalMs ?? 250));
    };
    this.timer = setTimeout(tick, 0);
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  get running(): boolean {
    return this.timer !== null;
  }
}

const fallbackCommand = (prompt: AgentPrompt): AgentCommand | null => {
  switch (prompt.kind) {
    case 'startOfTurn':
    case 'drawGodCard':
    case 'initiativeAdvance':
      return { type: 'advancePhase' };
    case 'initiativeRoll':
      return { type: 'rollInitiative' };
    case 'endOfTurn':
      return { type: 'endTurn' };
    case 'step11':
      return { type: 'promptOption', optionId: 'finish' };
    case 'actionSelect':
    case 'movement':
      return { type: 'finishActivation' };
    case 'deployment': {
      const ids = prompt.payload?.pendingUnits;
      const unitId = Array.isArray(ids) && typeof ids[0] === 'string' ? ids[0] : null;
      return unitId ? { type: 'deployToReserve', unitId } : { type: 'finishDeployment' };
    }
    case 'selection':
    case 'abilityChoice':
    case 'officer':
    case 'mulLink':
    case 'whirlwindDomain':
    case 'potion':
    case 'faithAction':
    case 'sealFaith':
    case 'lifeConduit':
    case 'deathConduit':
    case 'foretell':
    case 'spoilage':
    case 'feast':
    case 'takeItem':
    case 'rampageCancel':
    case 'bellyEmptying':
    case 'surface':
    case 'deathSave':
    case 'godCard':
    case 'ethereal':
      return prompt.options[0]
        ? { type: 'promptOption', optionId: prompt.options[0].id }
        : null;
    default:
      return null;
  }
};
