import type { HexCoord, PlayerId, RosterUnitInput, Unit } from '../types/game';
import { compileAbilityEffects } from './abilities';
import { parseUnitProperties } from './effects';

/**
 * Создаёт Миниатюру из записи ростера.
 *
 * Шаг 3 «Расстановка»: миниатюра создаётся не выставленной (`deployed: false`)
 * и не в Резерве — игрок сам решает, куда её поставить.
 * Позиция по умолчанию — центр поля; она заменяется при выставлении.
 */
export const unitFromRoster = (
  template: RosterUnitInput,
  player: PlayerId,
  position: HexCoord,
  index: number,
): Unit => ({
  id: `${player === 'player1' ? 'p1' : 'p2'}-${template.id}-${index}`,
  name: template.name,
  player,
  faction: template.factionSlug ?? 'unknown',
  imageUrl: template.imageUrl ?? null,
  cardImageUrl: template.cardImageUrl ?? null,
  cardBackImageUrl: template.cardBackImageUrl ?? null,
  position,
  orientation: 0,
  keywords: template.keywords ?? [],
  abilities: template.abilities ?? [],
  effects: compileAbilityEffects(template.abilities),
  properties: parseUnitProperties([
    ...(template.keywords ?? []),
    ...(template.abilities ?? []).map(ability => ability.name),
  ]),
  equipment: template.equipment ?? [],
  equipmentBonuses: template.equipmentBonuses,
  size: template.size,
  hp: template.maxHp,
  maxHp: template.maxHp,
  movement: template.movement,
  runMovement: template.runMovement ?? template.movement * 2,
  canStep: template.canStep ?? true,
  canRun: template.canRun ?? true,
  defensePool: template.defensePool,
  technique: template.technique,
  defenseArcs: template.defenseArcs,
  attackTiles: template.attackTiles,
  specialAttackTiles: template.specialAttackTiles ?? [],
  cardActions: template.cardActions ?? false,
  canInvestigate: template.canInvestigate ?? true,
  canTakeItem: template.canTakeItem ?? true,
  isLeader: template.isLeader ?? false,
  isItem:
    (template.keywords ?? []).some(keyword => /^Предмет$/i.test(keyword)) ||
    (template.abilities ?? []).some(ability =>
      /ПОХОДНОЕ СНАРЯЖЕНИЕ/i.test(ability.name),
    ),
  boundToUnitId: null,
  ...(template.linkGroupId
    ? {
        linkGroupId: `${player}:${template.linkGroupId}`,
        linkRole: template.linkRole,
      }
    : {}),
  ...(template.compositeGroupId
    ? {
        compositeGroupId: `${player}:${template.compositeGroupId}`,
        compositeRole: template.compositeRole,
      }
    : {}),
  ...(template.coActivationGroupId
    ? { coActivationGroupId: `${player}:${template.coActivationGroupId}` }
    : {}),
  points: template.points,
  domain: template.domain,
  faithDomains: template.faithDomains ?? [],
  timeMarkers: 0,
  activated: false,
  reactivations: 0,
  stateMarkers: [],
  statuses: template.equipmentBonuses?.startRampage ? ['rampage'] : [],
  concentration: 0,
  defenseBonus: 0,
  defenseAgilityBonus: 0,
  slowPenalty: 0,
  noStepRunUntilActivation: false,
  freeAttacksUsed: [],
  dead: false,
  deployed: false,
  reserve: false,
});

/** Миниатюры, реально находящиеся на поле (выставлены и живы). */
export const deployedUnits = (units: Unit[]): Unit[] =>
  units.filter(
    unit => unit.deployed && !unit.underground && !unit.dead && unit.hp > 0,
  );
