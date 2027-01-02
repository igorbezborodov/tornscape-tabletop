import { officerKeywords } from './abilities';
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
      pace, study, carry, attacks, x: -6, cargo: false,
      officer: officerKeywords(u.abilities).map(k => k.toUpperCase()),
      tags: (u.keywords ?? []).map(k => k.toUpperCase()), name: u.name,
      chief: !!u.abilities?.some(a => /БОЕВОЙ ВОЖАК/i.test(a.name)) };
  });
  const guns = opponent === 'castilla' || opponent === 'krigmark';
  const count = Math.max(2, Math.round((selection.formatPoints ?? 300) / 45));
  const run = (first: boolean, terrain: boolean) => {
    const own = army.map(u => ({ ...u })).sort((a,b) => b.pace - a.pace || b.hp - a.hp);
    const foes = Array.from({ length: count }, (_, i) => ({
      officer: [] as string[], tags: [] as string[], name: '', chief: false, hp: 6, armor: 1, leader: false, pace: 3, study: 1, carry: true, x: 6, cargo: false,
      attacks: [{ range: i % 3 === 0 || guns ? 6 : 1, power: 3 }],
    }));
    type Side = typeof own;
    let score = 0;
    const act = (u: Side[number], enemies: Side, direction: number) => {
      if (u.hp <= 0) return;
      const home = u.cargo && (scenario === 'etherWells' || scenario === 'exodus');
      const target = home ? -6 * direction : 0;
      // На пересечённом поле проход через завал требует лишнего шага.
      // Дальнобойный стрелок может остаться в укрытии перед проходом.
      const distance = Math.abs(target - u.x);
      const barrier = -3 * direction;
      const gap = (barrier - u.x) * direction;
      const cross = terrain && !home && gap >= 0 && gap < u.pace;
      const holdCover = cross && !u.cargo && !(research && u.study) && !(delivery && u.carry) &&
        enemies.some(e => e.hp > 0 && u.attacks.some(a => a.range >= Math.abs(barrier - e.x)));
      const steps = holdCover ? gap : Math.max(0, u.pace - Number(cross));
      u.x += Math.sign(target - u.x) * Math.min(steps, distance);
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
        .map(a => a.power - enemy.armor -
          (terrain && Math.abs(enemy.x) === 3 && Math.abs(u.x - enemy.x) > 1 ? 0.8 : 0)));
      enemy.hp -= hit;
      if (enemy.hp <= 0) score += direction * (enemy.leader ? 3 : 1);
    };
    for (let turn = 0; turn < 3; turn++) {
      // Группа занимает один слот. Вторая активация в том же раунде исключена.
      const queue = [...own].sort((a,b) => Number(b.chief || !!b.officer.length) - Number(a.chief || !!a.officer.length));
      for (let i = 0; i < foes.length || queue.length; i++) {
        const a = queue.shift(), b = foes[i];
        if (!first && b) act(b, own, -1);
        if (a && a.hp > 0) {
          const group = queue.filter(o => {
            if (o.hp <= 0) return false;
            if (/ХАРГАЛ/i.test(a.name)) return /ВЕПРЬ РАЗГУЛА/i.test(o.name);
            if (/ВЕПРЬ РАЗГУЛА/i.test(a.name)) return /ХАРГАЛ/i.test(o.name);
            const gap = Math.abs(a.x - o.x);
            if (a.chief) return gap <= 1 && o.tags.includes('ЗУРБАГ');
            return gap <= 3 && a.officer.length > 0 && a.officer.every(tag => o.tags.includes(tag));
          }).slice(0, a.chief ? 3 : 2);
          act(a, foes, 1);
          for (const other of group) {
            queue.splice(queue.indexOf(other), 1);
            act(other, foes, 1);
          }
        }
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
  return readiness + Math.max(-12, Math.min(12, (run(true, true) + run(false, true) + run(true, false) + run(false, false)) / 4));
}
