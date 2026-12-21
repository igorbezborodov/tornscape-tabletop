import {
  canSeeInState, escapeDestination, hasActionFaith, specialReactionKind, thornTargets, type GameState,
} from '../store/gameStore';
import { isPanicImmuneWithAura, panicDefenseDice, targetMaxRange } from '../lib/abilities';
import { attackDistance, unitDistance } from '../lib/footprint';
import type { ActionTile, Unit } from '../types/game';
import { damageLaw, forecast } from './odds';

export const thornValue = (state: GameState, target: Unit) =>
  (target.stateMarkers.includes('poisoned') ? 0 : 1.5) +
  (target.noStepRunUntilActivation || !target.canStep ? 0 : 0.6) +
  (target.id === state.activeUnitId ? 0.6 : 0) + (target.isLeader ? 0.5 : 0);

// Сравнение с уже выбранной защитой или ответным ударом. Реакция
// расходует активацию, поэтому при отсутствии эффекта её пропускаем.
export function chooseReaction(state: GameState, reactor: Unit, tiles: ActionTile[], fallback?: ActionTile) {
  const active = state.units.find(u => u.id === state.activeUnitId);
  const attack = active && [...active.attackTiles, ...(active.temporaryActionTiles ?? [])]
    .find(t => t.id === state.activation?.selectedActionId);
  let result = fallback;
  if (!active || !tiles.some(t => t.kind === 'reaction')) return result;
  const incoming = attack ? forecast(damageLaw(state, active, reactor, attack), reactor.hp) : null;
  let best = !fallback ? 0 : fallback.kind === 'defend' ? 1 + 2.5 * (incoming?.kill ?? 0) :
    1 + forecast(damageLaw(state, reactor, active, fallback), active.hp).dealt;
  for (const tile of tiles) {
    if (tile.kind !== 'reaction' || !hasActionFaith(state, reactor, tile)) continue;
    const special = specialReactionKind(tile);
    const aura = state.units.filter(u => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem &&
      unitDistance(reactor, u, state.hexsonCenters) <= tile.range);
    let value = 0;
    if (special === 'escape' && attack) {
      const position = escapeDestination(state, reactor);
      if (!position) continue;
      const moved = { ...reactor, position };
      const kind = attack.kind === 'rangedAttack' ? 'ranged' : 'melee';
      if (attackDistance(active, moved, state.hexsonCenters, kind) > targetMaxRange(moved, attack.range, kind)
          || !canSeeInState(state, active, moved).visible) value = 2 + 5 * (incoming?.kill ?? 0);
    } else if (special === 'thorn') {
      value = Math.max(0, ...thornTargets(state, reactor, tile).map(t => thornValue(state, t)));
    } else if (special === 'panicTest') {
      for (const u of aura) {
        if (u.player === reactor.player || u.stateMarkers.includes('panic') ||
            isPanicImmuneWithAura(u, state.units, state.hexsonCenters)) continue;
        value += 3 * 0.5 ** panicDefenseDice(u, state.units, state.hexsonCenters);
      }
    } else if (special === 'heal' || special === 'clearPanic') {
      for (const u of aura) {
        const friendly = u.player === reactor.player;
        if ((tile.aura ?? 'allies') === 'allies' && !friendly) continue;
        const benefit = special === 'heal' ? Math.min(2, u.maxHp - u.hp) :
          Number(u.stateMarkers.includes('panic')) * 2;
        value += benefit * (friendly ? 1.35 : -1);
      }
    } else if (special === 'armor' && attack?.armorPiercing) value = 3;
    else if (special === 'ambush') value = 1.2;
    else if (special === 'finale' && incoming && incoming.kill >= 0.5) {
      // Не уничтожать здорового исполнителя только из-за доступности реакции.
      value = aura.reduce((sum, u) => u.id === reactor.id ? sum :
        sum + (u.player === reactor.player ? -1 : 1), 0);
    }
    if (value > best) { result = tile; best = value; }
  }
  return result;
}
