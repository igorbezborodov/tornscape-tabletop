import {
  canSeeInState, poisonCloudCenterFor, rushFollowUpTiles, smokeChargeCandidates, type GameState,
} from '../store/gameStore';
import { hasAbility, hasDefenseMask, hasMachineImmunity, hasWalkingArmor, targetMaxRange } from '../lib/abilities';
import { checkActionLegality } from '../lib/actions';
import { attackDistance, reachableAnchors, unitFootprint, unitsAdjacent, footprintsOverlap } from '../lib/footprint';
import { hexKey } from '../lib/hex';
import { movementProfile, footprintHazardContacts, unitInWhirlwind } from '../lib/movementRules';
import { canReceiveStateMarker } from '../lib/stateMarkers';
import { DIE_FACES } from '../lib/dice';
import type { ActionTile, HexCoord, PlayerId, Unit } from '../types/game';
import { attackModifiers, damageLaw, effectHitChance, forecast } from './odds';
import { positionRisk, tradeValue } from './tactics';

const live = (u: Unit) => u.deployed && !u.reserve && !u.isItem && !u.dead && u.hp > 0;
const inReach = (s: GameState, actor: Unit, target: Unit, tile: ActionTile) => {
  const kind = tile.kind === 'rangedAttack' ? 'ranged' : 'melee';
  return !(kind === 'ranged' && target.untargetableByRangedUntilActivation) &&
    attackDistance(actor, target, s.hexsonCenters, kind) <= targetMaxRange(target, tile.range, kind) &&
    (tile.attackWithoutVisibility || canSeeInState(s, actor, target).visible);
};

const fireValue = (s: GameState, gun: Unit) => {
  let best = 0;
  for (const tile of gun.attackTiles) {
    if (tile.kind !== 'rangedAttack' || tile.reaction || !tile.damage ||
        (tile.oneShot && gun.stateMarkers.includes('discharged'))) continue;
    if (!tile.assault && s.units.some(u => live(u) && u.player !== gun.player && unitsAdjacent(gun, u, s.hexsonCenters))) continue;
    for (const target of s.units) {
      if (!live(target) || gun.player === target.player || !inReach(s, gun, target, tile)) continue;
      const law = damageLaw(s, gun, target, tile);
      const { kill, dealt } = forecast(law, target.hp);
      best = Math.max(best, dealt + kill * (target.isLeader ? 6 : 2));
    }
  }
  return best;
};

// Вычитаем потери собственных стрелков. Дым также меняет линии видимости,
// ядовитое облако даёт только переброс, без дополнительного укрытия.
const obscuration = (s: GameState, after: GameState, player: PlayerId, source: string) => {
  let net = 0;
  for (const gun of s.units) {
    if (!live(gun) || gun.activated || gun.id === source || !gun.attackTiles.some(t => t.kind === 'rangedAttack')) continue;
    net += (gun.player === player ? -1 : 1) * (fireValue(s, gun) - fireValue(after, gun));
  }
  return net > 0 ? Math.min(12, net * 1.3) : net;
};

export const smokeValue = (s: GameState, player: PlayerId, position: HexCoord, source: string) => {
  if (s.smokeCharges.some(c => hexKey(c.position) === hexKey(position))) return 0;
  const smoke = { position, id: 'preview', owner: player, createdTurn: s.turn };
  return obscuration(s, { ...s, smokeCharges: [...s.smokeCharges, smoke] }, player, source);
};

export const indirect = (tile: ActionTile) =>
  Boolean(tile.poisonCloud || tile.smokeCharge || tile.entangle || tile.targetNoStepRunUntilTurn);

// Прогноз не должен бросать игровые кубики или открывать окно «Разгула».
const poisonChance = (u: Unit, actor: Unit) => {
  if (u.technique || !canReceiveStateMarker(u, actor.size === 'huge') ||
      hasAbility(u, 'ПРИЗРАЧНЫЙ') || hasMachineImmunity(u) || hasDefenseMask(u)) return 0;
  if (!hasWalkingArmor(u)) return 1;
  const faces = DIE_FACES.defense;
  return faces.filter(face => face === 'blank').length / faces.length;
};

export const effectValue = (s: GameState, actor: Unit, target: Unit, tile: ActionTile): number => {
  if (!inReach(s, actor, target, tile)) return 0;
  const chance = tile.damage ? 1 - (damageLaw(s, actor, target, tile)[0] ?? 1) : effectHitChance(s, actor, target, tile);
  if (!chance) return 0;
  let value = 0;
  if (tile.smokeCharge) {
    const choices = smokeChargeCandidates(s, actor, tile.range);
    if (choices.length) value += Math.max(...choices.map(h => smokeValue(s, actor.player, h, actor.id)));
  }
  if (tile.poisonCloud) {
    const position = poisonCloudCenterFor(s, actor, target);
    const cloud = { position, id: 'preview', owner: actor.player, createdTurn: s.turn, level: tile.poisonCloud };
    for (const u of s.units) {
      if (!live(u) || hasAbility(u, 'ЗАЩИТНАЯ МАСКА') ||
          !unitFootprint(u, s.hexsonCenters).hexsons.some(h => hexKey(h) === hexKey(position))) continue;
      let loss = tradeValue(u, tile.poisonCloud);
      if (u.hp > tile.poisonCloud && !u.stateMarkers.includes('poisoned')) {
        const probability = poisonChance(u, actor);
        if (probability) {
          const marked: Unit = { ...u, stateMarkers: [...u.stateMarkers, 'poisoned'] };
          loss += probability;
          const exploit = s.units.some(a => live(a) && a.player !== u.player && (!a.activated || a.id === actor.id) &&
            a.effects?.length && a.attackTiles.some(t => t.damage &&
              attackModifiers(a, marked, t).attack > attackModifiers(a, u, t).attack));
          if (exploit) loss += 2.25 * probability;
        }
      }
      value += u.player === actor.player ? -loss * (u.isLeader ? 1.6 : 1.1) : loss * (u.activated ? 1.3 : 1);
    }
    value += obscuration(s, { ...s, poisonClouds: [...s.poisonClouds, cloud] }, actor.player, actor.id);
  }
  if (tile.entangle && !target.statuses.includes('entangled')) value += 1 + target.defensePool.agility;
  if ((tile.entangle || tile.targetNoStepRunUntilTurn) && !target.activated &&
      !target.noStepRunUntilTurn && !target.statuses.includes('entangled') && target.canStep !== false) value += 2;
  return chance * value;
};

export const rushAt = (state: GameState, unit: Unit, rush: ActionTile, position: HexCoord) => {
  const actor = { ...unit, position, timeMarkers: unit.timeMarkers - rush.timeCost };
  const board = { ...state, units: state.units.map(u => u.id === unit.id ? actor : u) };
  const enemies = board.units.filter(u => live(u) && u.player !== actor.player);
  const usage = state.activation?.usage;
  let best = 0;
  for (const tile of rushFollowUpTiles(actor, rush)) {
    if (tile.kind !== 'rangedAttack' && tile.kind !== 'meleeAttack') continue;
    if (usage && !checkActionLegality(actor, tile, usage).allowed) continue;
    if (tile.kind === 'rangedAttack' && !tile.assault &&
        enemies.some(u => unitsAdjacent(actor, u, state.hexsonCenters))) continue;
    for (const target of enemies) {
      if (!inReach(board, actor, target, tile)) continue;
      const direct = tile.damage ? damageLaw(board, actor, target, tile)
        .reduce((sum, p, d) => sum + p * tradeValue(target, d), 0) : 0;
      best = Math.max(best, direct + (indirect(tile) ? effectValue(board, actor, target, tile) : 0));
    }
  }
  if (best > 0 && actor.isLeader && actor.faction === 'keld') {
    // Келлантра сравнивает урон рывка с риском остаться без поддержки.
    const risk = positionRisk(board, actor.player, actor, position);
    const help = board.units.some(u => live(u) && u.player === actor.player && u.id !== actor.id &&
      !u.activated && enemies.some(e => unitsAdjacent(actor, e, state.hexsonCenters) &&
        u.attackTiles.some(a => !a.reaction && (a.kind === 'meleeAttack' || a.kind === 'rangedAttack') &&
          inReach(board, u, e, a))));
    return Math.max(0, best - (risk.lethal * 6 + Math.min(2, risk.threat / actor.hp)) * (help ? 0.4 : 1));
  }
  return best;
};

export const rushScore = (state: GameState, unit: Unit, rush: ActionTile) => {
  const path = movementProfile(state, unit);
  const range = rush.range - (state.activation?.usage.rotationCost ?? 0);
  const cells = reachableAnchors(unit.position, range, path.step, path.isAnchor, path.canPass, path.canStop);
  const occupied = state.units.filter(u => live(u) && u !== unit).map(u => unitFootprint(u, state.hexsonCenters));
  let best = 0;
  for (const position of cells) {
    const moved = { ...unit, position };
    const fp = unitFootprint(moved, state.hexsonCenters);
    if (occupied.some(o => footprintsOverlap(o, fp)) || unitInWhirlwind(state, moved) ||
        footprintHazardContacts(state, moved, position).length) continue;
    best = Math.max(best, rushAt(state, unit, rush, position));
  }
  return best > 0 ? 5 + Math.min(9, best * 1.5) : 0.25;
};
