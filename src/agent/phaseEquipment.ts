/**
 * Снаряжение с отдельным окном использования в конкретной фазе.
 *
 * Здесь нет самих правил: магазин уже умеет сбрасывать предметы. Модуль
 * подсказывает раннеру, когда предмет стоит сбросить, и оценивает варианты
 * выбора цели для эвристики.
 */
import type { GameState } from '../store/gameStore';
import type { AgentPrompt } from './types';
import type { HexCoord, PlayerId, Unit, Whirlwind } from '../types/game';
import {
  hexDistance,
  hexKey,
  hexesOfHexson,
  hexsonDistance,
  hexsonOf,
} from '../lib/hex';
import { attackDistance, unitDistance } from '../lib/footprint';
import { threatAt } from './tactics';

export type PhaseEquipmentSlug =
  | 'portal_stone'
  | 'wild_force_pendant'
  | 'stasis_pendant'
  | 'planned_ambush'
  | 'inevitable_merger';

export type PhaseEquipmentRecommendation = {
  unit: Unit;
  slug: PhaseEquipmentSlug;
  score: number;
  rationale: string;
};

type CanUsePlayer = (player: PlayerId) => boolean;

const alive = (unit: Unit): boolean =>
  unit.hp > 0 && !unit.dead && !unit.isItem;

const deployed = (unit: Unit): boolean =>
  alive(unit) && unit.deployed && !unit.reserve;

const hasItem = (unit: Unit, slug: string): boolean =>
  (unit.equipment ?? []).some(item => item.slug === slug && !item.discarded);

const isRanged = (unit: Unit): boolean =>
  (unit.attackTiles ?? []).some(tile => tile.kind === 'rangedAttack');

const isMelee = (unit: Unit): boolean =>
  (unit.attackTiles ?? []).some(tile => tile.kind === 'meleeAttack');

const isInvestigator = (unit: Unit): boolean =>
  [...(unit.attackTiles ?? []), ...(unit.specialAttackTiles ?? [])].some(
    tile => tile.kind === 'investigate' || /ИССЛЕДОВАТЬ/i.test(tile.name),
  );

/** Насколько позиция подходит миниатюре с учётом её роли. */
const positionUtility = (
  state: GameState,
  unit: Unit,
  hex: HexCoord,
): number => {
  const enemies = state.units.filter(
    other => other.player !== unit.player && deployed(other),
  );
  const desired = isRanged(unit) ? 3 : isMelee(unit) ? 1 : 2;
  const enemyDistance = enemies.length
    ? Math.min(
        ...enemies.map(enemy => {
          const hypothetical = { ...unit, position: hex };
          return isRanged(unit)
            ? attackDistance(enemy, hypothetical, state.hexsonCenters, 'ranged')
            : unitDistance(enemy, hypothetical, state.hexsonCenters);
        }),
      )
    : 6;
  const markerDistance = state.scenarioMarkers.length
    ? Math.min(
        ...state.scenarioMarkers.map(marker => hexDistance(hex, marker.position)),
      )
    : 0;
  const terrain = state.terrain.get(hexKey(hex))?.type;
  const coverBonus = terrain === 'ruins' || terrain === 'etherCrystals' ? 0.5 : 0;
  const hazardPenalty =
    terrain === 'flame' ||
    terrain === 'swamp' ||
    terrain === 'quicksand' ||
    terrain === 'deepWater'
      ? 1.8
      : 0;
  const whirlwindBonus =
    isInvestigator(unit) && state.whirlwinds.length > 0
      ? Math.max(
          ...state.whirlwinds.map(whirlwind =>
            hexsonDistance(
              hexsonOf(hex, state.hexsonCenters),
              whirlwind.position,
            ) === 0
              ? -1.2
              : hexsonDistance(
                    hexsonOf(hex, state.hexsonCenters),
                    whirlwind.position,
                  ) <= 2
                ? 0.8
                : 0,
          ),
        )
      : 0;
  return (
    -Math.abs(enemyDistance - desired) * 1.7 -
    markerDistance * 1.1 +
    coverBonus -
    hazardPenalty +
    whirlwindBonus -
    threatAt(state, unit.player, unit, hex) * 1.2
  );
};

const combatWeight = (state: GameState, unit: Unit): number =>
  1.1 +
  Math.max(0, unit.points ?? 10) / 80 +
  (unit.isLeader ? 0.7 : 0) +
  (state.scenarioMarkers.some(marker => marker.carrierUnitId === unit.id)
    ? 0.9
    : 0);

const portalPartners = (state: GameState, bearer: Unit): Unit[] =>
  state.units.filter(
    partner =>
      partner.player === bearer.player &&
      partner.id !== bearer.id &&
      deployed(partner) &&
      (/Абгорр/i.test(partner.name) || /Чазз/i.test(partner.name)),
  );

/** Выгода обмена носителя с конкретным Абгорром/Чаззом. */
export const portalPartnerScore = (
  state: GameState,
  bearer: Unit,
  partner: Unit,
): number => {
  if (
    partner.player !== bearer.player ||
    partner.id === bearer.id ||
    !deployed(partner)
  ) {
    return Number.NEGATIVE_INFINITY;
  }
  const before =
    positionUtility(state, bearer, bearer.position) +
    positionUtility(state, partner, partner.position);
  const after =
    positionUtility(state, bearer, partner.position) +
    positionUtility(state, partner, bearer.position);
  return after - before;
};

const bestPortalPartner = (
  state: GameState,
  bearer: Unit,
): { partner: Unit; score: number } | null => {
  const partners = portalPartners(state, bearer);
  if (partners.length === 0) return null;
  const ranked = partners
    .map(partner => ({
      partner,
      score: portalPartnerScore(state, bearer, partner),
    }))
    .sort((a, b) => b.score - a.score);
  return ranked[0] ?? null;
};

type CoverElement = {
  /** Ключ, который магазин показывает в окне выбора. */
  optionId: string;
  center: HexCoord;
  type: 'ruins' | 'etherCrystals';
  hexes: HexCoord[];
};

const coverElementAt = (
  state: GameState,
  key: string,
): CoverElement | null => {
  const [q, r] = key.split(',').map(Number);
  if (!Number.isFinite(q) || !Number.isFinite(r)) return null;
  const cell = state.terrain.get(key);
  if (!cell || (cell.type !== 'ruins' && cell.type !== 'etherCrystals')) {
    return null;
  }
  const center = hexsonOf({ q, r }, state.hexsonCenters);
  const hexes = hexesOfHexson(center).filter(
    hex => state.terrain.get(hexKey(hex))?.type === cell.type,
  );
  return {
    optionId: key,
    center,
    type: cell.type,
    hexes: hexes.length > 0 ? hexes : [{ q: q!, r: r! }],
  };
};

const coverElements = (state: GameState): CoverElement[] => {
  const seen = new Set<string>();
  const result: CoverElement[] = [];
  for (const key of state.terrain.keys()) {
    const element = coverElementAt(state, key);
    if (!element || seen.has(hexKey(element.center))) continue;
    seen.add(hexKey(element.center));
    result.push(element);
  }
  return result;
};

/** Урон/выгода от уничтожения одного Объёмного Ландшафта. */
export const wildForceOptionScore = (
  state: GameState,
  bearer: Unit,
  optionId: string,
): number => {
  const element = coverElementAt(state, optionId);
  if (!element) return Number.NEGATIVE_INFINITY;
  let score = 0;
  let enemies = 0;
  let friendlyHits = 0;
  for (const target of state.units) {
    if (
      target.id === bearer.id ||
      !deployed(target)
    ) {
      continue;
    }
    const hit = element.hexes.some(
      hex => hexDistance(target.position, hex) <= 1,
    );
    if (!hit) continue;
    const weight = combatWeight(state, target);
    if (target.player === bearer.player) {
      friendlyHits += 1;
    } else {
      enemies += 1;
      score += weight;
      if (target.hp <= 1) score += 2.2;
    }
  }
  // Бот не бьёт своих: выбираем другой ландшафт или сохраняем кулон.
  if (friendlyHits > 0) return Number.NEGATIVE_INFINITY;
  if (enemies === 0) return score - 3;
  // Уничтожение укрытия помогает стрелкам и мешает обороняющемуся врагу.
  const enemyInside = state.units.filter(
    unit =>
      unit.player !== bearer.player &&
      deployed(unit) &&
      element.hexes.some(hex => hexKey(unit.position) === hexKey(hex)),
  ).length;
  return score + enemyInside * 0.8;
};

const bestWildForceElement = (
  state: GameState,
  bearer: Unit,
): { element: CoverElement; score: number } | null => {
  const ranked = coverElements(state)
    .map(element => ({
      element,
      score: wildForceOptionScore(state, bearer, element.optionId),
    }))
    .sort((a, b) => b.score - a.score);
  return ranked[0] ?? null;
};

/** Насколько важно остановить конкретный Вихрь в Фазе V. */
export const stasisWhirlwindScore = (
  state: GameState,
  bearer: Unit,
  whirlwindId: string,
): number => {
  const whirlwind = state.whirlwinds.find(item => item.id === whirlwindId);
  if (!whirlwind || whirlwind.skipNextMove) return Number.NEGATIVE_INFINITY;
  if (
    state.whirlwindMovement &&
    !state.whirlwindMovement.remainingIds.includes(whirlwind.id)
  ) {
    return Number.NEGATIVE_INFINITY;
  }
  if (
    hexsonDistance(
      hexsonOf(bearer.position, state.hexsonCenters),
      whirlwind.position,
    ) > 1
  ) {
    return Number.NEGATIVE_INFINITY;
  }
  if (!whirlwind.isMaelstrom) {
    // Обычный Вихрь при движении не атакует; тратить кулон на него рано.
    return 0.5;
  }
  let alliedRisk = 0;
  let enemyRisk = 0;
  for (const unit of state.units) {
    if (!deployed(unit)) continue;
    const distance = hexsonDistance(
      hexsonOf(unit.position, state.hexsonCenters),
      whirlwind.position,
    );
    if (distance > 2) continue;
    const risk =
      (unit.hp <= 3 ? 2 : 1) +
      Math.max(0, unit.points ?? 10) / 100 +
      (unit.isLeader ? 0.6 : 0);
    if (unit.player === bearer.player) alliedRisk += risk;
    else enemyRisk += risk;
  }
  return 3 + alliedRisk - enemyRisk * 0.55;
};

const bestStasisWhirlwind = (
  state: GameState,
  bearer: Unit,
): { whirlwind: Whirlwind; score: number } | null => {
  const ranked = state.whirlwinds
    .map(whirlwind => ({
      whirlwind,
      score: stasisWhirlwindScore(state, bearer, whirlwind.id),
    }))
    .filter(item => Number.isFinite(item.score))
    .sort((a, b) => b.score - a.score);
  return ranked[0] ?? null;
};

const eligible = (
  unit: Unit,
  slug: PhaseEquipmentSlug,
  canUsePlayer: CanUsePlayer,
): boolean =>
  canUsePlayer(unit.player) && deployed(unit) && hasItem(unit, slug);

/**
 * Что из фазового снаряжения стоит применить в текущем окне.
 *
 * `actionSelect` — портальный камень или кулон дикой силы активной миниатюры.
 * `initiativeAdvance` — спланированная засада проигравшего инициативу.
 * `startOfTurn` — неизбежное слияние в начале третьего Хода.
 * `whirlwindMovement` — кулон стасиса перед движением Вихрей.
 */
export const recommendedPhaseEquipment = (
  state: GameState,
  prompt: AgentPrompt,
  canUsePlayer: CanUsePlayer,
): PhaseEquipmentRecommendation | null => {
  if (state.matchFinished) return null;

  if (
    state.phase === 'initiative' &&
    prompt.kind === 'initiativeAdvance' &&
    state.initiativeWinner
  ) {
    const candidates = state.units
      .filter(
        unit =>
          eligible(unit, 'planned_ambush', canUsePlayer) &&
          unit.flankEntryTurn === state.turn - 1 &&
          unit.player !== state.initiativeWinner,
      )
      .map(unit => ({
        unit,
        score: 8 + combatWeight(state, unit),
      }))
      .sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (best) {
      return {
        unit: best.unit,
        slug: 'planned_ambush',
        score: best.score,
        rationale: `«Спланированная Засада»: «${best.unit.name}» выходил с фланга в прошлом Ходу — перебрасываем проигранную инициативу.`,
      };
    }
  }

  if (
    state.phase === 'endOfTurn' &&
    prompt.kind === 'endOfTurn' &&
    state.turn === 2
  ) {
    const candidates = state.units
      .filter(unit => eligible(unit, 'inevitable_merger', canUsePlayer))
      .sort(
        (a, b) => combatWeight(state, b) - combatWeight(state, a),
      );
    const bearer = candidates[0];
    if (bearer) {
      return {
        unit: bearer,
        slug: 'inevitable_merger',
        score: 30,
        rationale: `«Неизбежное Слияние»: в конце второго Хода «${bearer.name}» превращается в Валафара.`,
      };
    }
  }

  if (
    state.phase === 'whirlwindMovement' &&
    prompt.kind === 'whirlwindMovement' &&
    (prompt.payload?.stage === 'start' || prompt.payload?.stage === 'select')
  ) {
    const recommendations = state.units
      .filter(unit => eligible(unit, 'stasis_pendant', canUsePlayer))
      .flatMap(unit => {
        const best = bestStasisWhirlwind(state, unit);
        return best ? [{ unit, ...best }] : [];
      })
      .filter(item => item.score >= 2.6)
      .sort((a, b) => b.score - a.score);
    const best = recommendations[0];
    if (best) {
      return {
        unit: best.unit,
        slug: 'stasis_pendant',
        score: best.score,
        rationale: `«Кулон Эфирного Стасиса»: Вихрь ${best.whirlwind.position.q},${best.whirlwind.position.r} угрожает союзникам — остановим его.`,
      };
    }
  }

  if (state.phase === 'activation' && prompt.kind === 'actionSelect') {
    const active = state.units.find(unit => unit.id === state.activation?.unitId);
    if (!active || !deployed(active) || active.hp <= 0) return null;
    const candidates: PhaseEquipmentRecommendation[] = [];

    if (
      eligible(active, 'portal_stone', canUsePlayer) &&
      // Правила 1.13: камень сбрасывается в начале активации носителя.
      (state.activation?.usage.actionIds.length ?? 0) === 0
    ) {
      const best = bestPortalPartner(state, active);
      if (best && best.score >= 1.4) {
        candidates.push({
          unit: active,
          slug: 'portal_stone',
          score: best.score + 2,
          rationale: `«Портальный камень»: «${active.name}» и «${best.partner.name}» выгоднее поменяются местами.`,
        });
      }
    }

    if (eligible(active, 'wild_force_pendant', canUsePlayer)) {
      const best = bestWildForceElement(state, active);
      if (best && best.score >= 1.2) {
        candidates.push({
          unit: active,
          slug: 'wild_force_pendant',
          score: best.score,
          rationale: `«Кулон Дикой Силы»: уничтожим ландшафт ${best.element.optionId}, не задевая союзников.`,
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates[0] ?? null;
  }

  return null;
};
