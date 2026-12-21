import {
  ambushDestinations, canSeeInState, escapeDestination, hasActionFaith, specialReactionKind, thornTargets, type GameState,
} from '../store/gameStore';
import { isPanicImmuneWithAura, panicDefenseDice, targetMaxRange } from '../lib/abilities';
import { attackDistance, unitDistance, unitsAdjacent } from '../lib/footprint';
import type { ActionTile, Unit } from '../types/game';
import { actionById } from '../lib/actions';
import { hexKey } from '../lib/hex';
import { enemyThreat } from './sequence';
import { damageLaw, forecast } from './odds';

export const thornValue = (state: GameState, target: Unit) =>
  (target.stateMarkers.includes('poisoned') ? 0 : 1.5) +
  (target.noStepRunUntilActivation || !target.canStep ? 0 : 0.6) +
  (target.id === state.activeUnitId ? 0.6 : 0) + (target.isLeader ? 0.5 : 0);

// Сравниваем с сохранением активации. Простое сближение с атакующим
// не отменяет выстрел и само по себе не оправдывает расход реакции.
export const ambushReaction = (state: GameState, reactor: Unit) => {
  const active = state.units.find(u => u.id === state.activeUnitId);
  const selected = state.activation?.selectedActionId;
  if (!active || !selected || state.activation?.selectedTargetId !== reactor.id) return;
  const shot = actionById(active, selected, state.terrain.get(hexKey(active.position)));
  if (!shot || (shot.kind !== 'rangedAttack' && shot.kind !== 'meleeAttack')) return;
  const kind = shot.kind === 'rangedAttack' ? 'ranged' : 'melee';
  const incoming = forecast(damageLaw(state, active, reactor, shot), reactor.hp);
  const foes = state.units.filter(u => u.player !== reactor.player && u.id !== active.id &&
    u.deployed && !u.reserve && !u.isItem && u.hp > 0 && !u.dead && !u.activated);
  const opportunity = Math.min(3, Math.max(0, ...[active, ...foes].map(u => enemyThreat(state, reactor, u))));
  let best: { id: string; value: number } | undefined;
  for (const position of ambushDestinations(state, reactor)) {
    const moved = { ...reactor, position };
    const board = { ...state, units: state.units.map(u => u.id === reactor.id ? moved : u) };
    const cancelled = attackDistance(active, moved, state.hexsonCenters, kind) >
      targetMaxRange(moved, shot.range, kind) || !canSeeInState(board, active, moved).visible;
    const intercept = foes.some(u => !unitsAdjacent(reactor, u, state.hexsonCenters) &&
      unitsAdjacent(moved, u, state.hexsonCenters) &&
      u.attackTiles.some(t => t.kind === 'rangedAttack' && !t.assault && !t.reaction));
    if (!cancelled && !intercept) continue;
    const danger = foes.reduce((n, u) => n + enemyThreat(board, u, moved), 0);
    const survival = cancelled ? 1 : 1 - incoming.kill;
    const benefit = cancelled ? 1.2 + incoming.dealt * 2 + incoming.kill * 6 : 0;
    const value = benefit + (intercept ? survival * 2.3 : 0) - 0.6 - opportunity * 0.45 -
      danger * (reactor.hp <= 3 ? 1.2 : 0.7);
    if (value > (best?.value ?? 0)) best = { id: hexKey(position), value };
  }
  return best;
};

// Сравнение с уже выбранной защитой или ответным ударом. Реакция
// расходует активацию, поэтому при отсутствии эффекта её пропускаем.
export function chooseReaction(state: GameState, reactor: Unit, tiles: ActionTile[], fallback?: ActionTile) {
  const active = state.units.find(u => u.id === state.activeUnitId);
  const attack = active && [...active.attackTiles, ...(active.temporaryActionTiles ?? [])]
    .find(t => t.id === state.activation?.selectedActionId);
  let result = fallback;
  if (!active) return result;
  const incoming = attack ? forecast(damageLaw(state, active, reactor, attack), reactor.hp) : null;
  // Сопоставляем цену потерянной активации с шансом снять атакующего.
  const defend = tiles.find(t => t.kind === 'defend');
  const danger = incoming?.kill ?? 0;
  let best = defend ? 0.65 + danger * (reactor.isLeader ? 5 : 3) +
    Math.min(1.5, (incoming?.dealt ?? 0) * 0.18) : 0;
  result = defend;
  for (const tile of tiles) {
    if (!attack || (tile.kind !== 'meleeAttack' && tile.kind !== 'rangedAttack')) continue;
    if (!hasActionFaith(state, reactor, tile)) continue;
    const hit = forecast(damageLaw(state, reactor, active, tile), active.hp);
    const value = (hit.dealt + hit.kill * (active.isLeader ? 6 : 3)) *
      (tile.firstStrike ? 1 : 1 - danger * 0.65) + (tile.parry ? 0.6 : 0);
    if (value > best || (!result && value > 0)) { best = value; result = tile; }
  }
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
          || !canSeeInState(state, active, moved).visible) value = 3 + 6 * (incoming?.kill ?? 0);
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
        value += benefit * (friendly ? (u.isLeader ? 2 : 1.35) : -1);
      }
    } else if (special === 'armor' && attack?.armorPiercing) value = 3;
    else if (special === 'ambush') value = ambushReaction(state, reactor)?.value ?? 0;
    else if (special === 'finale' && incoming && incoming.kill >= 0.5) {
      // Не уничтожать здорового исполнителя только из-за доступности реакции.
      value = aura.reduce((sum, u) => u.id === reactor.id ? sum :
        sum + (u.player === reactor.player ? -1 : 1), 0);
    }
    if (value > 0 && value > best) { result = tile; best = value; }
  }
  return result;
}
