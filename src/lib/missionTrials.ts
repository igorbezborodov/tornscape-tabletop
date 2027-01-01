import type { RosterSelection } from './rosterRules';
import { expandUnitsForBattle } from './rosterRules';
import { isHexsonMover } from './footprint';
import type { ScenarioId } from './scenarios';

// Три раунда с чередованием активаций. В обоих порядках инициативы
// противник одинаков. Дистанция до центра измеряется вдоль одной оси.
export function missionTrials(selection: RosterSelection, scenario?: ScenarioId, opponent?: string | null) {
  const research = scenario === 'etherWells' || scenario === 'whirlwindHunter' || scenario === 'godsHearUs';
  const delivery = scenario === 'exodus' || scenario === 'rescue' || scenario === 'lostRelic';
  const control = scenario === 'source' || scenario === 'domination' || scenario === 'portals';
  const army = expandUnitsForBattle(selection).filter(u => u.compositeRole !== 'tail' &&
    !u.abilities?.some(a => /ПОХОДНОЕ СНАРЯЖЕНИЕ/i.test(a.name))).map(u => {
    const tiles = [...u.attackTiles, ...u.specialAttackTiles ?? []].filter(a => !a.reaction);
    const pace = u.canStep === false ? 0 : u.movement * (isHexsonMover(u.size) ? 2 : 1);
    const study = Math.max(0, ...tiles.filter(t => t.kind === 'investigate').map(t => t.pool?.attack ?? 0));
    const carry = tiles.some(t => t.kind === 'takeItem');
    const attacks = tiles.filter(t => t.kind === 'meleeAttack' || t.kind === 'rangedAttack')
      .map(t => ({ range: t.range, power: (t.damage ?? 0) * Math.min(1,
        ((t.pool?.attack ?? 0) + (t.pool?.mastery ?? 0) * 1.3) / 4) }));
    return { hp: u.maxHp, armor: u.defensePool.defense * 0.35, leader: !!u.isLeader,
      pace, study, carry, attacks, x: -6, cargo: false };
  });
  const guns = opponent === 'castilla' || opponent === 'krigmark';
  const count = Math.max(2, Math.round((selection.formatPoints ?? 300) / 45));
  const run = (first: boolean) => {
    const own = army.map(u => ({ ...u })).sort((a,b) => b.pace - a.pace || b.hp - a.hp);
    const foes = Array.from({ length: count }, (_, i) => ({
      hp: 6, armor: 1, leader: false, pace: 3, study: 1, carry: true, x: 6, cargo: false,
      attacks: [{ range: i % 3 === 0 || guns ? 6 : 1, power: 3 }],
    }));
    type Side = typeof own;
    let score = 0;
    const act = (u: Side[number], enemies: Side, direction: number) => {
      if (u.hp <= 0) return;
      const home = u.cargo && (scenario === 'etherWells' || scenario === 'exodus');
      const target = home ? -6 * direction : 0;
      u.x += Math.sign(target - u.x) * Math.min(u.pace, Math.abs(target - u.x));
      if (home && u.x === target) { score += direction * 3; u.cargo = false; return; }
      if (!u.cargo && Math.abs(u.x) <= 1 && ((research && u.study) || (delivery && u.carry))) {
        u.cargo = true;
        score += direction * (research ? Math.min(3, u.study) * 0.6 : 1);
        return;
      }
      const enemy = enemies.filter(e => e.hp > 0 && u.attacks.some(a => a.range >= Math.abs(e.x - u.x)))
        .sort((a,b) => Number(b.cargo) - Number(a.cargo) || a.hp - b.hp)[0];
      if (!enemy) return;
      const hit = Math.max(0, ...u.attacks.filter(a => a.range >= Math.abs(enemy.x - u.x))
        .map(a => a.power - enemy.armor));
      enemy.hp -= hit;
      if (enemy.hp <= 0) score += direction * (enemy.leader ? 3 : 1);
    };
    for (let turn = 0; turn < 3; turn++) {
      for (let i = 0; i < Math.max(own.length, foes.length); i++) {
        const a = own[i], b = foes[i];
        if (!first && b) act(b, own, -1);
        if (a) act(a, foes, 1);
        if (first && b) act(b, own, -1);
      }
      const hold = (side: Side) => side.filter(u => u.hp > 0 && Math.abs(u.x) <= 1).length;
      score += Math.sign(hold(own) - hold(foes)) * (control ? 2 : 0.5);
    }
    return score;
  };
  const mobile = army.filter(u => !u.leader && u.pace >= 3);
  const runners = mobile.filter(u => research ? u.study > 0 : delivery ? u.carry : true);
  const readiness = selection.factionSlug === 'engeln'
    ? Math.min(8, army.length) + Math.min(3, mobile.length) + 2 * Math.min(2, runners.length) : 0;
  return readiness + Math.max(-12, Math.min(12, (run(true) + run(false)) / 2));
}
