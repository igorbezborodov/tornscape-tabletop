import { MAX_TURNS, investigateReaches, type GameState } from '../store/gameStore';
import { SCENARIOS } from '../lib/scenarios';
import type { Unit, PlayerId } from '../types/game';
import type { AgentCommand } from './types';
import { expectedCrystals, researchDice } from './openingTactics';
import { forecast } from './odds';
import { attackLaw } from './sequence';
import { availableAttacks, counterRisk } from './tactics';
import { finalMargin } from './scoreForecast';

export function endgameChoices(s: GameState, actor: Unit, choices: { command: AgentCommand; score: number }[]) {
  if (s.turn < MAX_TURNS - 1 || !choices.some(c => c.command.type === 'selectAction')) return;
  const attacks = availableAttacks(s, actor).tiles.filter(t => !t.reaction);
  const study = researchDice(actor);
  const foes = s.units.filter(u => u.player !== actor.player && u.deployed && !u.reserve &&
    !u.dead && u.hp > 0 && !u.underground && !u.isItem);
  const ahead = finalMargin(s, actor.player) > 0;
  let best = -Infinity;
  for (const choice of choices) {
    const cmd = choice.command;
    if (cmd.type !== 'selectAction') continue;
    const tile = attacks.find(t => t.id === cmd.actionId);
    if (study && study.tile.id === cmd.actionId && s.scenario !== 'etherWells') {
      const vp = SCENARIOS[s.scenario].vp;
      const stats = (p: PlayerId, n = 0, removed = 0) => ({ ...s.stats[p],
        crystals: s.crystals[p] + n, faithMarkers: s.faithMarkers[p],
        faithEtherMarkers: s.faithMarkers[p] + s.crystals[p] + n,
        whirlwindsRemoved: s.stats[p].whirlwindsRemoved + removed });
      const enemy = stats(actor.player === 'player1' ? 'player2' : 'player1');
      const margin = (own: typeof enemy) => vp(own, enemy) - vp(enemy, own);
      const gain = Math.max(0, ...s.whirlwinds.filter(w => w.etherCrystals > 0 &&
        investigateReaches(s, actor, w.position, study.tile.range)).map(w => {
          const n = expectedCrystals(study.dice, study.mastery, w.etherCrystals, study.compass);
          const score = (v: number) => margin(stats(actor.player, v, Number(v === w.etherCrystals)));
          const lo = Math.floor(n);
          return score(lo) + (score(Math.ceil(n)) - score(lo)) * (n - lo) - score(0);
        }));
      choice.score += Math.min(9, gain * (ahead ? 3 : 5));
    } else if (tile && (tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack')) {
      const hit = Math.max(0, ...foes.map(u => {
        const h = forecast(attackLaw(s, actor, u, tile), u.hp);
        return h.kill * (u.isLeader ? 8 : 3) + h.dealt * 0.35;
      }));
      const exposure = counterRisk(s, actor, tile) / Math.max(1, actor.hp);
      choice.score += hit - Math.min(10, exposure * (actor.isLeader ? 7 : 3));
    } else continue;
    best = Math.max(best, choice.score);
  }
  if (ahead && best < 2 && Number.isFinite(best) && s.scenarioMarkers.some(m => m.carrierUnitId === actor.id ||
      (m.kind === 'common' && m.owner === actor.player && m.position.q === actor.position.q && m.position.r === actor.position.r))) {
    for (const c of choices) if (c.command.type === 'finishActivation') c.score = Math.max(c.score, 2);
  }
}
