import type { PlayerId } from '../types/game';

/**
 * Действия, которые меняют только локальный UI и не должны уходить на
 * авторитетный сервер.
 */
export const LOCAL_ONLY_ACTIONS = new Set([
  'godCardStatus',
  'openSelection',
  'selectSelectionOption',
  'closeSelection',
  'hydrateGame',
  'logAgentDecision',
]);

/**
 * Действия, которые в сетевом режиме запрещены: запуск новой партии и
 * сброс — это операции хоста/комнаты, а headless-прогон Вихрей не нужен.
 */
export const BLOCKED_ACTIONS = new Set([
  'resetGame',
  'startGameWithRosters',
  'moveWhirlwinds',
  'dispatchGameEvent',
  'emitCardEffect',
]);

export const isAuthoritativeAction = (method: string): boolean =>
  !LOCAL_ONLY_ACTIONS.has(method) &&
  !BLOCKED_ACTIONS.has(method) &&
  /^[A-Za-z][A-Za-z0-9_]*$/.test(method);

/**
 * Действия, где первый аргумент — игрок. Сервер проверяет, что клиент
 * меняет только свои настройки, даже если сейчас чужое окно ввода.
 */
export const SELF_SEAT_FIRST_ARG_ACTIONS = new Set([
  'convertEtherToFaith',
  'setFreeAttackPolicy',
  'setPrisonerGuardPolicy',
]);

/**
 * Настройки/выборы, которые разрешены не только владельцу текущего
 * промпта. Защита выбирается в окне атаки атакующего, а обмен Эфира —
 * из панели ресурсов в любой момент.
 */
export const ANY_SEAT_PROMPT_ACTIONS = new Set([
  'setDefenseChoice',
  'convertEtherToFaith',
  'setFreeAttackPolicy',
  'setPrisonerGuardPolicy',
]);

export const commandAllowedForWindow = (
  method: string,
  promptPlayer: PlayerId | null,
  seat: PlayerId,
  args: unknown[],
): boolean => {
  if (!isAuthoritativeAction(method)) return false;
  if (
    SELF_SEAT_FIRST_ARG_ACTIONS.has(method) &&
    args[0] !== seat
  ) {
    return false;
  }
  if (
    promptPlayer &&
    promptPlayer !== seat &&
    !ANY_SEAT_PROMPT_ACTIONS.has(method)
  ) {
    return false;
  }
  return true;
};
