const PLAYERS = new Set(['player1', 'player2']);
const DOMAINS = new Set(['torgvar', 'otraaks', 'rouna', 'noktiis']);
const DEFENSES = new Set(['defend', 'evasion']);
const REACTIONS = new Set(['defend', 'counterAttack', 'action']);
const POLICIES = new Set(['allow', 'decline']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const hasControlCharacters = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) < 32) return true;
  }
  return false;
};

const isId = (value: unknown, max = 200): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= max &&
  !hasControlCharacters(value);

const isHex = (value: unknown): boolean =>
  isRecord(value) &&
  Number.isInteger(value.q) &&
  Number.isInteger(value.r) &&
  Math.abs(Number(value.q)) <= 2000 &&
  Math.abs(Number(value.r)) <= 2000;

const isHexArray = (value: unknown, max = 256): boolean =>
  Array.isArray(value) && value.length <= max && value.every(isHex);

const isIdArray = (value: unknown, max = 64): boolean =>
  Array.isArray(value) && value.length <= max && value.every(item => isId(item));

const isBool = (value: unknown): value is boolean =>
  typeof value === 'boolean';

const isInt = (value: unknown, min: number, max: number): boolean =>
  Number.isInteger(value) && Number(value) >= min && Number(value) <= max;

const jsonSafe = (value: unknown, depth = 0): boolean => {
  if (depth > 6) return false;
  if (value === null) return true;
  if (typeof value === 'boolean') return true;
  if (typeof value === 'number') {
    return Number.isFinite(value) && Math.abs(value) <= 1_000_000;
  }
  if (typeof value === 'string') {
    return value.length <= 4000 && !hasControlCharacters(value);
  }
  if (Array.isArray(value)) {
    return (
      value.length <= 256 &&
      value.every(item => jsonSafe(item, depth + 1))
    );
  }
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length > 64) return false;
    return keys.every(
      key =>
        /^[A-Za-z0-9_:\-. ]{1,80}$/.test(key) &&
        key !== '__proto__' &&
        key !== 'constructor' &&
        jsonSafe(value[key], depth + 1),
    );
  }
  return false;
};

type Validator = (args: unknown[]) => string | null;

const validators: Record<string, Validator> = {
  selectAction: args => {
    if (!isId(args[0])) return 'selectAction: нужен id действия.';
    if (args.length > 2) return 'selectAction: слишком много аргументов.';
    if (args.length === 2 && !isRecord(args[1])) {
      return 'selectAction: options должен быть объектом.';
    }
    return null;
  },
  moveActiveUnit: args => {
    if (!isHex(args[0])) return 'moveActiveUnit: нужен корректный Гекс.';
    if (args.length > 3) return 'moveActiveUnit: слишком много аргументов.';
    if (args[1] !== undefined && !isHexArray(args[1])) {
      return 'moveActiveUnit: path должен быть массивом Гексов.';
    }
    if (args[2] !== undefined && !isRecord(args[2])) {
      return 'moveActiveUnit: options должен быть объектом.';
    }
    return null;
  },
  beginActivation: args => {
    if (!isId(args[0])) return 'beginActivation: нужен id миниатюры.';
    if (
      args[1] !== undefined &&
      !isInt(args[1], 0, 40) &&
      !isRecord(args[1])
    ) {
      return 'beginActivation: второй аргумент — число Маркеров Времени или options.';
    }
    if (args.length > 3) return 'beginActivation: слишком много аргументов.';
    if (args[2] !== undefined && !isRecord(args[2])) {
      return 'beginActivation: options должен быть объектом.';
    }
    return null;
  },
  confirmAttack: args => {
    if (!isId(args[0])) return 'confirmAttack: нужен id цели.';
    if (args.length > 2) return 'confirmAttack: слишком много аргументов.';
    if (args.length === 2) {
      const options = args[1];
      if (!isRecord(options)) return 'confirmAttack: options должен быть объектом.';
      if (options.evasion !== undefined && !isBool(options.evasion)) {
        return 'confirmAttack: evasion должен быть boolean.';
      }
      for (const key of [
        'secondaryAreaTargets',
        'secondaryChainTargets',
        'secondaryMultiTargets',
        'abilityRerollIds',
      ]) {
        if (options[key] !== undefined && !isIdArray(options[key])) {
          return `confirmAttack: ${key} должен быть массивом id.`;
        }
      }
      if (options.secondaryDefense !== undefined) {
        if (!isRecord(options.secondaryDefense)) {
          return 'confirmAttack: secondaryDefense должен быть объектом.';
        }
        for (const value of Object.values(options.secondaryDefense)) {
          if (!DEFENSES.has(String(value))) {
            return 'confirmAttack: secondaryDefense содержит недопустимую защиту.';
          }
        }
      }
    }
    return null;
  },
  continueAttack: args => {
    if (args[0] !== undefined && !isBool(args[0])) {
      return 'continueAttack: skipAgility должен быть boolean.';
    }
    if (args[1] !== undefined && !isIdArray(args[1])) {
      return 'continueAttack: agilityRerollIds должен быть массивом id.';
    }
    if (args[2] !== undefined && !isIdArray(args[2])) {
      return 'continueAttack: abilityRerollIds должен быть массивом id.';
    }
    return args.length <= 3
      ? null
      : 'continueAttack: слишком много аргументов.';
  },
  setFreeAttackPolicy: args => {
    if (!PLAYERS.has(String(args[0]))) {
      return 'setFreeAttackPolicy: неизвестный игрок.';
    }
    if (!POLICIES.has(String(args[1]))) {
      return 'setFreeAttackPolicy: недопустимая политика.';
    }
    return args.length === 2
      ? null
      : 'setFreeAttackPolicy: ожидалось 2 аргумента.';
  },
  setPrisonerGuardPolicy: args => {
    if (!PLAYERS.has(String(args[0]))) {
      return 'setPrisonerGuardPolicy: неизвестный игрок.';
    }
    if (!new Set(['auto', 'decline']).has(String(args[1]))) {
      return 'setPrisonerGuardPolicy: недопустимая политика.';
    }
    return args.length === 2
      ? null
      : 'setPrisonerGuardPolicy: ожидалось 2 аргумента.';
  },
  convertEtherToFaith: args => {
    if (!PLAYERS.has(String(args[0]))) {
      return 'convertEtherToFaith: неизвестный игрок.';
    }
    if (!DOMAINS.has(String(args[1]))) {
      return 'convertEtherToFaith: неизвестный домен.';
    }
    if (!isInt(args[2], 1, 20)) {
      return 'convertEtherToFaith: количество 1..20.';
    }
    return args.length === 3
      ? null
      : 'convertEtherToFaith: ожидалось 3 аргумента.';
  },
  setDefenseChoice: args =>
    args.length === 1 && DEFENSES.has(String(args[0]))
      ? null
      : 'setDefenseChoice: ожидалась Защита или Уклонение.',
  setCounterDefenseChoice: args => {
    if (!DEFENSES.has(String(args[0]))) {
      return 'setCounterDefenseChoice: ожидалась Защита или Уклонение.';
    }
    if (args[1] !== undefined && !isRecord(args[1])) {
      return 'setCounterDefenseChoice: options должен быть объектом.';
    }
    return args.length <= 2
      ? null
      : 'setCounterDefenseChoice: слишком много аргументов.';
  },
  setPushFreeAttackChoice: args =>
    args.length === 1 && POLICIES.has(String(args[0]))
      ? null
      : 'setPushFreeAttackChoice: недопустимый выбор.',
  setProtectorFreeAttackChoice: args =>
    args.length === 1 && POLICIES.has(String(args[0]))
      ? null
      : 'setProtectorFreeAttackChoice: недопустимый выбор.',
  setFreeAttackDecision: args =>
    args.length === 2 && isId(args[0]) && isBool(args[1])
      ? null
      : 'setFreeAttackDecision: ожидались ключ и boolean.',
  setFreeAttackTile: args =>
    args.length === 2 && isId(args[0]) && isId(args[1])
      ? null
      : 'setFreeAttackTile: ожидались два id.',
  moveFreeAttackInOrder: args =>
    args.length === 2 &&
    isId(args[0]) &&
    (args[1] === -1 || args[1] === 1)
      ? null
      : 'moveFreeAttackInOrder: ожидались ключ и -1/1.',
  setFreeAttackEvasion: args =>
    args.length === 1 && isBool(args[0])
      ? null
      : 'setFreeAttackEvasion: ожидался boolean.',
  prepareGodCard: args =>
    args.length === 1 && isId(args[0])
      ? null
      : 'prepareGodCard: нужен slug карты.',
  playGodCard: args => {
    if (args.length === 0) return null;
    return args.length === 1 && (args[0] === undefined || isId(args[0]))
      ? null
      : 'playGodCard: нужен id цели или пусто.';
  },
  resolveFaithChoice: args =>
    args.length === 2 && isId(args[0]) && DOMAINS.has(String(args[1]))
      ? null
      : 'resolveFaithChoice: ожидались id и домен.',
  chooseSealFaithDomain: args =>
    args.length === 1 && DOMAINS.has(String(args[0]))
      ? null
      : 'chooseSealFaithDomain: неизвестный домен.',
  confirmPotionUse: args =>
    args.length <= 1 && (args[0] === undefined || typeof args[0] === 'string')
      ? null
      : 'confirmPotionUse: ожидался Маркер или пусто.',
  resolveFeastTransfer: args =>
    args.length === 2 &&
    (args[0] === null || typeof args[0] === 'string') &&
    (args[1] === null || isId(args[1]))
      ? null
      : 'resolveFeastTransfer: неверные аргументы.',
  resolveBellyEmptying: args =>
    args.length === 1 && (args[0] === null || isHex(args[0]))
      ? null
      : 'resolveBellyEmptying: нужен Гекс или null.',
  resolveRampageCancel: args =>
    args.length === 2 && isId(args[0]) && isBool(args[1])
      ? null
      : 'resolveRampageCancel: ожидались id и boolean.',
  chooseWhirlwindDomain: args =>
    args.length === 1 && DOMAINS.has(String(args[0]))
      ? null
      : 'chooseWhirlwindDomain: неизвестный домен.',
  resolveWhirlwindHit: args => {
    if (!isRecord(args[0])) return 'resolveWhirlwindHit: нужен контекст.';
    if (args[1] !== undefined && !DOMAINS.has(String(args[1]))) {
      return 'resolveWhirlwindHit: неизвестный домен.';
    }
    if (args[2] !== undefined && !isRecord(args[2])) {
      return 'resolveWhirlwindHit: options должен быть объектом.';
    }
    return args.length <= 3
      ? null
      : 'resolveWhirlwindHit: слишком много аргументов.';
  },
  chooseSealSacrifice: args =>
    args.length === 1 && (args[0] === null || isId(args[0]))
      ? null
      : 'chooseSealSacrifice: нужен id или null.',
  resolveExternalDamage: args =>
    args.length === 1 && (args[0] === null || isId(args[0]))
      ? null
      : 'resolveExternalDamage: нужен id или null.',
  rerollAreaDefense: args => {
    if (args.length > 2) return 'rerollAreaDefense: слишком много аргументов.';
    if (args[0] !== 'agility' && args[0] !== 'ether') {
      return 'rerollAreaDefense: источник agility или ether.';
    }
    if (args[1] !== undefined && !isIdArray(args[1])) {
      return 'rerollAreaDefense: dieIds должен быть массивом id.';
    }
    return null;
  },
  resolvePendingDeathSave: args =>
    args.length === 2 &&
    isId(args[0]) &&
    ['unlife', 'serum', 'death'].includes(String(args[1]))
      ? null
      : 'resolvePendingDeathSave: неверные аргументы.',
  discardEquipment: args => {
    if (!isId(args[0]) || !isId(args[1])) {
      return 'discardEquipment: нужны id миниатюры и slug.';
    }
    if (args[2] !== undefined && !isRecord(args[2])) {
      return 'discardEquipment: options должен быть объектом.';
    }
    return args.length <= 3
      ? null
      : 'discardEquipment: слишком много аргументов.';
  },
  declareReaction: args =>
    args.length >= 2 &&
    args.length <= 3 &&
    isId(args[0]) &&
    REACTIONS.has(String(args[1])) &&
    (args[2] === undefined || isId(args[2]))
      ? null
      : 'declareReaction: неверные аргументы.',
  selectWhirlwindForMovement: args =>
    args.length === 1 && isId(args[0])
      ? null
      : 'selectWhirlwindForMovement: нужен id Вихря.',
  chooseInitiativeDie: args =>
    args.length === 1 && isInt(args[0], 0, 40)
      ? null
      : 'chooseInitiativeDie: нужен индекс кубика.',
  setRegionAttackOrientation: args =>
    args.length === 1 && isInt(args[0], 0, 11)
      ? null
      : 'setRegionAttackOrientation: ориентация 0..11.',
  rotateWhirlwindAfterMove: args =>
    args.length === 1 && isInt(args[0], 0, 11)
      ? null
      : 'rotateWhirlwindAfterMove: ориентация 0..11.',
  resolveEtherealCopyAttack: args =>
    args.length === 1 && DEFENSES.has(String(args[0]))
      ? null
      : 'resolveEtherealCopyAttack: нужна Защита или Уклонение.',
  chooseGodHex: args =>
    args.length >= 1 &&
    args.length <= 2 &&
    isHex(args[0]) &&
    (args[1] === undefined || isId(args[1]))
      ? null
      : 'chooseGodHex: нужен Гекс и необязательный id Вихря.',
  rotateRegionAttack: args =>
    args.length <= 1 && (args[0] === undefined || isInt(args[0], -12, 12))
      ? null
      : 'rotateRegionAttack: нужен сдвиг -12..12.',
  rotateUnit: args =>
    args.length >= 1 &&
    args.length <= 2 &&
    isId(args[0]) &&
    (args[1] === undefined || isInt(args[1], 0, 11))
      ? null
      : 'rotateUnit: нужны id и необязательная ориентация 0..11.',
  deployUnit: args =>
    args.length >= 2 &&
    args.length <= 3 &&
    isId(args[0]) &&
    isHex(args[1]) &&
    (args[2] === undefined || isInt(args[2], 0, 11))
      ? null
      : 'deployUnit: нужны id, Гекс и необязательная ориентация.',
  activateFromReserve: args =>
    args.length === 2 && isId(args[0]) && isHex(args[1])
      ? null
      : 'activateFromReserve: нужны id и Гекс.',
};

/**
 * Строгая проверка аргументов до вызова стора. Общая проверка запрещает
 * функции, NaN/Infinity, огромные строки/массивы и опасные ключи; для
 * ключевых команд дополнительно проверяется форма каждого аргумента.
 */
export const validateActionArgs = (
  action: string,
  args: unknown[],
): string | null => {
  if (!Array.isArray(args)) {
    return 'Аргументы команды должны быть массивом.';
  }
  if (args.length > 8) return 'Слишком много аргументов команды.';
  if (!jsonSafe(args)) return 'Аргументы содержат недопустимые данные.';
  const validator = validators[action];
  return validator ? validator(args) : null;
};
