import { SCENARIOS } from '../lib/scenarios';
import { scoreForecast } from './scoreForecast';
import { MAX_TURNS, suddenAttackPlan, godCardVictim, godCardAttackContextFor, godCardCost, godCardDomainCost, godCardTargetCandidates, type GameState } from '../store/gameStore';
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

// Оцениваем последствия устранения выбранной фигуры при текущем положении
// остальных. Предметы и лидер ценны даже до ближайшего подсчёта ПО.
function stakes(state: GameState, target: Unit) {
  const carrier = state.scenarioMarkers.some(m => m.carrierUnitId === target.id);
  const foe = target.player === 'player1' ? 'player2' : 'player1';
  const base = scoreForecast(state).next;
  const lost = scoreForecast({ ...state,
    units: state.units.map(u => u.id === target.id ? { ...u, dead: true, hp: 0 } : u),
    stats: { ...state.stats, [target.player]: { ...state.stats[target.player],
      leaderAlive: state.stats[target.player].leaderAlive && !target.isLeader },
      [foe]: { ...state.stats[foe], lossesPoints: state.stats[foe].lossesPoints + target.points } },
  }).next;
  const swing = base[target.player] - base[foe] - lost[target.player] + lost[foe];
  return (carrier ? 3 : 0) + (target.isLeader ? 3 : 0) + Math.max(0, Math.min(5, swing * 2));
}

// Считаем общий дефицит по цветам: одна единица Веры не может оплатить
// две карты. Предполагаем только имеющиеся ресурсы и ближайшие активации.
export function conversionPriority(state: GameState, player: PlayerId, card: GodCardInput,
  spend: number, priority: number) {
  const stock = state.crystals[player];
  if (spend > stock) return 0;
  const foe = player === 'player1' ? 'player2' : 'player1';
  const loss = Math.max(0, resourceSwing(state, player, godCardCost(card), spend));
  const ready = state.units.filter(u => u.deployed && !u.dead && !u.reserve && !u.isItem && !u.activated);
  const threats = ready.filter(u => u.player === foe);
  const targets = state.units.filter(u => u.player === player && u.deployed && !u.dead && !u.isItem);
  const emergency = card.slug === 'denial' && state.godStack.length > 0 ||
    protective.has(card.slug) && !!state.activation && state.activation.owner === foe;
  if (emergency) return priority;
  // Запас нужен для следующего окна защиты. В конце партии он ценен
  // только при потере сценарных очков или наличии лучшей карты.
  if (stock === spend && priority < 9 && state.turn < MAX_TURNS) return 0;
  const active = ready.filter(u => u.player === player);
  const cost = godCardDomainCost(card);
  let reserve = 0, combination = 0;
  if (ready.length && state.phase !== 'endOfTurn') {
    for (const next of state.godHand[player]) {
      if (next === card) continue;
      const defense = protective.has(next.slug) && threats.length > 0;
      const heal = ['healing', 'recovery', 'wave_of_life'].includes(next.slug) &&
        targets.some(u => u.hp < u.maxHp && (u.isLeader || u.hp <= u.maxHp / 2));
      const offense = active.length > 0 && (strike(next.slug) || ['accuracy','luck','chain_lightning'].includes(next.slug));
      if (!defense && !heal && !offense) continue;
      const future = godCardDomainCost(next);
      let need = 0, shared = 0;
      for (const d of Object.keys(future) as DomainSlug[]) {
        const free = state.faithByDomain[player][d] ?? 0;
        need += Math.max(0, future[d]! - free);
        shared += Math.max(0, future[d]! - Math.max(0, free - (cost[d] ?? 0)));
      }
      if (need > stock) continue;
      const importance = defense || heal ? 4 : 2;
      if (shared > stock - spend) reserve = Math.max(reserve, importance);
      else if (ready.length >= 2) combination = Math.max(combination, importance / 4);
    }
  }
  const penalty = paymentRisk(state, player, loss, priority);
  return priority + combination - penalty - reserve - Math.max(0, spend - 1) - (stock === spend && priority < 9 ? 2 : 0);
}

export function faithReserve(state: GameState, player: PlayerId, card: GodCardInput) {
  if (state.turn >= MAX_TURNS && state.phase === 'endOfTurn') return 0;
  const leader = state.units.find(u => u.player === player && u.isLeader && u.deployed && !u.dead && u.hp > 0);
  const enemies = state.units.filter(u => u.player !== player && u.deployed && !u.dead && !u.activated && !u.isItem);
  if (!enemies.length || protective.has(card.slug)) return 0;
  const reserve = state.godHand[player].some(c => c !== card && protective.has(c.slug) &&
    canFund(state, player, [c]) && !canFund(state, player, [card, c]));
  if (!reserve) return 0;
  if (leader && enemies.some(e => e.attackTiles.some(a => !a.reaction &&
    (a.kind === 'rangedAttack' || a.kind === 'meleeAttack') &&
    unitDistance(e, leader, state.hexsonCenters) <= a.range + e.movement))) {
    return leader.hp <= leader.maxHp / 2 ? 4 : 2;
  }
  return 1.25;
}

export const cardTargetValue = (state: GameState, player: PlayerId, slug: string, target: Unit) => {
  if (slug === 'sudden_attack') return suddenAttackPlan(state, target)?.value ?? -5;
  if (slug === 'strike_from_the_shadows') return target.reserve ? 2 + target.points / 20 : -5;
  if (slug === 'blindness') {
    const guns = target.attackTiles.filter(a => a.kind === 'rangedAttack' && !a.reaction && a.range > 1);
    const exposed = state.units.filter(u => u.player === player && u.deployed && !u.dead && !u.isItem &&
      guns.some(a => a.range === unitDistance(target, u, state.hexsonCenters)));
    return exposed.length ? 2 + Math.max(...exposed.map(u => stakes(state, u))) : -1;
  }
  if (slug === 'return' || slug === 'restlessness') return 2 + target.points / 20;
  if (slug === 'champion_of_death') return target.isLeader || target.hp > 3 ? -5 : 3;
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
    const priority = forecast(law, u.hp).kill;
    const worth = value + (priority > 0 ? priority * stakes(state, u) : 0);
    score += u.player === player ? -worth : worth;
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
  if (!card) return base;
  const stage = state.pendingAttackStage;
  if (slug === 'counterattack' && stage) {
    const successes = (stage.defenseDice ?? []).filter(d => d.face === 'success').length;
    return successes && stage.ctx.kind === 'melee' ? 2 + successes : -1;
  }
  if (protective.has(slug) || stage || state.godStack.length) return base;
  let value = base;
  if ((strike(slug) && slug !== 'lightning') || ['blindness', 'sudden_attack', 'strike_from_the_shadows',
      'champion_of_death'].includes(slug)) {
    const targets = slug === 'fire_rain' ? state.units.filter(u => u.player !== player && u.deployed && !u.dead && !u.isItem).slice(0, 1)
      : godCardTargetCandidates(state, card, player);
    if (targets.length) value = Math.max(...targets.map(u => cardTargetValue(state, player, slug, u) ?? base));
  }
  const foe = player === 'player1' ? 'player2' : 'player1';
  const cost = godCardCost(card);
  if (cost && card.limit !== 1 && state.faithByDomain[foe].noktiis >= cost && state.godHand[foe].length) value *= 0.9;
  return value - faithReserve(state, player, card) - resourcePenalty(state, player, card, value);
};

// Сравниваем разницу ПО до обмена и после оплаты карты. Обмен
// даёт одну Веру за кристалл, оплата уменьшает общий запас Веры.
export function resourceSwing(state: GameState, player: PlayerId, cost: number, exchange = 0) {
  const foe = player === 'player1' ? 'player2' : 'player1';
  const pool = (p: PlayerId) => ({
    ...state.stats[p], crystals: state.crystals[p], faithMarkers: state.faithMarkers[p],
    faithEtherMarkers: state.crystals[p] + state.faithMarkers[p],
  });
  const own = pool(player), enemy = pool(foe);
  const after = { ...own, crystals: own.crystals - exchange,
    faithMarkers: own.faithMarkers + exchange - cost, faithEtherMarkers: own.faithEtherMarkers - cost,
    godCardsPlayed: own.godCardsPlayed + 1 };
  const vp = SCENARIOS[state.scenario].vp;
  return vp(own, enemy) - vp(enemy, own) - vp(after, enemy) + vp(enemy, after);
}

// Прогноз потери ПО важнее в конце игры. Не обесцениваем помощь
// союзнику, если оплата не меняет исход при удержании позиций.
export function paymentRisk(state: GameState, player: PlayerId, loss: number, benefit: number) {
  if (loss <= 0 || state.turn < MAX_TURNS - 1) return 0;
  const score = scoreForecast(state).next;
  const lead = score[player] - score[player === 'player1' ? 'player2' : 'player1'];
  if (lead < 0 || lead > loss) return 0;
  const weight = state.turn === MAX_TURNS ? 3 : 1.25;
  return Math.max(0, weight * loss - Math.max(0, benefit - 3) * 0.6);
}

export function resourcePenalty(state: GameState, player: PlayerId, card: GodCardInput, benefit: number) {
  if (state.pendingAttackStage || state.godStack.length || state.turn < MAX_TURNS - 1) return 0;
  return paymentRisk(state, player, resourceSwing(state, player, godCardCost(card)), benefit);
}
