import {
  attackForecastFor,
  godCardDomainCost,
  reactionChoicesFor,
  specialReactionKind,
  useGameStore,
  type GameState,
} from '../store/gameStore';
import type { ActionTile, DomainSlug, PlayerId } from '../types/game';
import type {
  AgentCommand,
  AgentDecision,
  AgentPrompt,
  ControllerConfig,
} from './types';
import { ambushReaction, chooseReaction } from './reactionChoice';
import { observationFor } from './observation';
import { promptFor } from './prompts';
import { applyAgentCommand, legalCommandsFor } from './legal';
import { createRandomPolicy, type AgentPolicy } from './policy/random';
import { createHeuristicPolicy } from './policy/heuristic';
import {
  recommendedConsumable,
  type ConsumableContext,
} from './equipment';
import { recommendedPhaseEquipment } from './phaseEquipment';
import { hasKeyword } from '../lib/abilities';
import { hexDistance } from '../lib/hex';
import { unitDistance } from '../lib/footprint';
import { foodBenefit, preserveHunger } from './skillUse';
import { conversionPriority, faithReserve, resourcePenalty } from './cardPlan';
import { supportCardValue, threatAt } from './tactics';
import type { AgentPriors } from '../lib/agentPriors';

/**
 * Карты, которые бот может разыграть на своём старте без отдельного окна.
 * Атакующие и реактивные карты сюда не входят: для них есть окна начала/
 * конца Активации, боя и ответа в стеке, где выбор делает защищающийся.
 */
const PROACTIVE_GOD_CARDS = new Set([
  'healing',
  'recovery',
  'wave_of_life',
  'growth_of_faith',
  'inspiration',
  'enchant_weapon',
  'accuracy',
  'acceleration',
  'foretell',
  'providence',
  'word_of_war',
  'feast_of_zurbags',
  'feast',
  'belly_emptying',
  'vargat_gift',
  'hungry_twin',
]);

const PROACTIVE_GOD_CARD_VALUE: Record<string, number> = {
  healing: 14,
  recovery: 16,
  wave_of_life: 15,
  growth_of_faith: 10,
  inspiration: 9,
  enchant_weapon: 8,
  accuracy: 8,
  acceleration: 7,
  foretell: 7,
  providence: 9,
  word_of_war: 8,
  feast_of_zurbags: 12,
  feast: 9,
  belly_emptying: 7,
  vargat_gift: 10,
  hungry_twin: 11,
};

export type AgentRunnerConfig = {
  /** Подмена политики для сравнения версий при одинаковом движке. */
  policies?: Partial<Record<PlayerId, AgentPolicy>>;
  controllers: Record<PlayerId, ControllerConfig>;
  /** Максимум шагов одного запуска; защита от бесконечного цикла. */
  maxSteps?: number;
  /** Задержка между решениями при запуске через start(). */
  intervalMs?: number;
  /** Разрешить автоматические Реакции защищающегося бота. */
  reactions?: boolean;
  /** Приоры из прошлых партий для эвристической политики. */
  priors?: AgentPriors;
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
  private readonly reactionHandled = new Set<string>();
  private readonly consumableHandled = new Set<string>();
  /**
   * Окна начала/конца Активации и боя, в которых бот уже сыграл карту.
   * После разрешения карты окно ещё живо — вторую карту в нём не играем.
   */
  private readonly cancelledResponses = new WeakMap<GameState['godStack'][number], Set<string>>();
  private readonly godWindowHandled = new Set<string>();
  /** Моменты хода, в которых бот уже использовал свою Карту Бога. */
  private readonly proactiveGodHandled = new Set<string>();
  /** Действия, которые движок отверг в текущей Активации (нет целей/места). */
  private readonly blockedActions = new Set<string>();
  private blockedActivationKey: string | null = null;
  /** Фазовое снаряжение, уже использованное в этом Ходу. */
  private readonly phaseEquipmentHandled = new Set<string>();

  constructor(config: AgentRunnerConfig) {
    this.config = config;
    const policyFor = (player: PlayerId): AgentPolicy => {
      const controller = config.controllers[player];
      if (controller.kind !== 'bot') {
        return () => null;
      }
      if (config.policies?.[player]) return config.policies[player];
      return controller.difficulty === 'easy'
        ? createRandomPolicy(controller.seed)
        : createHeuristicPolicy(
            controller.seed,
            config.priors,
            controller.difficulty,
            controller.profile,
          );
    };
    this.policies = {
      player1: policyFor('player1'),
      player2: policyFor('player2'),
    };
  }

  /**
   * Базовое использование зелий: лечебное зелье при ранении, противоядие
   * при Отравлении, «Зелье Чистоты» при Маркерах Состояния.
   */
  private evaluateConsumable(): AgentDecision | null {
    const state = useGameStore.getState();
    const activation = state.activation;
    if (!activation || state.pendingPotion) return null;
    if (
      state.pendingAttackStage ||
      state.pendingStep11 ||
      state.pendingActionRoll ||
      state.pendingAbilityChoice
    ) {
      return null;
    }
    const unit = state.units.find(item => item.id === activation.unitId);
    if (!unit || unit.dead || unit.hp <= 0) return null;
    if (this.config.controllers[unit.player].kind !== 'bot') return null;

    const enemies = state.units.filter(
      item =>
        item.player !== unit.player &&
        item.deployed &&
        !item.reserve &&
        !item.dead &&
        item.hp > 0 &&
        !item.isItem,
    );
    const nearestEnemy = enemies.length
      ? Math.min(
          ...enemies.map(enemy =>
            unitDistance(unit, enemy, state.hexsonCenters),
          ),
        )
      : Number.POSITIVE_INFINITY;
    const canMove = unit.canStep !== false && (unit.movement > 0 || (unit.attackTiles ?? []).some(
      tile => tile.kind === 'step' || tile.kind === 'run' || tile.kind === 'rush',
    ));
    const nearestObjective = state.scenarioMarkers.length
      ? Math.min(
          ...state.scenarioMarkers.map(marker =>
            hexDistance(unit.position, marker.position),
          ),
        )
      : Number.POSITIVE_INFINITY;
    const context: ConsumableContext = {
      preserveHunger: unit.equipment?.some(e => e.slug === 'food_supplies' && !e.discarded) && preserveHunger(state, unit),
      wantsRun:
        canMove && !unit.statuses.includes('rampage') &&
        Math.min(nearestEnemy, nearestObjective) > unit.movement &&
        Number.isFinite(Math.min(nearestEnemy, nearestObjective)),
      needsMovement:
        canMove &&
        Number.isFinite(Math.min(nearestEnemy, nearestObjective)) &&
        Math.min(nearestEnemy, nearestObjective) > (unit.movement ?? 3),
      threatened: threatAt(state, unit.player, unit, unit.position) > 0,
      meleeFocused:
        (unit.attackTiles ?? []).some(tile => tile.kind === 'meleeAttack') &&
        !(unit.attackTiles ?? []).some(tile => tile.kind === 'rangedAttack'),
      armorPiercingIncoming: enemies.some(enemy =>
        (enemy.attackTiles ?? []).some(
          tile => Boolean(tile.armorPiercing) || Boolean(tile.breaching),
        ),
      ),
      allyWithin1: state.units.some(
        ally =>
          ally.player === unit.player &&
          ally.id !== unit.id &&
          ally.deployed &&
          !ally.reserve &&
          !ally.dead &&
          ally.hp > 0 &&
          unitDistance(unit, ally, state.hexsonCenters) <= 1,
      ),
      wantsFaith: (state.godHand[unit.player] ?? []).some(card => {
        const cost = godCardDomainCost(card);
        return Object.entries(cost).some(
          ([domain, amount]) =>
            (state.faithByDomain[unit.player][domain as DomainSlug] ?? 0) <
            amount,
        );
      }),
    };
    const slug = recommendedConsumable(unit, context);
    if (!slug) return null;
    const potion = (unit.equipment ?? []).find(item => item.slug === slug);
    if (!potion) return null;
    const key = `${state.turn}:${state.phase}:${unit.id}:${potion.slug}`;
    if (this.consumableHandled.has(key)) return null;
    this.consumableHandled.add(key);

    const command: AgentCommand = {
      type: 'discardEquipment',
      unitId: unit.id,
      slug: potion.slug,
    };
    if (!applyAgentCommand(command)) return null;
    const decision: AgentDecision = {
      promptId: `consumable:${key}`,
      command,
      rationale: `Зелье «${potion.name}»: базовое использование по состоянию.`,
      score: 1,
    };
    state.logAgentDecision(decision.rationale, {
      promptId: decision.promptId,
      promptKind: 'consumable',
      player: unit.player,
      commandType: command.type,
      command,
    });
    this.config.onDecision?.(decision, state);
    return decision;
  }

  /**
   * Фазовое снаряжение: портальный камень и кулон дикой силы в Активации,
   * засада в Фазе III, слияние в начале третьего Хода, стасис перед Фазой V.
   * Такие предметы не входят в список обычных Действий, поэтому раннер
   * сбрасывает их сам, а выбор цели затем оценивает эвристика.
   */
  private evaluatePhaseEquipment(prompt: AgentPrompt): AgentDecision | null {
    const state = useGameStore.getState();
    if (state.matchFinished) return null;
    const recommendation = recommendedPhaseEquipment(
      state,
      prompt,
      player => this.config.controllers[player].kind === 'bot',
    );
    if (!recommendation) return null;
    const key = [
      state.turn,
      state.phase,
      recommendation.unit.id,
      recommendation.slug,
    ].join(':');
    if (this.phaseEquipmentHandled.has(key)) return null;
    this.phaseEquipmentHandled.add(key);

    const command: AgentCommand = {
      type: 'discardEquipment',
      unitId: recommendation.unit.id,
      slug: recommendation.slug,
    };
    if (!applyAgentCommand(command)) return null;
    const decision: AgentDecision = {
      promptId: `phaseEquipment:${key}`,
      command,
      rationale: recommendation.rationale,
      score: recommendation.score,
    };
    state.logAgentDecision(decision.rationale, {
      promptId: decision.promptId,
      promptKind: 'phaseEquipment',
      player: recommendation.unit.player,
      commandType: command.type,
      command,
    });
    this.config.onDecision?.(decision, state);
    return decision;
  }

  /**
   * Реакция защищающегося бота до подтверждения атаки. Если реакции нет,
   * шаг просто помечается обработанным, и раннер переходит к обычному окну.
   */
  /**
   * Способ Защиты — выбор защищающегося, а не атакующего. Бот выбирает
   * его сам по прогнозу атаки, чтобы игрок не мог подменить решение.
   */
  private evaluateDefenseChoice(): AgentDecision | null {
    const state = useGameStore.getState();
    const activation = state.activation;
    const target = state.units.find(
      unit => unit.id === activation?.selectedTargetId,
    );
    if (!target || target.dead || target.hp <= 0) return null;
    if (this.config.controllers[target.player].kind !== 'bot') return null;
    const forecast = attackForecastFor(state);
    if (!forecast) return null;

    const agility = target.defensePool?.agility ?? 0;
    const choice: 'defend' | 'evasion' = forecast.mustEvade
      ? 'evasion'
      : target.hp <= 3 && agility > 0
        ? 'evasion'
        : forecast.evasionAgility >
            forecast.defense + forecast.agility
          ? 'evasion'
          : 'defend';
    if (state.defenseChoice === choice) return null;

    const command: AgentCommand = { type: 'setDefenseChoice', choice };
    if (!applyAgentCommand(command)) return null;
    const decision: AgentDecision = {
      promptId: `defense:${state.turn}:${activation?.unitId}:${target.id}`,
      command,
      rationale:
        choice === 'evasion'
          ? `«${target.name}» выбирает Уклонение (${forecast.evasionAgility} куб.).`
          : `«${target.name}» выбирает Защиту (${forecast.defense + forecast.agility} куб.).`,
      score: 1,
    };
    state.logAgentDecision(decision.rationale, {
      promptId: decision.promptId,
      promptKind: 'defenseChoice',
      player: target.player,
      commandType: command.type,
      command,
    });
    this.config.onDecision?.(decision, state);
    return decision;
  }

  /**
   * Как атакующий отвечает на Встречные Атаки: при угрозе и запасе
   * Ловкости бот уходит в Уклонение, иначе держит Защиту.
   */
  private evaluateCounterDefenseChoice(): AgentDecision | null {
    const state = useGameStore.getState();
    const activation = state.activation;
    if (!activation || activation.pendingCounters.length === 0) return null;
    if (activation.counterDefenseChoice !== undefined) return null;
    const active = state.units.find(unit => unit.id === activation.unitId);
    if (!active || active.dead || active.hp <= 0) return null;
    if (this.config.controllers[active.player].kind !== 'bot') return null;
    const agility = active.defensePool?.agility ?? 0;
    const choice: 'defend' | 'evasion' =
      active.hp <= 4 && agility > 0 ? 'evasion' : 'defend';
    const command: AgentCommand = {
      type: 'setCounterDefenseChoice',
      choice,
    };
    if (!applyAgentCommand(command)) return null;
    const decision: AgentDecision = {
      promptId: `counterDefense:${state.turn}:${activation.unitId}`,
      command,
      rationale:
        choice === 'evasion'
          ? `«${active.name}» отвечает на Встречную Атаку Уклонением.`
          : `«${active.name}» отвечает на Встречную Атаку Защитой.`,
      score: 1,
    };
    state.logAgentDecision(decision.rationale, {
      promptId: decision.promptId,
      promptKind: 'counterDefenseChoice',
      player: active.player,
      commandType: command.type,
      command,
    });
    this.config.onDecision?.(decision, state);
    return decision;
  }

  private evaluateReaction(): AgentDecision | null {
    const state = useGameStore.getState();
    const activation = state.activation;
    if (!activation?.selectedTargetId || activation.targetConfirmed) {
      return null;
    }
    if (state.pendingAttackStage || state.pendingStep11 || state.pendingAbilityChoice) return null;
    const target = state.units.find(
      unit => unit.id === activation.selectedTargetId,
    );
    if (!target || target.dead || target.hp <= 0) return null;
    if (this.config.controllers[target.player].kind !== 'bot') return null;

    const key = [
      state.turn,
      state.phase,
      activation.unitId,
      target.id,
    ].join(':');
    if (this.reactionHandled.has(key)) return null;
    this.reactionHandled.add(key);

    const choices = reactionChoicesFor(state).filter(
      item => item.player === target.player,
    );
    // Реагировать может только выбранная цель; остальные — когда сами
    // станут целью атаки.
    const choice = choices.find(item => item.unitId === target.id);
    if (!choice) {
      if (
        target.hp <= 3 &&
        (target.defensePool?.agility ?? 0) > 0
      ) {
        const command: AgentCommand = {
          type: 'setDefenseChoice',
          choice: 'evasion',
        };
        if (!applyAgentCommand(command)) return null;
        const decision: AgentDecision = {
          promptId: `defense:${key}`,
          command,
          rationale: `«${target.name}» выбирает Уклонение при малом запасе Жизней.`,
          score: 1,
        };
        state.logAgentDecision(decision.rationale, {
          promptId: decision.promptId,
          promptKind: 'defenseChoice',
          player: target.player,
          commandType: command.type,
          command,
        });
        this.config.onDecision?.(decision, state);
        return decision;
      }
      return null;
    }
    const reactor =
      state.units.find(item => item.id === choice.unitId) ?? target;
    const reactionTileScore = (candidate: ActionTile): number => {
      const damage = candidate.damage ?? 1;
      const pool =
        (candidate.pool?.attack ?? 0) +
        (candidate.pool?.mastery ?? 0);
      let score = damage * (1 + pool * 0.15);
      if (candidate.firstStrike) score += 0.6;
      if (candidate.parry) score += 0.3;
      if (candidate.fastAttack) score += 0.2;
      if (candidate.armorPiercing) score += 0.2;
      return score;
    };
    const counter = choice.tiles
      .filter(
        candidate =>
          candidate.kind === 'meleeAttack' ||
          candidate.kind === 'rangedAttack',
      )
      .sort(
        (a, b) => reactionTileScore(b) - reactionTileScore(a),
      )[0];
    const defend = choice.tiles.find(tile => tile.kind === 'defend');
    const tile = chooseReaction(state, reactor, choice.tiles,
      reactor.hp <= 3 && defend ? defend : (counter ?? defend));
    if (!tile) return null;

    const command: AgentCommand | null =
      tile.kind === 'defend'
        ? {
            type: 'declareReaction',
            unitId: choice.unitId,
            reaction: 'defend',
          }
        : tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack'
          ? {
              type: 'declareReaction',
              unitId: choice.unitId,
              reaction: 'counterAttack',
              tileId: tile.id,
            }
          : {
              type: 'declareReaction',
              unitId: choice.unitId,
              reaction: 'action',
              tileId: tile.id,
              ...(specialReactionKind(tile) === 'ambush'
                ? { reactionTargetId: ambushReaction(state, reactor)?.id } : {}),
            };
    if (!command || !applyAgentCommand(command)) return null;
    const decision: AgentDecision = {
      promptId: `reaction:${key}`,
      command,
      rationale:
        tile.kind === 'defend'
          ? `Реакция «${reactor.name}»: Защита перед атакой.`
          : tile.kind === 'reaction'
            ? `Реакция «${reactor.name}»: ${tile.name}.`
            : `Реакция «${reactor.name}»: ${tile.name} по атакующему.`,
      score: 1,
    };
    state.logAgentDecision(decision.rationale, {
      promptId: decision.promptId,
      promptKind: 'reaction',
      player: target.player,
      commandType: command.type,
      command,
    });
    this.config.onDecision?.(decision, state);
    return decision;
  }

  /**
   * Свои Карты Богов («В начале Активации Союзной Миниатюры», «В начале
   * Хода» и т.п.) не открывают окно реакции — бот должен уметь разыграть
   * их сам, как это делает человек из панели руки.
   */
  private evaluateProactiveGodCard(prompt: AgentPrompt): AgentDecision | null {
    const state = useGameStore.getState();
    if (state.matchFinished) return null;
    if (this.config.controllers[prompt.player].kind !== 'bot') return null;
    if (
      prompt.kind !== 'actionSelect' &&
      prompt.kind !== 'startOfTurn' &&
      prompt.kind !== 'drawGodCard' &&
      prompt.kind !== 'endOfTurn'
    ) {
      return null;
    }
    if (state.godReactionWindow || state.godStack.length > 0) return null;
    if (state.pendingGodCard) return null;
    const activation = state.activation;
    const atActivationStart =
      prompt.kind === 'actionSelect' &&
      activation?.owner === prompt.player &&
      (activation.usage.actionIds.length ?? 0) === 0;
    if (prompt.kind === 'actionSelect' && !atActivationStart) return null;

    const momentKey = `${state.turn}:${prompt.kind}:${activation?.unitId ?? 'none'}`;
    if (this.proactiveGodHandled.has(momentKey)) return null;

    const allies = state.units.filter(
      unit =>
        unit.player === prompt.player &&
        unit.deployed &&
        !unit.dead &&
        unit.hp > 0 &&
        !unit.isItem,
    );
    if (allies.length === 0) return null;
    const hasWoundedAlly = allies.some(unit => unit.hp < unit.maxHp);
    const brugmars = allies.filter(unit => hasKeyword(unit, 'БРУМГАР'));
    const zurbags = allies.filter(unit => hasKeyword(unit, 'ЗУРБАГ'));
    const usefulZurbags = zurbags.filter(
      unit => !unit.statuses.includes('rampage') && !preserveHunger(state, unit),
    );
    const hungryBrugmars = brugmars.filter(unit =>
      unit.statuses.includes('hunger'),
    );
    const enemies = state.units.filter(
      unit =>
        unit.player !== prompt.player &&
        unit.deployed &&
        !unit.reserve &&
        !unit.dead &&
        unit.hp > 0 &&
        !unit.isItem,
    );
    const candidates = state.godHand[prompt.player]
      .filter(card => {
        if (!PROACTIVE_GOD_CARDS.has(card.slug)) return false;
        if (!state.godCardStatus(card.slug).allowed) return false;
        const condition = (card.conditionText ?? '').toLowerCase();
        if (
          /после заявления|после броска|перед совершением|перед получением|момент смерти|конце шага 11/.test(
            condition,
          )
        ) {
          return false;
        }
        if (prompt.kind === 'actionSelect') {
          return (
            /в начале активации/.test(condition) &&
            !/вражеской/.test(condition)
          );
        }
        if (prompt.kind === 'startOfTurn' || prompt.kind === 'drawGodCard') {
          return /в начале (или в конце )?хода/.test(condition);
        }
        return /в конце (хода|активации)/.test(condition);
      })
      .filter(card => {
        if (['healing', 'recovery', 'wave_of_life'].includes(card.slug)) {
          return hasWoundedAlly;
        }
        if (card.slug === 'feast_of_zurbags') {
          return usefulZurbags.length >= 2 && foodBenefit(state, zurbags) > 0;
        }
        if (card.slug === 'feast') {
          return brugmars.some(
            unit =>
              !unit.statuses.includes('rampage') &&
              (unit.hp < unit.maxHp || unit.stateMarkers.length > 0) &&
              (!preserveHunger(state, unit) || unit.stateMarkers.includes('stunned')),
          );
        }
        if (card.slug === 'belly_emptying') {
          return (
            brugmars.length >= 2 &&
            brugmars.some(unit => !unit.statuses.includes('hunger'))
          );
        }
        if (card.slug === 'vargat_gift') {
          return hungryBrugmars.some(unit =>
            enemies.some(
              enemy =>
                unitDistance(unit, enemy, state.hexsonCenters) <=
                Math.max(2, (unit.runMovement ?? unit.movement ?? 0) + 1),
            ),
          );
        }
        if (card.slug === 'hungry_twin') {
          return hungryBrugmars.some(unit =>
            enemies.some(
              enemy => unitDistance(unit, enemy, state.hexsonCenters) <= 3,
            ),
          );
        }
        return true;
      })
      .map(card => ({ card, score: supportCardValue(state, prompt.player, card) ??
        PROACTIVE_GOD_CARD_VALUE[card.slug] ?? 1 }))
      .map(entry => ({ ...entry, score: entry.score -
        (entry.card.slug === 'healing' && allies.some(u => u.isLeader && u.hp <= 2) ? 0 :
          2 * faithReserve(state, prompt.player, entry.card) + resourcePenalty(state, prompt.player, entry.card, entry.score)) }))
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    for (const { card, score } of candidates) {
      const command: AgentCommand = {
        type: 'prepareGodCard',
        slug: card.slug,
      };
      if (!applyAgentCommand(command)) continue;
      this.proactiveGodHandled.add(momentKey);
      const decision: AgentDecision = {
        promptId: `proactiveGodCard:${momentKey}:${card.slug}`,
        command,
        rationale: `Бот сам разыгрывает Карту Бога «${card.name}».`,
        score,
      };
      state.logAgentDecision(decision.rationale, {
        promptId: decision.promptId,
        promptKind: 'proactiveGodCard',
        player: prompt.player,
        commandType: command.type,
        command,
      });
      this.config.onDecision?.(decision, state);
      return decision;
    }
    return null;
  }

  /**
   * Бот обменивает Эфир на Веру только под конкретную Карту Бога, которая
   * уже подходит по моменту розыгрыша и приоритетна по эффекту. Обычный
   * запас Эфира не тратится: он также даёт ПО и нужен на перебросы.
   */
  private evaluateEtherConversion(prompt: AgentPrompt): AgentDecision | null {
    const state = useGameStore.getState();
    if (state.matchFinished) return null;
    const player = prompt.player;
    if (this.config.controllers[player].kind !== 'bot') return null;
    if (
      prompt.kind !== 'godCard' &&
      prompt.kind !== 'actionSelect' &&
      prompt.kind !== 'startOfTurn' &&
      prompt.kind !== 'drawGodCard' &&
      prompt.kind !== 'endOfTurn'
    ) {
      return null;
    }
    if (state.pendingGodCard || (prompt.kind !== 'godCard' &&
        this.proactiveGodHandled.has(`${state.turn}:${prompt.kind}:${state.activation?.unitId ?? 'none'}`))) return null;
    const ether = state.crystals[player] ?? 0;
    if (ether <= 0) return null;

    const allies = state.units.filter(
      unit =>
        unit.player === player &&
        unit.deployed &&
        !unit.dead &&
        unit.hp > 0 &&
        !unit.isItem,
    );
    const hasWoundedAlly = allies.some(unit => unit.hp < unit.maxHp);
    const hasEnemies = state.units.some(
      unit =>
        unit.player !== player &&
        unit.deployed &&
        !unit.dead &&
        unit.hp > 0 &&
        !unit.isItem,
    );
    const candidates: Array<{
      card: (typeof state.godHand)[PlayerId][number];
      shortfalls: Array<[DomainSlug, number]>;
      total: number;
      priority: number;
    }> = [];

    for (const card of state.godHand[player] ?? []) {
      if (
        prompt.kind !== 'godCard' &&
        !PROACTIVE_GOD_CARDS.has(card.slug)
      ) {
        continue;
      }
      if (card.slug === 'feast_of_zurbags' &&
          foodBenefit(state, allies.filter(u => hasKeyword(u, 'ЗУРБАГ'))) <= 0) continue;
      if (card.slug === 'feast' && !allies.some(u => hasKeyword(u, 'БРУМГАР') &&
          !u.statuses.includes('rampage') && !preserveHunger(state, u))) continue;
      const status = state.godCardStatus(card.slug);
      if (
        status.allowed ||
        !status.reason?.startsWith('Не хватает цветных Маркеров Веры')
      ) {
        continue;
      }
      const condition = (card.conditionText ?? '').toLowerCase();
      if (prompt.kind === 'actionSelect') {
        if (
          !state.activation ||
          !/в начале активации/.test(condition) ||
          /вражеской/.test(condition)
        ) {
          continue;
        }
      } else if (
        prompt.kind === 'startOfTurn' ||
        prompt.kind === 'drawGodCard'
      ) {
        if (!/в начале (или в конце )?хода/.test(condition)) continue;
      } else if (prompt.kind === 'endOfTurn') {
        if (!/в конце (хода|активации)/.test(condition)) continue;
      }
      const shortfalls = (
        Object.entries(godCardDomainCost(card)) as Array<[DomainSlug, number]>
      )
        .map(
          ([domain, amount]) =>
            [
              domain,
              Math.max(
                0,
                amount - (state.faithByDomain[player][domain] ?? 0),
              ),
            ] as [DomainSlug, number],
        )
        .filter(([, amount]) => amount > 0);
      const total = shortfalls.reduce((sum, [, amount]) => sum + amount, 0);
      if (total <= 0) continue;

      const text = `${card.name} ${card.effectText ?? ''}`;
      const healing =
        ['healing', 'recovery', 'wave_of_life'].includes(card.slug) ||
        /исцел|восстанов|лечен/i.test(text);
      if (healing && !hasWoundedAlly) continue;
      const damaging =
        /провести атаку|нанести .*урон|урон/i.test(text) ||
        [
          'lightning',
          'thorn',
          'despair',
          'hellfire',
          'sphere_of_fire',
          'chain_lightning',
          'fire_rain',
          'blackthorn_embrace',
          'blades_of_flame',
          'searing_beam',
          'roasting_ritual',
          'ray_of_chaos',
          'dust_fist',
        ].includes(card.slug);
      if (damaging && !hasEnemies) continue;
      const benefit = supportCardValue(state, player, card);
      if (benefit === 0) continue;
      const priority = benefit !== undefined ? benefit - total * 1.5 :
        card.slug === 'denial' && state.godStack.length > 0
          ? 10
          : healing
            ? 9
            : damaging
              ? 8
              : card.slug === 'growth_of_faith'
                ? 8
                : 5;
      if (priority <= 0) continue;
      const value = conversionPriority(state, player, card, total, priority);
      if (value > 0) candidates.push({ card, shortfalls, total, priority: value });
    }

    candidates.sort(
      (a, b) => b.priority - a.priority || a.total - b.total,
    );
    const best = candidates[0];
    if (!best) return null;
    best.shortfalls.sort((a, b) => b[1] - a[1]);
    const [domain, amount] = best.shortfalls[0]!;
    const command: AgentCommand = {
      type: 'convertEtherToFaith',
      player,
      domain,
      amount,
    };
    if (!applyAgentCommand(command)) return null;
    const decision: AgentDecision = {
      promptId: `etherConversion:${state.turn}:${state.phase}:${player}:${best.card.slug}`,
      command,
      rationale: `Бот обменивает ${amount} Эфира на Веру «${domain}» для карты «${best.card.name}».`,
      score: best.priority,
    };
    state.logAgentDecision(decision.rationale, {
      promptId: decision.promptId,
      promptKind: 'etherConversion',
      player,
      commandType: command.type,
      command,
    });
    this.config.onDecision?.(decision, state);
    return decision;
  }

  /** Один шаг: выбрать команду и применить её. */
  step(): AgentDecision | null {
    const state = useGameStore.getState();
    if (state.matchFinished) return null;
    // Окно Свободных Атак блокирует остальные решения. Бот-владелец сразу
    // объявляет все атаки; человеку окно оставляем.
    if (state.pendingFreeAttackPlan) {
      const plan = state.pendingFreeAttackPlan;
      if (this.config.controllers[plan.player].kind !== 'bot') return null;
      useGameStore.getState().resolveFreeAttackPlan('all');
      const decision: AgentDecision = {
        promptId: `freeAttackPlan:${state.turn}:${state.phase}:${plan.player}`,
        command: { type: 'promptOption', optionId: 'all' },
        rationale: 'Свободные Атаки: объявляем все случаи.',
        score: 0,
      };
      useGameStore.getState().logAgentDecision(decision.rationale, {
        promptId: decision.promptId,
        promptKind: 'freeAttackPlan',
        player: plan.player,
        commandType: 'promptOption',
        command: decision.command,
      });
      this.config.onDecision?.(decision, state);
      return decision;
    }
    // Свободных Атак нет: обычные окна Реакций/Защиты/расходников.
    {
      const counterDefense = this.evaluateCounterDefenseChoice();
      if (counterDefense) return counterDefense;
      const defense = this.evaluateDefenseChoice();
      if (defense) return defense;
      const consumable = this.evaluateConsumable();
      if (consumable) return consumable;
      if (this.config.reactions !== false) {
        const reaction = this.evaluateReaction();
        if (reaction) return reaction;
      }
    }
    const prompt = promptFor(state);
    if (!prompt) return null;
    // Фазовые предметы может применять и не текущий игрок: проигравший
    // инициативу использует засаду, а владелец стасиса — перед Фазой V.
    const phaseEquipment = this.evaluatePhaseEquipment(prompt);
    if (phaseEquipment) return phaseEquipment;
    const controller = this.config.controllers[prompt.player];
    if (controller.kind !== 'bot') return null;
    const proactiveGodCard = this.evaluateProactiveGodCard(prompt);
    if (proactiveGodCard) return proactiveGodCard;
    const etherConversion = this.evaluateEtherConversion(prompt);
    if (etherConversion) return etherConversion;

    let commands = legalCommandsFor(state, prompt.player);
    // Блокировка «действие не дало целей» живёт только до следующего
    // успешного действия: после Концентрации, Шага или иного изменения
    // состояния цели могли появиться, и Атаку нужно попробовать снова.
    const activeForKey = state.activation
      ? state.units.find(unit => unit.id === state.activation?.unitId)
      : undefined;
    const activationKey = state.activation
      ? [
          state.activation.unitId,
          state.activation.usage.actionIds.join(','),
          state.activation.usage.attackUsed ? '1' : '0',
          state.activation.usage.timeSpent,
          activeForKey?.position.q ?? '',
          activeForKey?.position.r ?? '',
          activeForKey?.orientation ?? '',
        ].join(':')
      : null;
    const godWindowKey =
      prompt.kind === 'godCard' &&
      prompt.payload?.stage === 'reactionWindow'
        ? useGameStore.getState().godReactionWindow?.key ?? null
        : null;
    if (this.blockedActivationKey !== activationKey) {
      this.blockedActions.clear();
      this.blockedActivationKey = activationKey;
    }
    commands = commands.filter(
      command =>
        !(
          command.type === 'selectAction' &&
          this.blockedActions.has(command.actionId)
        ),
    );
    // Отказ от невыгодной цели не должен приводить к повторному выбору
    // той же карты при неизменной вершине стека.
    const top = state.godStack.at(-1);
    if (top && prompt.kind === 'godCard' && !state.pendingGodCard) {
      const skipped = this.cancelledResponses.get(top);
      if (skipped) commands = commands.filter(c =>
        c.type !== 'promptOption' || !skipped.has(prompt.player + ':' + c.optionId));
    }
    if (godWindowKey && this.godWindowHandled.has(godWindowKey)) {
      commands = commands.filter(
        command =>
          command.type === 'promptOption' && command.optionId === 'pass',
      );
    }
    if (prompt.kind === 'actionSelect' && commands.length === 0) {
      commands = [{ type: 'finishActivation' }];
    }
    if (commands.length === 0) {
      const fallback = fallbackCommand(prompt);
      if (!fallback) {
        return null;
      }
      commands = [fallback];
    }

    const observation = observationFor(state, prompt.player);
    const beforeActivation = state.activation;
    // Не ограничиваем число попыток текущей длиной списка: после отказа
    // «Завершить Активацию» список пересобирается и может вырасти.
    for (let attempt = 0; attempt < 8 && commands.length > 0; attempt += 1) {
      const decision = this.policies[prompt.player]({
        state,
        observation,
        prompt,
        commands,
      });
      if (!decision) return null;
      if (applyAgentCommand(decision.command)) {
        if (top && state.pendingGodCard && decision.command.type === 'promptOption' &&
            decision.command.optionId === 'cancelGodCard') {
          const skipped = this.cancelledResponses.get(top) ?? new Set<string>();
          skipped.add(prompt.player + ':card:' + state.pendingGodCard.slug);
          this.cancelledResponses.set(top, skipped);
        }
        if (decision.command.type === 'finishActivation') {
          const afterFinish = useGameStore.getState();
          const afterPrompt = promptFor(afterFinish);
          if (
            afterFinish.activation === beforeActivation &&
            afterFinish.activation &&
            afterPrompt?.kind === 'actionSelect' &&
            afterPrompt.id === prompt.id
          ) {
            // Движок отказался завершить Активацию (например, «Боевое
            // Безумие» требует Атаку Ближнего Боя): состояние не изменилось.
            // Снимаем блокировки и пробуем оставшиеся действия — среди них
            // может быть обязательная Атака, которую бот отклонил раньше.
            this.blockedActions.clear();
            commands = legalCommandsFor(
              useGameStore.getState(),
              prompt.player,
            ).filter(
              command =>
                command.type !== 'finishActivation' &&
                !(
                  command.type === 'selectAction' &&
                  this.blockedActions.has(command.actionId)
                ),
            );
            if (commands.length === 0) return null;
            continue;
          }
        }
        if (
          godWindowKey &&
          decision.command.type === 'promptOption' &&
          decision.command.optionId.startsWith('card:')
        ) {
          this.godWindowHandled.add(godWindowKey);
        }
        if (decision.command.type === 'selectAction') {
          const nextState = useGameStore.getState();
          const nextPrompt = promptFor(nextState);
          if (
            nextPrompt?.kind === 'actionSelect' &&
            nextPrompt.id === prompt.id
          ) {
            // Действие разрешилось, но снова вернуло тот же выбор без
            // прогресса окна (например, «Концентрация»). Не повторяем его
            // бесконечно — следующим шагом бот завершит Активацию.
            this.blockedActions.add(decision.command.actionId);
          } else if (
            nextPrompt?.kind === 'actionSelect' &&
            nextState.activation?.selectedActionId ===
              decision.command.actionId &&
            (nextState.activation.targetIds?.length ?? 0) === 0
          ) {
            // Действие не открыло ни одной цели/выбора: больше не пробуем.
            this.blockedActions.add(decision.command.actionId);
          }
        }
        useGameStore.getState().logAgentDecision(decision.rationale, {
          promptId: prompt.id,
          promptKind: prompt.kind,
          player: prompt.player,
          commandType: decision.command.type,
          command: decision.command,
          score: decision.score,
          alternatives: decision.alternatives,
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
      // Бот-владелец Свободных Атак не должен застревать в окне выбора:
      // для него автоматически объявляем все атаки. Людям окно оставляем.
      if (
        state.pendingFreeAttackPlan &&
        this.config.controllers[state.pendingFreeAttackPlan.player].kind === 'bot'
      ) {
        const plan = state.pendingFreeAttackPlan;
        useGameStore.getState().resolveFreeAttackPlan('all');
        useGameStore.getState().logAgentDecision(
          `Свободные Атаки: «${plan.player === 'player1' ? 'Игрок 1' : 'Игрок 2'}» объявляет все случаи.`,
          {
            promptId: `freeAttackPlan:${state.turn}:${state.phase}:${plan.player}`,
            promptKind: 'freeAttackPlan',
            player: plan.player,
            commandType: 'resolveFreeAttackPlan',
            command: { mode: 'all' },
          },
        );
        steps += 1;
        continue;
      }
      const decision = this.step();
      if (!decision) {
        const pendingPlan = useGameStore.getState().pendingFreeAttackPlan;
        if (
          pendingPlan &&
          this.config.controllers[pendingPlan.player].kind === 'bot'
        ) {
          useGameStore.getState().resolveFreeAttackPlan('all');
          samePromptCount = 0;
          lastPrompt = null;
          continue;
        }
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
      const afterDecision = useGameStore.getState();
      if (
        afterDecision.pendingFreeAttackPlan &&
        this.config.controllers[afterDecision.pendingFreeAttackPlan.player]
          .kind === 'bot'
      ) {
        useGameStore.getState().resolveFreeAttackPlan('all');
        samePromptCount = 0;
        lastPrompt = null;
        continue;
      }
      const nextPrompt = promptFor(useGameStore.getState());
      // У нескольких целей одной стороны одинаковый id окна. Уменьшение
      // очереди подтверждает прогресс даже при длинной атаке по площади.
      const areaProgress = lastPrompt?.kind === 'areaTarget' &&
        afterDecision.pendingAreaTargets.length < state.pendingAreaTargets.length;
      if (lastPrompt && nextPrompt && lastPrompt.id === nextPrompt.id && !areaProgress) {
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
    case 'activationSelect': {
      const ids = prompt.payload?.availableUnitIds;
      const unitId =
        Array.isArray(ids) && typeof ids[0] === 'string' ? ids[0] : null;
      return unitId
        ? { type: 'beginActivation', unitId }
        : { type: 'advancePhase' };
    }
    case 'deployment': {
      const ids = prompt.payload?.pendingUnits;
      const unitId = Array.isArray(ids) && typeof ids[0] === 'string' ? ids[0] : null;
      return unitId ? { type: 'deployToReserve', unitId } : { type: 'finishDeployment' };
    }
    case 'attackTarget':
    case 'attackConfirm':
      return null;
    case 'regionAttack':
      return { type: 'confirmRegionAttack' };
    case 'freeAttackPlan':
    case 'selection':
    case 'abilityChoice':
    case 'officer':
    case 'scenarioRole':
    case 'hunterMark':
    case 'mulLink':
    case 'whirlwindDomain':
    case 'potion':
    case 'faithAction':
    case 'sealFaith':
    case 'lifeConduit':
    case 'deathConduit':
    case 'smokeCharge':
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
    case 'etherealCopyAttack':
    case 'externalDamage':
    case 'areaTarget':
      return prompt.options[0]
        ? { type: 'promptOption', optionId: prompt.options[0].id }
        : null;
    default:
      return null;
  }
};
