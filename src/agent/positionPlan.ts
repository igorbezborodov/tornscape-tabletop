import { hexDistance, hexKey } from '../lib/hex';
import { unitDistance, reachableAnchors } from '../lib/footprint';
import { footprintHazardContacts, movementProfile } from '../lib/movementRules';
import { agilityDiceAllowed, effectiveMovement } from '../lib/stateMarkers';
import { MAX_TURNS, type GameState } from '../store/gameStore';
import type { HexCoord, PlayerId, Unit } from '../types/game';
import { leaderDanger, positionRisk } from './tactics';
import { scoreForecast } from './scoreForecast';
import type { AgentCommand, AgentPrompt } from './types';
import type { StrategicPlan } from './strategy';

type Choice = { command: AgentCommand; score: number };

const distance = (hex: HexCoord, targets: HexCoord[]) =>
  Math.min(...targets.map(t => hexDistance(hex, t)));


const live = (u: Unit) => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem;
const richard = (u: Unit) => u.isLeader && /^Ричард(?:,| |$)/i.test(u.name);
const boardWith = (s: GameState, actor: Unit): GameState =>
  ({ ...s, units: s.units.map(u => u.id === actor.id ? actor : u) });

export function sandCost(s: GameState, unit: Unit, hex: HexCoord) {
  const tile = s.terrain.get(hexKey(hex));
  if (tile?.type !== 'quicksand') return 0;
  const slow = effectiveMovement(unit, undefined) - effectiveMovement(unit, tile);
  return Math.max(0, slow) + (agilityDiceAllowed(unit, tile) ? 0 : Math.min(3, unit.defensePool.agility));
}

// Вторая позиция оценивается после сближения ближайших противников.
// Стрелки с доступной целью сохраняют дистанцию.
export function approachForecast(s: GameState, actor: Unit) {
  let board = boardWith(s, actor);
  const gap = (u: Unit) => hexDistance(u.position, actor.position);
  const enemies = s.units.filter(u => live(u) && u.player !== actor.player && u.canStep !== false &&
    !u.activated && u.attackTiles.some(t => !t.reaction && (t.kind === 'meleeAttack' || t.kind === 'rangedAttack')))
    .sort((a, b) => gap(a) - gap(b)).slice(0, 2);
  for (const foe of enemies) {
    const reach = Math.max(1, ...foe.attackTiles.filter(t => t.kind === 'rangedAttack' && !t.reaction).map(t => t.range));
    if (gap(foe) <= reach) continue;
    const profile = movementProfile(board, foe);
    const range = effectiveMovement(foe, board.terrain.get(hexKey(foe.position)));
    const cells = reachableAnchors(foe.position, range, profile.step, profile.isAnchor, profile.canPass, profile.canStop);
    let next = foe.position;
    let best = gap(foe) - reach;
    for (const cell of cells) {
      const cost = Math.abs(hexDistance(cell, actor.position) - reach) + sandCost(board, foe, cell) +
        (board.terrain.get(hexKey(cell))?.type === 'flame' ? 3 : 0);
      if (cost < best) { next = cell; best = cost; }
    }
    board = boardWith(board, { ...foe, position: next });
  }
  return board;
}

function screen(s: GameState, actor: Unit, hex: HexCoord) {
  const near = s.units.filter(u => u.id !== actor.id && u.player === actor.player && live(u) &&
    hexDistance(hex, u.position) <= 3 && u.attackTiles.some(t => t.kind === 'meleeAttack'));
  const front = s.deploymentZones.find(z => z.player && z.player !== actor.player)?.hexsons;
  if (!front?.length) return near.length ? 1 : 0;
  return near.some(u => distance(u.position, front) < distance(hex, front)) ? 1 : 0;
}

const carrying = (s: GameState, u: Unit) => s.scenarioMarkers.some(m => m.carrierUnitId === u.id);

export function deliveryGain(s: GameState, from: Unit, to: Unit) {
  const home = s.scenario === 'rescue';
  if (!home && s.scenario !== 'cursedArtifact') return 0;
  const zone = s.deploymentZones.find(z => z.player && (z.player === from.player) === home);
  if (!zone?.hexsons.length) return 0;
  return distance(from.position, zone.hexsons) - distance(to.position, zone.hexsons);
}

export function relayGain(s: GameState, from: Unit, to: Unit) {
  if (!live(to) || to.id === from.id || to.player !== from.player || carrying(s, to) ||
    !to.attackTiles.some(t => t.kind === 'takeItem' || /ТЕЛЕКИНЕЗ/i.test(t.name))) return -Infinity;
  const exposure = (u: Unit) => {
    const risk = positionRisk(s, u.player, u, u.position);
    return risk.lethal * 9 + Math.min(4, risk.threat * 0.6);
  };
  return deliveryGain(s, from, to) * 2 + exposure(from) - exposure(to) +
    (!to.activated && to.canStep !== false ? 1 : 0) - 1;
}

export function relayPriority(s: GameState, actor: Unit, range: number) {
  if (!carrying(s, actor)) return 2;
  const best = Math.max(0, ...s.units.filter(u => live(u) && u.player === actor.player &&
    unitDistance(actor, u, s.hexsonCenters) <= range).map(u => relayGain(s, actor, u)));
  return best >= 2 ? 10 + Math.min(8, best) : -4;
}

function transitValue(s: GameState, actor: Unit, hex: HexCoord) {
  let value = -sandCost(s, actor, hex);
  const moved = { ...actor, position: hex };
  const carrier = carrying(s, actor);
  if (carrier || richard(actor)) {
    const risk = positionRisk(s, actor.player, actor, hex);
    value -= Math.min(5, risk.threat * 0.45) + 6 * risk.lethal;
    if (carrier) value += deliveryGain(s, actor, moved) * (s.turn >= MAX_TURNS - 1 ? 2 : 1);
    if (risk.threat > 0) value += screen(s, actor, hex) * 1.5;
  } else if (actor.attackTiles.some(t => t.kind === 'meleeAttack')) {
    for (const ally of s.units) {
      if (!live(ally) || ally.player !== actor.player || (!carrying(s, ally) && !richard(ally))) continue;
      const gap = hexDistance(hex, ally.position);
      if (gap < 1 || gap > 3) continue;
      if (s.units.some(e => e.player !== actor.player && live(e) &&
        hexDistance(e.position, ally.position) <= 7 && hexDistance(e.position, hex) < hexDistance(e.position, ally.position))) {
        value += gap === 2 ? 2 : 1;
        break;
      }
    }
  }
  return value;
}

// Два последовательных шага. После первого меняются дальность,
// доступные места остановки и возможный ответ врага.
export function openingValue(state: GameState, start: Unit, targets: HexCoord[]) {
  if (!targets.length || start.canStep === false || start.isItem) return 0;
  let actor = start;
  let board = boardWith(state, start);
  const initial = start.isLeader ? leaderDanger(board, start)?.kill ?? 0 : 0;
  let value = -8 * initial;
  if (richard(start)) {
    const front = state.deploymentZones.find(z => z.player && z.player !== start.player)?.hexsons;
    const home = state.deploymentZones.find(z => z.player === start.player)?.hexsons;
    if (front?.length && home?.length) {
      const depth = distance(start.position, front) - Math.min(...home.map(h => distance(h, front)));
      value += Math.min(1.5, depth * 0.45) + screen(state, start, start.position);
    }
  }
  for (let turn = 0; turn < 2; turn++) {
    const profile = movementProfile(board, actor);
    const range = effectiveMovement(actor, state.terrain.get(hexKey(actor.position)));
    const from = distance(actor.position, targets);
    const reachable = reachableAnchors(actor.position, range, profile.step,
      profile.isAnchor, profile.canPass, profile.canStop);
    const shortlist = [actor.position, ...reachable].map(hex => ({
      hex, gain: from - distance(hex, targets) - sandCost(board, actor, hex) -
        3 * footprintHazardContacts(board, actor, hex).filter(c => c.terrain.type !== 'quicksand').length,
    })).sort((a, b) => b.gain - a.gain).slice(0, 3);
    let next = actor.position;
    let best = -Infinity;
    for (const { hex, gain } of shortlist) {
      const risk = positionRisk(board, actor.player, actor, hex);
      const utility = gain * (actor.isLeader ? 0.35 : 0.65) -
        risk.lethal * (actor.isLeader ? 9 : 4) - Math.min(3, risk.threat * 0.35);
      if (utility > best) { best = utility; next = hex; }
    }
    value += best * (turn === 0 ? 1 : 0.65);
    actor = { ...actor, position: next };
    if (turn === 0) {
      board = approachForecast(board, actor);
      if (actor.isLeader) value -= (richard(actor) ? 9 : 6) * (leaderDanger(board, actor)?.kill ?? 0);
    }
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
  const late = s.turn >= MAX_TURNS - 2;
  const actor = s.units.find(u => u.id === s.activation?.unitId);
  if (!deploying && !actor) return;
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
        choice.score += transitValue(s, actor, { q, r });
        if (late) choice.score += objectiveTrade(s, actor, { q, r });
        checked++;
      } else if (late && cmd.type === 'selectAction') {
        const action = actor.attackTiles.find(t => t.id === cmd.actionId);
        if (plan.vpLead < 0 && (action?.kind === 'takeItem' || action?.kind === 'investigate')) choice.score += 2;
        if (plan.vpLead > 0 && (action?.kind === 'defend' || action?.kind === 'healWounds') &&
            (actor.isLeader || s.scenarioMarkers.some(m => m.carrierUnitId === actor.id))) choice.score += 2;
      }
    }
  }
}
