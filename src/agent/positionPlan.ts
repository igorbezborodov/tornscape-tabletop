import { hexDistance, hexKey } from '../lib/hex';
import { reachableAnchors } from '../lib/footprint';
import { footprintHazardContacts, movementProfile } from '../lib/movementRules';
import { effectiveMovement } from '../lib/stateMarkers';
import { MAX_TURNS, type GameState } from '../store/gameStore';
import type { HexCoord, PlayerId, Unit } from '../types/game';
import { positionRisk } from './tactics';
import { scoreForecast } from './scoreForecast';
import type { AgentCommand, AgentPrompt } from './types';
import type { StrategicPlan } from './strategy';

type Choice = { command: AgentCommand; score: number };

const distance = (hex: HexCoord, targets: HexCoord[]) =>
  Math.min(...targets.map(t => hexDistance(hex, t)));

// Два последовательных шага. После первого меняются дальность,
// доступные места остановки и возможный ответ врага.
export function openingValue(state: GameState, start: Unit, targets: HexCoord[]) {
  if (!targets.length || start.canStep === false || start.isItem) return 0;
  let actor = start;
  let value = 0;
  for (let turn = 0; turn < 2; turn++) {
    const profile = movementProfile(state, actor);
    const range = effectiveMovement(actor, state.terrain.get(hexKey(actor.position)));
    const from = distance(actor.position, targets);
    const reachable = reachableAnchors(actor.position, range, profile.step,
      profile.isAnchor, profile.canPass, profile.canStop);
    const shortlist = [actor.position, ...reachable].map(hex => ({
      hex, gain: from - distance(hex, targets) - 3 * footprintHazardContacts(state, actor, hex).length,
    })).sort((a, b) => b.gain - a.gain).slice(0, 3);
    let next = actor.position;
    let best = -Infinity;
    for (const { hex, gain } of shortlist) {
      const risk = positionRisk(state, actor.player, actor, hex);
      const utility = gain * (actor.isLeader ? 0.35 : 0.65) -
        risk.lethal * (actor.isLeader ? 9 : 4) - Math.min(3, risk.threat * 0.35);
      if (utility > best) { best = utility; next = hex; }
    }
    value += best * (turn === 0 ? 1 : 0.65);
    actor = { ...actor, position: next };
  }
  return Math.max(-6, Math.min(4, value));
}

const margin = (s: GameState, player: PlayerId) => {
  const score = scoreForecast(s).next;
  return score[player] - score[player === 'player1' ? 'player2' : 'player1'];
};

// Считаем ПО при успешном захвате и при гибели бойца на точке.
export function objectiveTrade(s: GameState, unit: Unit, hex: HexCoord) {
  const player = unit.player;
  const before = margin(s, player);
  const moved = { ...unit, position: hex };
  const board = { ...s, units: s.units.map(u => u.id === unit.id ? moved : u) };
  const after = margin(board, player);
  const delta = after - before;
  if (!delta) return 0;
  const urgent = s.turn === MAX_TURNS;
  if (delta < 0) return Math.max(-16, delta * (urgent ? 6 : 3));
  const risk = positionRisk(s, player, moved, hex).lethal;
  const foe = player === 'player1' ? 'player2' : 'player1';
  const lost = margin({ ...board,
    units: board.units.map(u => u === moved ? { ...u, dead: true, hp: 0 } : u),
    stats: { ...s.stats, [foe]: { ...s.stats[foe], lossesPoints: s.stats[foe].lossesPoints + unit.points },
      [player]: { ...s.stats[player], leaderAlive: s.stats[player].leaderAlive && !unit.isLeader } },
  }, player);
  const expected = (1 - risk) * delta + risk * (lost - before);
  const reversal = before <= 0 && after > 0 ? 6 : before < 0 && after === 0 ? 3 : 0;
  return Math.max(-10, Math.min(20, expected * (urgent ? 5 : 2) +
    reversal * (1 - risk) + (urgent && before < 0 ? delta * (1 - risk) : 0)));
}

export function refinePositionChoices(s: GameState, prompt: AgentPrompt, plan: StrategicPlan, choices: Choice[]) {
  if (choices.length < 2) return;
  const deploying = choices.some(c => c.command.type === 'deployUnit');
  if (!deploying && s.turn < MAX_TURNS - 2) return;
  const actor = s.units.find(u => u.id === s.activation?.unitId);
  const sorted = choices.slice().sort((a, b) => b.score - a.score);
  const top = sorted[0]!.score;
  let checked = 0;
  // Фланговый вход уже оценён относительно обычной расстановки.
  // Два шага с поля нельзя добавлять только одной стороне этого сравнения.
  const flank = new Set(deploying ? choices.flatMap(({ command }) =>
    command.type === 'deployToFlank' ? [command.unitId] : []) : []);
  const perUnit = new Map<string, number>();
  for (const choice of sorted) {
    const cmd = choice.command;
    if (deploying && cmd.type === 'deployUnit') {
      if (choice.score < top - 7 || checked >= 9) break;
      const unit = s.units.find(u => u.id === cmd.unitId);
      if (!unit || flank.has(cmd.unitId) || (perUnit.get(unit.id) ?? 0) >= 3) continue;
      perUnit.set(unit.id, (perUnit.get(unit.id) ?? 0) + 1);
      const targets = plan.current.objectiveHexes.length ? plan.current.objectiveHexes :
        s.deploymentZones.find(z => z.player && z.player !== unit.player)?.hexsons ?? [];
      choice.score += openingValue(s, { ...unit, position: cmd.hex, deployed: true,
        reserve: false, orientation: cmd.orientation ?? unit.orientation }, targets);
      checked++;
    } else if (actor && !deploying) {
      if (cmd.type === 'move' || (cmd.type === 'promptOption' && prompt.payload?.purpose === 'moveDestination')) {
        if (checked >= 10 || choice.score < top - 21) continue;
        const [q, r] = cmd.type === 'move' ? [cmd.to.q, cmd.to.r] : cmd.optionId.split(',').map(Number);
        if (q === undefined || r === undefined || !Number.isFinite(q) || !Number.isFinite(r)) continue;
        choice.score += objectiveTrade(s, actor, { q, r });
        checked++;
      } else if (cmd.type === 'selectAction') {
        const action = actor.attackTiles.find(t => t.id === cmd.actionId);
        if (plan.vpLead < 0 && (action?.kind === 'takeItem' || action?.kind === 'investigate')) choice.score += 2;
        if (plan.vpLead > 0 && (action?.kind === 'defend' || action?.kind === 'healWounds') &&
            (actor.isLeader || s.scenarioMarkers.some(m => m.carrierUnitId === actor.id))) choice.score += 2;
      }
    }
  }
}
