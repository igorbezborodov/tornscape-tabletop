import { deathFogRadiusForTurn, isUnitInDeathFog } from '../lib/deathFog';
import type { GameState } from '../store/gameStore';
import type { Unit } from '../types/game';
import { hasAbility, hasKeyword } from '../lib/abilities';
import { unitDistance } from '../lib/footprint';
import { specialActionRange, specialActionTargets, supportOrigins } from '../lib/specialActions';
import { deployedUnits } from '../lib/unitFactory';
import { threatAt } from './tactics';

const returner = (u: Unit) => hasAbility(u, 'ВОЗВРАТИТЬ К НЕ-ЖИЗНИ');
const assistant = (u: Unit) => hasAbility(u, 'ПОМОЩНИК');
const mechanic = (u: Unit) => hasAbility(u, 'ПОМОЩНИК ИНЖЕНЕРА');
export const rearSupport = (u: Unit) => returner(u) || assistant(u) || mechanic(u);

export const supportFogRisk = (state: GameState, moved: Unit): number => {
  if (state.scenario !== 'embraceOfDeath') return 0;
  const exposed = (turn: number) => isUnitInDeathFog(
    moved, state.deploymentZones, deathFogRadiusForTurn(turn), state.hexsonCenters,
  );
  if (exposed(state.turn)) return moved.hp <= 2 ? 35 : 12;
  return exposed(state.turn + 1) ? 4 : 0;
};

const treatment = (u: Unit) =>
  [...u.attackTiles, ...(u.specialAttackTiles ?? []), ...(u.temporaryActionTiles ?? [])]
    .find(tile => /ЛЕЧЕНИЕ НЕ-ЖИЗНИ|РЕМОНТ МАШИН/i.test(tile.name));

const patients = (state: GameState, actor: Unit) =>
  deployedUnits(state.units).filter(u => u.player === actor.player && !u.reserve && !u.isItem);

const linkedMedic = (allies: Unit[], actor: Unit) => allies.find(u =>
  actor.linkGroupId && actor.linkGroupId === u.linkGroupId && returner(u));

const ready = (state: GameState, owner: Unit) => {
  const tile = treatment(owner);
  return tile && specialActionTargets(state, owner, tile).some(u => u.hp < u.maxHp);
};

// Сначала лечим уже доступную цель. Иначе даём помощнику открыть дистанцию.
export const supportPriority = (state: GameState, actor: Unit): number => {
  if (!rearSupport(actor)) return 0;
  if (ready(state, actor)) return 9;
  if (!assistant(actor)) return 0;
  const allies = patients(state, actor);
  const owner = linkedMedic(allies, actor);
  if (!owner || owner.activated || ready(state, owner)) return 0;
  const tile = treatment(owner);
  if (!tile) return 0;
  return allies.some(u => hasKeyword(u, 'ЗОМБИ') && u.hp < u.maxHp &&
    unitDistance(actor, u, state.hexsonCenters) <= actor.movement + specialActionRange(tile))
    ? 8 : 2;
};

// Баллы только за дополнительное покрытие. Перестановка двух помощников
// в списке армии не должна менять оценку одной и той же клетки.
export const supportPosition = (state: GameState, moved: Unit): number | undefined => {
  const helper = assistant(moved);
  const engineer = mechanic(moved);
  const necro = returner(moved);
  if (!helper && !necro && !engineer && !hasKeyword(moved, 'ИНЖЕНЕР')) return;
  const allies = patients(state, moved);
  const owner = helper ? linkedMedic(allies, moved) : moved;
  if (!owner) return 0;
  const tile = treatment(owner);
  if (!tile && !returner(owner)) return;
  const unlife = returner(owner);
  const other = supportOrigins(state, owner, unlife ? 'unlife' : 'repair')
    .filter(u => u.id !== moved.id);
  const distance = (a: Unit, b: Unit) => unitDistance(a, b, state.hexsonCenters);
  const spent = state.activation?.unitId === owner.id
    ? tile && state.activation.usage.actionIds.includes(tile.id) : owner.activated;
  let heal = 0;
  let watch = 0;
  let screen = 0;
  for (const ally of allies) {
    if (ally.id === moved.id || ally.id === owner.id) continue;
    const d = distance(moved, ally);
    if (ally.hp > 1 && d <= 2) screen = 1;
    const zombie = hasKeyword(ally, 'ЗОМБИ');
    const living = unlife && ally.size === 'infantry' && hasKeyword(ally, 'ЖИВОЙ');
    const eligible = tile && (unlife ? zombie : hasKeyword(ally, 'МАШИНА'));
    if (!eligible && !living) continue;
    // Помощник может сменить самого алхимика на передовой, но не дублировать второго.
    const covered = Math.min(...other.filter(u => !helper || u.id !== owner.id)
      .map(u => distance(u, ally)));
    const danger = Math.min(1, threatAt(state, moved.player, ally, ally.position) / Math.max(1, ally.hp));
    const injury = 1 - ally.hp / ally.maxHp;
    if (eligible && tile && covered > specialActionRange(tile)) {
      const gap = Math.max(0, d - specialActionRange(tile));
      const need = injury > 0 && !spent ? 6 + injury * 5 :
        helper ? 3 + danger * 4 : 1 + danger * 2;
      heal = Math.max(heal, need * (helper ? 1.4 : 1) / (1 + gap));
    }
    if (living && covered > 3 && d <= 3 && (!helper || distance(owner, ally) > 3)) watch += 0.4 + danger * 3 + injury;
  }
  if (engineer && tile) {
    const next = { ...state, units: state.units.map(u => u.id === moved.id ? moved : u) };
    // У помощника есть собственный Ремонт, а в двух Гексонах — ещё и ремонт инженера.
    if (allies.some(u => u.id !== moved.id && !u.activated && hasKeyword(u, 'ИНЖЕНЕР') &&
      treatment(u) && supportOrigins(next, u, 'repair').some(origin => origin.id === moved.id))) {
      heal *= 1.25;
    }
  }
  return heal + Math.min(5, watch) + (necro ? screen : 0);
};
