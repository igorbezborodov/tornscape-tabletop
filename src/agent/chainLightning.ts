import { SIMPLE_GOD_CARD_EFFECTS } from '../lib/godCardEffects';
import {
  chainLink, godCardAttackContextFor, godCardVictim, nearestChainTargets, type GameState,
} from '../store/gameStore';
import type { ActionTile, PlayerId, Unit } from '../types/game';
import { cardDamageLaw } from './odds';
import { finishValue, tradeValue } from './tactics';

// Урон карты применяется только после завершения всех окон. Первая цель
// может снова стать третьей, поэтому учитываем уже выпавший урон.
const afterHit = (state: GameState, id: string, damage: number): GameState => ({
  ...state,
  units: state.units.map(u => u.id === id ? { ...u, hp: Math.max(0, u.hp - damage) } : u),
  scenarioMarkers: state.scenarioMarkers.map(m => 'marker-unit-' + m.id === id
    ? { ...m, hp: Math.max(0, (m.hp ?? 0) - damage) } : m),
});

const linkValue = (
  state: GameState, player: PlayerId, target: Unit, action: ActionTile, step: number,
): number => {
  const tile = step ? chainLink(action, step) : action;
  const ctx = godCardAttackContextFor(state, target, tile);
  const defensePool = ctx.defender?.defensePool ?? target.defensePool;
  const law = cardDamageLaw({ ...target, defensePool }, tile, defensePool.defense + (ctx.defenseBonus ?? 0));
  const sign = target.player === player ? -1 : 1;
  const prisoner = target.id.startsWith('marker-unit-');
  const killBonus = prisoner ? 0 : finishValue(state, target) + (target.isLeader ? 5 : 0);
  return law.reduce((total, probability, damage) => {
    if (!damage || !probability) return total;
    const value = tradeValue(target, damage) + (damage >= target.hp ? killBonus : 0);
    if (step === 2) return total + probability * sign * value;

    // Промах завершает цепь. При попадании продолжение обязательно,
    // даже если ближайшая цель своя. Из равноудалённых выбираем лучшую.
    const board = afterHit(state, target.id, damage);
    const next = nearestChainTargets(board, target, action);
    const continuation = next.length
      ? Math.max(...next.map(u => linkValue(board, player, u, action, step + 1))) : 0;
    return total + probability * (sign * value + continuation);
  }, 0);
};

export const chainLightningScore = (
  state: GameState, player: PlayerId, targetId: string, step: 0 | 1 | 2,
): number => {
  const plan = state.pendingGodAttack;
  const operation = SIMPLE_GOD_CARD_EFFECTS.chain_lightning.find(op => op.op === 'godAttack');
  if (operation?.op !== 'godAttack') return 0;
  const action = step && plan ? plan.action : { ...operation.action, id: 'chain_lightning-attack' };
  const board = step && plan?.result ? afterHit(state, plan.targetId, plan.result.damageToDefender) : state;
  const target = godCardVictim(board, targetId, player);
  if (!target || target.dead || target.hp <= 0) return -Infinity;
  return linkValue(board, player, target, action, step);
};
