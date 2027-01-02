import type { GameState } from '../store/gameStore';
import type { PlayerId } from '../types/game';
import { actionRollAgilityBudget } from '../lib/actionRolls';
import { previewDefensePool, resolveAttack } from '../lib/combat';
import { pool } from './odds';

export function areaRollOptions(s: GameState) {
  const options = [{ id: 'continue', label: 'Применить урон' }];
  const hit = s.pendingAreaTargets[0];
  const target = hit && s.units.find(u => u.id === hit.targetId);
  if (!hit?.ctx || !target || !hit.defenseDice?.length || hit.ctx.noDefense || hit.crystalUsed) return options;
  const type = previewDefensePool(hit.ctx).evasion ? 'agility' : 'defense';
  const blanks = hit.defenseDice.filter(d => d.type === type && d.face === 'blank');
  const free = hit.agilityUsed || type === 'agility' ? 0 : actionRollAgilityBudget(hit.defenseDice);
  const limit = Math.min(blanks.length, free || s.crystals[target.player]);
  // Пустые грани одного типа эквивалентны. Достаточно одного набора на размер.
  for (let i = 1; i <= limit; i++) {
    const ids = blanks.slice(0, i).map(d => d.id).join(',');
    options.push({ id: 'areaRoll:' + (free ? 'agility:' : 'ether:') + ids,
      label: 'Перебросить кубики защиты (' + i + ') за ' + (free ? 'Ловкость' : 'Эфир') });
  }
  return options;
}

export function areaRollGain(s: GameState, player: PlayerId, option: string) {
  const hit = s.pendingAreaTargets[0];
  const target = hit && s.units.find(u => u.id === hit.targetId);
  if (!hit || target?.player !== player || !areaRollOptions(s).some(o => o.id === option)) return null;
  const ids = option.slice(option.indexOf(':', 9) + 1).split(',');
  const type = previewDefensePool(hit.ctx).evasion ? 'agility' : 'defense';
  const kept = hit.defenseDice.filter(d => !ids.includes(d.id));
  const damage = (dice: typeof kept) => Math.min(target.hp, resolveAttack({
    ...hit.ctx, applyTargetMarkers: false, attackDiceReady: true, initialAttackDice: hit.attackDice,
    defenseDiceReady: true, initialDefenseDice: dice,
  }, hit.targetName).damageToDefender);
  const before = damage(hit.defenseDice);
  let saved = 0, survival = 0;
  for (const roll of pool(type, ids.length)) {
    const dice = [...kept];
    for (let i = 0; i < roll.normal + roll.critical; i++) dice.push({
      id: ids[i]!, type, face: i < roll.normal ? 'success' : 'critical',
    });
    const after = damage(dice);
    saved += roll.p * (before - after);
    if (before >= target.hp && after < target.hp) survival += roll.p;
  }
  return { target, saved, survival, cost: option.startsWith('areaRoll:ether:') ? ids.length : 0 };
}
