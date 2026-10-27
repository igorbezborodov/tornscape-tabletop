import type { PlayerId } from '../types/game';
import type { GameEvent, GameEventType } from './eventBus';

/** Триггеры Карт Богов используют общий контракт игровых событий. */
export type CardEffectTrigger = GameEventType;

/** Сколько живёт зарегистрированный эффект. */
export type CardEffectDuration =
  | 'instant'
  | 'activation'
  | 'turn'
  | 'permanent';

export type CardEffectEvent = GameEvent;

export type RegisteredCardEffect = {
  id: string;
  cardSlug: string;
  cardName: string;
  player: PlayerId;
  trigger: CardEffectTrigger;
  duration: CardEffectDuration;
  /** Миниатюра-источник, если эффект к ней привязан. */
  sourceUnitId?: string;
  /** Миниатюра-цель, если эффект к ней привязан. */
  targetUnitId?: string;
  /** Небольшие данные конкретного эффекта (числа, идентификаторы). */
  data?: Record<string, string | number | boolean>;
};

export const cardEffectMatches = (
  effect: RegisteredCardEffect,
  event: CardEffectEvent,
): boolean =>
  effect.trigger === event.type &&
  (!effect.targetUnitId || effect.targetUnitId === event.unitId) &&
  (!event.player || effect.player === event.player);

export const expireCardEffects = (
  effects: RegisteredCardEffect[],
  duration: Exclude<CardEffectDuration, 'instant' | 'permanent'>,
): RegisteredCardEffect[] =>
  duration === 'activation'
    ? effects.filter(effect => effect.duration !== 'activation')
    : effects.filter(effect => effect.duration !== 'turn');

export const makeCardEffectId = (): string =>
  `ce-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
