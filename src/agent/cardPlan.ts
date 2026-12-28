import { godCardVictim, godCardAttackContextFor, godCardCost, godCardDomainCost, godCardTargetCandidates, type GameState } from '../store/gameStore';
import { SIMPLE_GOD_CARD_EFFECTS } from '../lib/godCardEffects';
import { footprintTouchesHexes, regionAttackHexes, unitDistance, unitFootprint } from '../lib/footprint';
import { hexKey, hexsonOf } from '../lib/hex';
import type { DomainSlug, GodCardInput, PlayerId, Unit } from '../types/game';
import { cardDamageLaw, combineDamage, forecast } from './odds';
import { chainLightningScore } from './chainLightning';
import { finishValue, tradeValue } from './tactics';

const protective = new Set(['will_of_light', 'strengthen_the_armor', 'shield_of_faith', 'shield_of_fire', 'agility', 'unlife']);
export const canFund = (state: GameState, player: PlayerId, cards: GodCardInput[]) => {
  const available = { ...state.faithByDomain[player] };
  for (const card of cards) {
    for (const [key, cost] of Object.entries(godCardDomainCost(card))) {
      const domain = key as DomainSlug;
      available[domain] -= cost;
      if (available[domain] < 0) return false;
    }
  }
  return true;
};

const strike = (slug: string) => {
  const op = SIMPLE_GOD_CARD_EFFECTS[slug]?.find(item => item.op === 'godAttack');
  return op?.op === 'godAttack' ? { ...op.action, id: slug + '-attack' } : undefined;
};

export const cardTargetValue = (state: GameState, player: PlayerId, slug: string, target: Unit) => {
  if (slug === 'chain_lightning') return chainLightningScore(state, player, target.id, 0);
  const tile = strike(slug);
  if (!tile || slug === 'lightning') return undefined;
  const live = state.units.filter(u => u.deployed && !u.reserve && !u.dead && u.hp > 0 && !u.isItem);
  const source = live.filter(u => u.player === player).sort((a, b) =>
    unitDistance(a, target, state.hexsonCenters) - unitDistance(b, target, state.hexsonCenters))[0];
  const region = regionAttackHexes(target, source, state.hexsonCenters);
  const center = hexKey(hexsonOf(target.position, state.hexsonCenters));
  const affected = live.filter(u => u.id === target.id || tile.area === 'field' ||
    (tile.area === 'area' && hexKey(hexsonOf(u.position, state.hexsonCenters)) === center) ||
    (tile.area === 'region' && footprintTouchesHexes(unitFootprint(u, state.hexsonCenters), region)));
  const lawFor = (victim: Unit, action: typeof tile) => {
    const ctx = godCardAttackContextFor(state, victim, action);
    const defensePool = ctx.defender?.defensePool ?? victim.defensePool;
    return cardDamageLaw({ ...victim, defensePool }, action, defensePool.defense + (ctx.defenseBonus ?? 0));
  };
  let score = 0;
  if (state.scenario === 'rescue' && tile.area) {
    for (const m of state.scenarioMarkers) {
      if (m.kind !== 'prisoner' || !m.hp || m.hp < 0) continue;
      const inZone = tile.area === 'field' || (tile.area === 'area'
        ? hexKey(hexsonOf(m.position, state.hexsonCenters)) === center
        : region.some(h => hexKey(h) === hexKey(m.position)));
      if (!inZone) continue;
      const victim = godCardVictim(state, 'marker-unit-' + m.id, player);
      if (!victim) continue;
      const risk = forecast(cardDamageLaw(victim, tile, m.defense ?? 1), m.hp);
      score -= 8 + 30 * risk.kill + 4 * risk.dealt;
    }
  }
  for (const u of affected) {
    const law = lawFor(u, tile);
    const value = law.reduce((sum, p, damage) => sum + p * (tradeValue(u, damage) +
      (damage >= u.hp ? finishValue(state, u) : 0)), 0);
    score += u.player === player ? -value : value;
  }
  // Вероятность добивания следующей картой в будущем окне. Не считаем
  // уже смертельный удар дважды и не читаем скрытые карты соперника.
  const hand = state.godHand[player];
  const index = hand.findIndex(c => c.slug === slug);
  if (index >= 0 && target.player !== player) {
    const first = lawFor(target, tile);
    let combo = 0;
    for (const [i, card] of hand.entries()) {
      if (i === index || !canFund(state, player, [hand[index]!, card])) continue;
      const next = strike(card.slug);
      if (!next || next.area || next.chain || !godCardTargetCandidates(state, card, player).some(u => u.id === target.id)) continue;
      const second = lawFor(target, next);
      const extra = forecast(combineDamage(first, second), target.hp).kill -
        Math.max(forecast(first, target.hp).kill, forecast(second, target.hp).kill);
      combo = Math.max(combo, extra * tradeValue(target, target.hp) * 0.45);
    }
    score += combo;
  }
  return score;
};

export const cardPlanScore = (state: GameState, player: PlayerId, slug: string, base: number) => {
  const card = state.godHand[player].find(c => c.slug === slug);
  if (!card || protective.has(slug) || state.pendingAttackStage || state.godStack.length) return base;
  let value = base;
  if (strike(slug) && slug !== 'lightning') {
    const targets = slug === 'fire_rain' ? state.units.filter(u => u.player !== player && u.deployed && !u.dead && !u.isItem).slice(0, 1)
      : godCardTargetCandidates(state, card, player);
    if (targets.length) value = Math.max(...targets.map(u => cardTargetValue(state, player, slug, u) ?? base));
  }
  const foe = player === 'player1' ? 'player2' : 'player1';
  const cost = godCardCost(card);
  if (cost && card.limit !== 1 && state.faithByDomain[foe].noktiis >= cost && state.godHand[foe].length) value *= 0.9;
  const reserve = state.godHand[player].some(c => protective.has(c.slug) &&
    canFund(state, player, [c]) && !canFund(state, player, [card, c]));
  if (reserve && state.units.some(u => u.player !== player && u.deployed && !u.dead && !u.activated)) {
    value -= 1.25;
  }
  return value;
};
