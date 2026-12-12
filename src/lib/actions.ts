/**
 * Плитки Действий и проверки их легальности.
 *
 * Глава «Структура игры → Действия» перечисляет стандартные Действия:
 *  - Шаг            — 1 Маркер Времени, движение на дистанцию «Шага»;
 *  - Бег            — 2 Маркера Времени, движение на дистанцию «Бега», но
 *                     запрещён при Статусе «Разгул»;
 *  - Концентрация   — 1 Маркер Времени, +1 Кубик Атаки к следующему Действию;
 *  - Защита         — Реакция, +2 Кубика Защиты до конца Активации;
 *  - Исследовать    — 1 Маркер Времени, сбор Кристаллов Эфира и Маркеров;
 *  - Взять предмет  — 1 Маркер Времени, подбор Маркера Сценария;
 *  - Перевязать раны— 2 Маркера Времени, снятие Маркера «Кровотечение».
 *
 * Ко всем Действиям применяются общие ограничения Активации (глава
 * «Активация Миниатюр → Маркеры Времени»):
 *  - при Активации выдаётся 2 Маркера Времени, накопить можно не более 3;
 *  - нельзя повторять одно и то же Действие в одной Активации;
 *  - можно совершить не более одной Атаки за Активацию;
 *  - Реакции доступны только неактивированной миниатюре и расходуют её
 *    Активацию.
 */

import type { ActionKind, ActionTile, TerrainData, Unit } from '../types/game';
import { hasScenarioArtifact } from './abilities';
import { effectiveMovement, effectiveRunMovement } from './stateMarkers';

/** Действия, которые нельзя повторять даже разными плитками одного вида. */
const SINGLE_USE_KINDS = new Set<ActionKind>([
  'step',
  'run',
  'concentrate',
  'defend',
  'investigate',
  'takeItem',
  'healWounds',
  'burrow',
  'surface',
]);

/** Стандартные Действия, не привязанные к Плиткам конкретной миниатюры. */
export const standardActionsFor = (unit: Unit, terrain?: TerrainData): ActionTile[] => {
  const stepRange = effectiveMovement(unit, terrain);
  const runRange = effectiveRunMovement(unit, terrain);
  const hexLabel = unit.size === 'big' || unit.size === 'huge' ? 'гексон(ов)' : 'гекс(а)';
  const canStep = unit.canStep ?? true;
  const canRun = (unit.canRun ?? true) && unit.scenarioArtifact !== 'cursedHorn';
  const entangled = unit.statuses.includes('entangled');
  const takeItemRange =
    unit.attackTiles.find(tile => tile.kind === 'takeItem')?.range ?? 0;

  return [
    ...(canStep
      ? [{
          id: 'step',
          name: 'Шаг',
          kind: 'step' as const,
          timeCost: 1,
          range: stepRange,
          description: `Перемещение на ${stepRange} ${hexLabel}.`,
        }]
      : []),
    ...(canRun
      ? [{
          id: 'run',
          name: 'Бег',
          kind: 'run' as const,
          timeCost: 2,
          range: runRange,
          description: `Перемещение на ${runRange} ${hexLabel}; стоит 2 Маркера Времени; запрещён при «Разгуле».`,
        }]
      : []),
    ...(entangled
      ? [{
          id: 'untangle',
          name: 'Распутаться',
          kind: 'untangle' as const,
          timeCost: 2,
          range: 0,
          description: 'Снять статус «Опутан».',
        }]
      : []),
    ...(!entangled && takeItemRange > 0
      ? [{
          id: 'untangle-ally',
          name: 'Распутаться',
          kind: 'untangle' as const,
          timeCost: 2,
          range: takeItemRange,
          description: 'Снять статус «Опутан» с союзника в пределах дальности «Взять предмет».',
        }]
      : []),
    {
      id: 'concentrate',
      name: 'Концентрация',
      kind: 'concentrate',
      timeCost: 1,
      range: 0,
      pool: { attack: 1, mastery: 0, agility: 0 },
      description: '+1 Кубик Атаки к следующему Действию; запрещена при «Голоде» и «Ослеплении».',
    },
    {
      id: 'defend',
      name: 'Защита',
      kind: 'defend',
      timeCost: 2,
      range: 0,
      reaction: true,
      description: 'Реакция: +2 Кубика Защиты до конца Активации.',
    },
    {
      id: 'investigate',
      name: 'Исследовать',
      kind: 'investigate',
      timeCost: 1,
      range: 0,
      description: 'Собрать Кристаллы Эфира или Маркер Сценария в своём Гексоне.',
    },
    {
      id: 'takeItem',
      name: 'Взять предмет',
      kind: 'takeItem',
      timeCost: 1,
      range: 0,
      description: 'Подобрать Переносимый Маркер Сценария в своём Гексоне.',
    },
    {
      id: 'healWounds',
      name: 'Перевязать раны',
      kind: 'healWounds',
      timeCost: 2,
      range: 0,
      description: 'Снять Маркер «Кровотечение».',
    },
  ];
};

/**
 * Полный список доступных Плиток Действий миниатюры.
 * Если карта уже печатает стандартное действие (Концентрация, Защита,
 * Исследовать, Взять предмет), используем карточную плитку, а не
 * сгенерированную заглушку. У машин и других карт без стандартных
 * действий не добавляем то, чего на карте нет; Шаг/Бег и Перевязка
 * остаются универсальными.
 */
export const actionsFor = (unit: Unit, terrain?: TerrainData): ActionTile[] => {
  const discardedEquipment = new Set(
    (unit.equipment ?? [])
      .filter(item => item.discarded)
      .map(item => item.slug),
  );
  const activeCardTiles = unit.attackTiles.filter(
    tile =>
      !tile.id.startsWith('equip:') ||
      !discardedEquipment.has(tile.id.slice('equip:'.length)),
  );
  const cardKinds = new Set(activeCardTiles.map(tile => tile.kind));
  const hasPrintedInvestigate = activeCardTiles.some(
    tile => tile.kind === 'investigate',
  );
  const universalKinds = new Set<ActionKind>(['step', 'run', 'healWounds', 'untangle']);
  const generated = standardActionsFor(unit, terrain).filter(tile => {
    if (
      tile.kind === 'investigate' &&
      activeCardTiles.length > 0 &&
      !hasPrintedInvestigate &&
      unit.canInvestigate !== true
    ) {
      return false;
    }
    if (tile.kind === 'takeItem' && unit.canTakeItem === false) {
      return false;
    }
    if (cardKinds.has(tile.kind)) return false;
    return unit.cardActions ? universalKinds.has(tile.kind) : true;
  });
  const all = [
    ...activeCardTiles,
    ...(unit.temporaryActionTiles ?? []),
    ...generated,
  ];
  const withEquipment = all.map(tile => {
    let next = tile;
    if (tile.kind === 'concentrate') {
      const mastery = unit.equipmentBonuses?.concentrationMastery ?? 0;
      const agility = unit.equipmentBonuses?.concentrationAgility ?? 0;
      if (mastery > 0 || agility > 0) {
        next = {
          ...next,
          pool: {
            attack: next.pool?.attack ?? 0,
            mastery: (next.pool?.mastery ?? 0) + mastery,
            agility: (next.pool?.agility ?? 0) + agility,
          },
        };
      }
    }
    if (tile.kind === 'rangedAttack') {
      const reduction = unit.equipmentBonuses?.rangedTimeReduction ?? 0;
      if (reduction > 0) {
        next = { ...next, timeCost: Math.max(0, next.timeCost - reduction) };
      }
    }
    if (
      tile.kind === 'surface' &&
      unit.equipment?.some(
        item => item.slug === 'mark_wild_rage' && !item.discarded,
      )
    ) {
      next = {
        ...next,
        range: next.range + 1,
        description: `${next.description ?? ''} +1 Гексон от «Метки Дикой Ярости».`.trim(),
      };
    }
    if (
      tile.kind === 'meleeAttack' &&
      /Булав/i.test(tile.name) &&
      unit.equipment?.some(
        item => item.slug === 'thorny_mace' && !item.discarded,
      )
    ) {
      next = { ...next, lifeDrain: true };
    }
    if (
      tile.kind === 'meleeAttack' &&
      /Секир/i.test(tile.name) &&
      unit.equipment?.some(
        item => item.slug === 'axe_harverster' && !item.discarded,
      )
    ) {
      next = { ...next, firstStrike: true, circular: true };
    }
    return next;
  });
  // «Проклятый Рог Бехиора»: носитель не может совершать Бег.
  const withArtifactRestrictions =
    unit.scenarioArtifact === 'cursedHorn'
      ? withEquipment.filter(tile => tile.kind !== 'run')
      : withEquipment;
  // «Камень Отраакса»: только Шаг, Бег, Атака Ближнего Боя и Концентрация.
  if (hasScenarioArtifact(unit, 'stoneOtraaks')) {
    const allowed = new Set<ActionKind>(['step', 'run', 'meleeAttack', 'concentrate']);
    return withArtifactRestrictions.filter(tile => allowed.has(tile.kind));
  }
  return withArtifactRestrictions;
};

/** Поиск Плитки по id. */
export const actionById = (
  unit: Unit,
  actionId: string,
  terrain?: TerrainData,
): ActionTile | undefined =>
  actionsFor(unit, terrain).find(tile => tile.id === actionId) ??
  unit.specialAttackTiles?.find(tile => tile.id === actionId);

export const isAttackAction = (tile: ActionTile): boolean =>
  tile.kind === 'meleeAttack' || tile.kind === 'rangedAttack' || tile.kind === 'counterAttack';

/** Что уже использовано в текущей Активации. */
export type ActivationUsage = {
  actionIds: string[];
  attackUsed: boolean;
  /** Потрачено Маркеров Времени на действия (без учёта штрафов). */
  timeSpent: number;
  /** Повороты Крупной/Огромной миниатюры, потраченные из дистанции движения. */
  rotationCost?: number;
  /** Пройденная дистанция движения в Гексах/Гексонах. */
  movementDistance?: number;
  /** Полная дистанция выбранного движения. */
  movementRange?: number;
};

export type ActionLegality = { allowed: boolean; reason?: string };

/**
 * Полная проверка легальности Действия:
 * Маркеры Времени, повтор Действия, лимит Атак, Реакции и Статусы.
 */
export const checkActionLegality = (
  unit: Unit,
  tile: ActionTile,
  usage: ActivationUsage,
  options: { activating: boolean; reacting: boolean } = { activating: true, reacting: false },
): ActionLegality => {
  if (unit.hp <= 0) return { allowed: false, reason: 'Миниатюра уничтожена.' };

  if (
    /ВЗЛЕТЕТЬ\s+В\s+НЕБО/i.test(tile.name) &&
    unit.stateMarkers.length > 0
  ) {
    return {
      allowed: false,
      reason: '«Взлететь в Небо» нельзя заявлять с Маркерами Состояний.',
    };
  }

  if (unit.airborne && !/УДАР\s+С\s+НЕБЕС/i.test(tile.name)) {
    return {
      allowed: false,
      reason: '«Взлететь в Небо»: первым действием должен быть «Удар с Небес».',
    };
  }

  if (unit.underground && tile.kind !== 'surface') {
    return {
      allowed: false,
      reason: 'Под землёй первым действием должна быть «Выйти на поверхность».',
    };
  }

  if (unit.statuses.includes('entangled') && tile.kind !== 'untangle') {
    return {
      allowed: false,
      reason: 'Статус «Опутан» разрешает только действие «Распутаться».',
    };
  }

  if (tile.reaction && !options.reacting) {
    return {
      allowed: false,
      reason: 'Это Действие-Реакция: его можно заявить только в ответ на действие противника.',
    };
  }

  if (!tile.reaction && options.reacting) {
    return { allowed: false, reason: 'Реакцией можно заявить только Реакцию.' };
  }

  if (
    unit.noStepRunUntilActivation &&
    (tile.kind === 'step' || tile.kind === 'run')
  ) {
    return {
      allowed: false,
      reason: '«Призыв Терновника»: Шаг и Бег запрещены до конца Активации.',
    };
  }

  if (
    unit.noStepRunUntilTurn &&
    (tile.kind === 'step' || tile.kind === 'run')
  ) {
    return {
      allowed: false,
      reason: '«Призыв Лиан»: Шаг и Бег запрещены до конца Хода.',
    };
  }

  if (tile.requiresRunAction && !usage.actionIds.includes('run')) {
    return {
      allowed: false,
      reason: `«${tile.name}» доступно только после действия «Бег».`,
    };
  }

  if (isAttackAction(tile) && usage.attackUsed && !tile.fastAttack) {
    return {
      allowed: false,
      reason: 'За Активацию можно совершить только одну обычную Атаку (Быстрая Атака не считается).',
    };
  }

  if (tile.kind === 'rush' && usage.attackUsed) {
    return {
      allowed: false,
      reason: '«Яростный рывок» включает Атаку, а Атака в этой Активации уже использована.',
    };
  }

  if (tile.kind === 'raidMove' && !usage.attackUsed) {
    return {
      allowed: false,
      reason: '«Налёт»: сначала нужно использовать Атаку, затем второе движение.',
    };
  }

  if (usage.actionIds.includes(tile.id)) {
    return { allowed: false, reason: `Действие «${tile.name}» уже использовано в этой Активации.` };
  }
  if (tile.oneShot && unit.stateMarkers.includes('discharged')) {
    return {
      allowed: false,
      reason: `«${tile.name}»: свойство «Однозарядный» — миниатюра «Разряжена».`,
    };
  }
  if (
    tile.ethermation &&
    usage.actionIds.some(id =>
      id.startsWith(`ether:${tile.ethermation!.card}:`),
    )
  ) {
    return {
      allowed: false,
      reason: `С карты «${tile.name.replace(/\s+(I|II|III)$/i, '')}» уже выбран уровень в этой Активации.`,
    };
  }

  // Похожее действие: та же плитка по названию или действие того же
  // одноразового вида, но с другим id (например, второй «Шаг» с другой карты).
  const availableTiles = [
    ...actionsFor(unit),
    ...(unit.specialAttackTiles ?? []),
  ];
  const usedSimilar = usage.actionIds.some(id => {
    if (id === tile.id) return false;
    const usedTile = availableTiles.find(candidate => candidate.id === id);
    if (!usedTile) return false;
    return (
      usedTile.name.trim().toLowerCase() === tile.name.trim().toLowerCase() ||
      (SINGLE_USE_KINDS.has(tile.kind) && usedTile.kind === tile.kind)
    );
  });
  if (usedSimilar) {
    return {
      allowed: false,
      reason: `Похожее действие уже использовано в этой Активации.`,
    };
  }

  if (unit.timeMarkers < tile.timeCost) {
    return {
      allowed: false,
      reason: `Не хватает Маркеров Времени: нужно ${tile.timeCost}, есть ${unit.timeMarkers}.`,
    };
  }

  if (tile.kind === 'run' && unit.statuses.includes('rampage')) {
    return { allowed: false, reason: 'Статус «Разгул» запрещает Бег.' };
  }

  if (tile.kind === 'burrow' && unit.stateMarkers.length > 0) {
    return {
      allowed: false,
      reason: '«Уйти под землю» нельзя совершать с Маркерами Состояний.',
    };
  }

  if (tile.kind === 'concentrate') {
    if (unit.statuses.includes('hunger')) {
      return { allowed: false, reason: 'Статус «Голод» запрещает Концентрацию.' };
    }
    if (unit.statuses.includes('blinded')) {
      return { allowed: false, reason: 'Статус «Ослеплён» запрещает Концентрацию.' };
    }
  }

  return { allowed: true };
};

/** Дистанция до цели в гексах для проверки дальности Атаки. */
export const actionReach = (tile: ActionTile): number => Math.max(1, tile.range);

/** Ключи Плиток, которые считаются «атакой» для правила «одна Атака». */
export const ATTACK_KINDS: ActionKind[] = ['meleeAttack', 'rangedAttack', 'counterAttack'];
