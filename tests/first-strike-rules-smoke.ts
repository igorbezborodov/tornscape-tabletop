/**
 * «Первый Удар» во время Встречной Атаки:
 * – миниатюры с правилом бьют раньше миниатюр без него;
 * – контратакующий с Первым Ударом, убивший атакующего без него, не
 *   получает ответной атаки;
 * – атакующий с Первым Ударом, убивший цель без него, не получает
 *   Встречных Атак;
 * – вторичный урон (Круговая Атака, отложенные окна Площади) учитывается
 *   для конкретной контратакующей миниатюры.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `${tag}-0`,
    points: 50,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
  });
  selection.heroName = tag;
  return selection;
};

type Scenario = {
  tag: string;
  attackerHp: number;
  main: ActionTile;
  attackerAbilities?: Array<{ name: string; text: string }>;
  attackerSaveUsed?: boolean;
  attackerCarriesMarker?: boolean;
  player2NoktiisFaith?: number;
  player2FaithMarkers?: number;
  primary: {
    hp: number;
    name?: string;
    counter?: ActionTile;
    abilities?: Array<{ name: string; text: string }>;
  };
  third?: {
    hp: number;
    counter?: ActionTile;
    abilities?: Array<{ name: string; text: string }>;
    sameHexAsPrimary?: boolean;
  };
  resolveArea?: boolean;
};

const runScenario = (scenario: Scenario) => {
  const store = useGameStore;
  store.getState().startGameWithRosters(
    expandUnitsForBattle(build(`p1-${scenario.tag}`)),
    expandUnitsForBattle(build(`p2-${scenario.tag}`)),
    { scenario: 'meetingEngagement' },
  );
  const base = store.getState();
  const p1Base = base.units.find(unit => unit.player === 'player1')!;
  const p2Base = base.units.find(unit => unit.player === 'player2')!;
  const plain = base.grid.filter(hex => !base.terrain.has(hexKey(hex)));
  const center = plain[0]!;
  const neighbors = hexNeighbors(center).filter(hex =>
    plain.some(cell => hexKey(cell) === hexKey(hex)),
  );
  if (neighbors.length < 2) {
    throw new Error('Недостаточно свободных гексов для теста');
  }
  const primaryHex = neighbors[0]!;
  const thirdHex = surveyThirdHex(scenario, primaryHex, neighbors);

  const attacker: Unit = {
    ...p1Base,
    position: center,
    deployed: true,
    reserve: false,
    hp: scenario.attackerHp,
    maxHp: scenario.attackerHp,
    dead: false,
    attackTiles: [scenario.main],
    abilities: scenario.attackerAbilities ?? p1Base.abilities,
    ...(scenario.attackerSaveUsed ? { zombieSaveTurn: base.turn } : {}),
    stateMarkers: [],
    statuses: [],
    defensePool: { defense: 0, agility: 0 },
    timeMarkers: 2,
  };
  const primary: Unit = {
    ...p2Base,
    ...(scenario.primary.name ? { name: scenario.primary.name } : {}),
    position: primaryHex,
    deployed: true,
    reserve: false,
    hp: scenario.primary.hp,
    maxHp: scenario.primary.hp,
    dead: false,
    attackTiles: scenario.primary.counter ? [scenario.primary.counter] : [],
    abilities: scenario.primary.abilities ?? p2Base.abilities,
    stateMarkers: [],
    statuses: [],
    defensePool: { defense: 0, agility: 0 },
    timeMarkers: 2,
  };
  const third: Unit | null = scenario.third
    ? {
        ...p2Base,
        id: `${p2Base.id}-third`,
        name: 'Третья миниатюра',
        position: thirdHex,
        deployed: true,
        reserve: false,
        hp: scenario.third.hp,
        maxHp: scenario.third.hp,
        dead: false,
        attackTiles: scenario.third.counter
          ? [scenario.third.counter]
          : [],
        abilities: scenario.third.abilities ?? p2Base.abilities,
        stateMarkers: [],
        statuses: [],
        defensePool: { defense: 0, agility: 0 },
        timeMarkers: 2,
      }
    : null;

  const pendingCounters: Array<{ unitId: string; tileId: string }> = [];
  if (scenario.primary.counter) {
    pendingCounters.push({
      unitId: primary.id,
      tileId: scenario.primary.counter.id,
    });
  }
  if (scenario.third?.counter && third) {
    pendingCounters.push({
      unitId: third.id,
      tileId: scenario.third.counter.id,
    });
  }

  store.setState({
    ...base,
    units: third ? [attacker, primary, third] : [attacker, primary],
    scenarioMarkers: scenario.attackerCarriesMarker
      ? [
          {
            id: 'test-marker',
            kind: 'portable',
            position: center,
            owner: 'player1',
            carrierUnitId: attacker.id,
            revealed: true,
          },
        ]
      : [],
    ...(scenario.player2NoktiisFaith !== undefined
      ? {
          faithByDomain: {
            ...base.faithByDomain,
            player2: {
              ...base.faithByDomain.player2,
              noktiis: scenario.player2NoktiisFaith,
            },
          },
        }
      : {}),
    ...(scenario.player2FaithMarkers !== undefined
      ? {
          faithMarkers: {
            ...base.faithMarkers,
            player2: scenario.player2FaithMarkers,
          },
        }
      : {}),
    terrain: new Map(),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: attacker.id,
    activation: {
      unitId: attacker.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: scenario.main.id,
      selectedTargetId: primary.id,
      targetConfirmed: true,
      reachable: [],
      targetIds: [primary.id],
      hazardsTriggered: [],
      counterOptions: [],
      pendingCounters,
      startPosition: center,
    },
    pendingCounterPlan: null,
    pendingAttackStage: null,
    pendingStep11: null,
    matchFinished: false,
  } as never);

  const originalRandom = Math.random;
  Math.random = () => 0;
  store.getState().confirmAttack(primary.id, { skipReactions: true });
  for (
    let step = 0;
    step < 100 && store.getState().pendingAttackStage;
    step += 1
  ) {
    store.getState().continueAttack(true);
  }
  const beforeArea = store.getState();
  const attackerHpBeforeArea = beforeArea.units.find(
    unit => unit.id === attacker.id,
  )!.hp;
  const pendingBefore = beforeArea.pendingAreaTargets.length;
  if (scenario.resolveArea && pendingBefore > 0) {
    store.getState().confirmAreaTarget();
  }
  Math.random = originalRandom;
  const after = store.getState();
  return {
    attacker: after.units.find(unit => unit.id === attacker.id)!,
    primary: after.units.find(unit => unit.id === primary.id)!,
    third: third
      ? after.units.find(unit => unit.id === third.id)
      : undefined,
    logs: after.logs,
    scenarioMarkers: after.scenarioMarkers,
    pendingAbilityChoice: after.pendingAbilityChoice,
    faithByDomain: after.faithByDomain,
    faithMarkers: after.faithMarkers,
    attackerHpBeforeArea,
    pendingBefore,
    pendingAfter: after.pendingAreaTargets.length,
  };
};

const surveyThirdHex = (
  scenario: Scenario,
  primaryHex: { q: number; r: number },
  neighbors: Array<{ q: number; r: number }>,
) => {
  if (!scenario.third) return primaryHex;
  return scenario.third.sameHexAsPrimary ? primaryHex : neighbors[1]!;
};

const assert = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};

const strike = (name: string, damage: number, options: {
  firstStrike?: boolean;
  area?: ActionTile['area'];
  circular?: boolean;
  targetNoStepRun?: boolean;
} = {}): ActionTile => ({
  id: name,
  name,
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage,
  damageType: 'physical',
  pool: { attack: 1, mastery: 0, agility: 0 },
  firstStrike: options.firstStrike || undefined,
  area: options.area,
  circular: options.circular || undefined,
  targetNoStepRunUntilTurn: options.targetNoStepRun || undefined,
});

// 1. Контратакующий с Первым Ударом убивает атакующего без Первого Удара:
//    основная атака не совершается полностью — нет урона цели, вторичного
//    урона по Круговой и эффекта «не может Шаг/Бег».
const firstStrikeKill = runScenario({
  tag: 'fs-kill-main',
  attackerHp: 2,
  main: strike('Круговая атака', 5, {
    circular: true,
    targetNoStepRun: true,
  }),
  primary: {
    hp: 10,
    counter: strike('Встречная атака', 5, { firstStrike: true }),
  },
  third: { hp: 10 },
});
assert(
  firstStrikeKill.attacker.hp <= 0 && firstStrikeKill.attacker.dead,
  'Атакующий должен получить смертельный урон от Первого Удара',
);
assert(
  firstStrikeKill.primary.hp === 10,
  `Основная цель не должна получить урон: ${firstStrikeKill.primary.hp} Жизней`,
);
assert(
  firstStrikeKill.third?.hp === 10,
  `Вторичная цель не должна получить урон Круговой: ${firstStrikeKill.third?.hp} Жизней`,
);
assert(
  !firstStrikeKill.primary.noStepRunUntilTurn,
  'Эффект основной атаки не должен применяться после Первого Удара',
);
assert(
  firstStrikeKill.logs.some(entry =>
    /Первый Удар.*основная Атака не совершается/i.test(entry.text),
  ),
  'В журнале нет отмены основной атаки Первым Ударом',
);

// 2. Атакующий с Первым Ударом убивает цель без Первого Удара:
//    её Встречная Атака не совершается.
const attackerFirstStrike = runScenario({
  tag: 'fs-attacker',
  attackerHp: 10,
  main: strike('Первый удар', 5, { firstStrike: true }),
  primary: {
    hp: 2,
    counter: strike('Встречная атака', 5),
  },
});
assert(
  attackerFirstStrike.primary.hp <= 0 && attackerFirstStrike.primary.dead,
  'Цель должна погибнуть от основной атаки с Первым Ударом',
);
assert(
  attackerFirstStrike.attacker.hp === 10,
  `Встречная Атака не отменена: у атакующего ${attackerFirstStrike.attacker.hp} Жизней`,
);
assert(
  attackerFirstStrike.logs.some(entry =>
    /Первый Удар.*Встречная Атака не совершается/i.test(entry.text),
  ),
  'В журнале нет отмены Встречной Атаки Первым Ударом',
);

// 3. Обе стороны с Первым Ударом: правило не даёт преимущества,
//    обе атаки совершаются.
const bothFirstStrike = runScenario({
  tag: 'fs-both',
  attackerHp: 2,
  main: strike('Первый удар', 5, { firstStrike: true }),
  primary: {
    hp: 2,
    counter: strike('Встречная атака', 5, { firstStrike: true }),
  },
});
assert(
  bothFirstStrike.attacker.hp <= 0 && bothFirstStrike.attacker.dead,
  'Атакующий должен получить урон от контратаки с Первым Ударом',
);
assert(
  bothFirstStrike.primary.hp <= 0 && bothFirstStrike.primary.dead,
  'Цель должна получить урон от основной атаки с Первым Ударом',
);

// 4. Вторичная цель без Первого Удара погибает от Круговой Атаки
//    атакующего с Первым Ударом: её контратака не совершается.
const secondaryCircular = runScenario({
  tag: 'fs-secondary-circular',
  attackerHp: 10,
  main: strike('Круговая атака', 5, {
    firstStrike: true,
    circular: true,
  }),
  primary: { hp: 10 },
  third: {
    hp: 2,
    counter: strike('Встречная атака', 5),
  },
});
assert(
  secondaryCircular.third?.hp === 0 && secondaryCircular.third?.dead,
  'Вторичная цель должна погибнуть от Круговой Атаки',
);
assert(
  secondaryCircular.attacker.hp === 10,
  `Контратака вторичной цели не отменена: у атакующего ${secondaryCircular.attacker.hp} Жизней`,
);
assert(
  secondaryCircular.logs.some(entry =>
    /Первый Удар.*Встречная Атака не совершается/i.test(entry.text),
  ),
  'В журнале нет отмены контратаки вторичной цели',
);

// 5. Вторичная цель с контратакой попадает в отложенное окно Атаки по
//    Площади и погибает: контратака отменяется, до окна не применяется.
const secondaryAreaKill = runScenario({
  tag: 'fs-secondary-area-kill',
  attackerHp: 10,
  main: strike('Атака по площади', 5, {
    firstStrike: true,
    area: 'area',
  }),
  primary: { hp: 10 },
  third: {
    hp: 2,
    counter: strike('Встречная атака', 5),
    sameHexAsPrimary: true,
  },
  resolveArea: true,
});
assert(
  secondaryAreaKill.pendingBefore === 1,
  `Ожидалось окно урона по вторичной цели, получено ${secondaryAreaKill.pendingBefore}`,
);
assert(
  secondaryAreaKill.attackerHpBeforeArea === 10,
  `Контратака применилась до окна площади: ${secondaryAreaKill.attackerHpBeforeArea} Жизней`,
);
assert(
  secondaryAreaKill.third?.hp === 0 && secondaryAreaKill.third?.dead,
  'Вторичная цель должна погибнуть от Атаки по Площади',
);
assert(
  secondaryAreaKill.attacker.hp === 10,
  `Контратака вторичной цели не отменена после окна: ${secondaryAreaKill.attacker.hp} Жизней`,
);

// 6. Вторичная цель выживает после Атаки по Площади: её контратака
//    совершается после окна урона.
const secondaryAreaSurvives = runScenario({
  tag: 'fs-secondary-area-survive',
  attackerHp: 10,
  main: strike('Атака по площади', 5, {
    firstStrike: true,
    area: 'area',
  }),
  primary: { hp: 10 },
  third: {
    hp: 8,
    counter: strike('Встречная атака', 5),
    sameHexAsPrimary: true,
  },
  resolveArea: true,
});
assert(
  secondaryAreaSurvives.attackerHpBeforeArea === 10,
  `Контратака применилась до окна площади: ${secondaryAreaSurvives.attackerHpBeforeArea} Жизней`,
);
assert(
  secondaryAreaSurvives.third?.hp === 3,
  `Вторичная цель должна выжить с 3 Жизнями, получено ${secondaryAreaSurvives.third?.hp}`,
);
assert(
  secondaryAreaSurvives.attacker.hp === 5,
  `Отложенная контратака не прошла: у атакующего ${secondaryAreaSurvives.attacker.hp} Жизней`,
);

// 7. Атакующий с Первым Ударом убивает цель, у которой тоже Первый Удар:
//    её контратака совершается, а контратака другой миниатюры без Первого
//    Удара не снимается, если её саму не убили.
const perReactor = runScenario({
  tag: 'fs-per-reactor',
  attackerHp: 10,
  main: strike('Первый удар', 5, { firstStrike: true }),
  primary: {
    hp: 2,
    counter: strike('Встречная атака', 1, { firstStrike: true }),
  },
  third: {
    hp: 10,
    counter: strike('Встречная атака', 3),
  },
});
assert(
  perReactor.primary.hp <= 0 && perReactor.primary.dead,
  'Основная цель должна погибнуть от атаки с Первым Ударом',
);
assert(
  perReactor.attacker.hp === 6,
  `Ожидался урон 1 от контратаки цели и 3 от второй контратаки; получено ${perReactor.attacker.hp} Жизней`,
);

// 8. Обычный обмен без Первого Удара: обе атаки совершаются.
const noFirstStrike = runScenario({
  tag: 'fs-none',
  attackerHp: 10,
  main: strike('Основная атака', 1),
  primary: {
    hp: 10,
    counter: strike('Встречная атака', 5),
  },
});
assert(
  noFirstStrike.primary.hp === 9,
  `Основная атака не прошла: ${noFirstStrike.primary.hp} Жизней`,
);
assert(
  noFirstStrike.attacker.hp === 5,
  `Встречная Атака не прошла: ${noFirstStrike.attacker.hp} Жизней`,
);

// 9. Атакующий с Первым Ударом наносит несмертельный урон: контратака
//    без Первого Удара всё равно совершается.
const nonLethal = runScenario({
  tag: 'fs-nonlethal',
  attackerHp: 10,
  main: strike('Первый удар', 1, { firstStrike: true }),
  primary: {
    hp: 10,
    counter: strike('Встречная атака', 5),
  },
});
assert(
  nonLethal.primary.hp === 9,
  `Основная атака не прошла: ${nonLethal.primary.hp} Жизней`,
);
assert(
  nonLethal.attacker.hp === 5,
  `Встречная Атака не прошла: ${nonLethal.attacker.hp} Жизней`,
);

// 10. Атаки, связанные со смертью, не отменяются вместе с основной атакой:
//     миниатюра с «Смертельным Финалом» погибает от Первого Удара и всё
//     равно атакует всех в пределах 1 Гекса.
const deathFinale = runScenario({
  tag: 'fs-death-finale',
  attackerHp: 2,
  main: strike('Основная атака', 5),
  attackerAbilities: [
    {
      name: 'СМЕРТЕЛЬНЫЙ ФИНАЛ',
      text: 'После смерти атакует всех в пределах дистанции 1 Гекса.',
    },
  ],
  primary: {
    hp: 20,
    counter: strike('Встречная атака', 5, { firstStrike: true }),
  },
  third: { hp: 10 },
});
assert(
  deathFinale.attacker.hp <= 0 && deathFinale.attacker.dead,
  'Атакующий должен погибнуть от Встречной Атаки с Первым Ударом',
);
assert(
  deathFinale.logs.some(entry =>
    /Первый Удар.*основная Атака не совершается/i.test(entry.text),
  ),
  'Основная атака не отменена Первым Ударом',
);
assert(
  deathFinale.logs.some(entry =>
    /Смертельный Финал/i.test(entry.text),
  ),
  '«Смертельный Финал» не сработал после смерти',
);
assert(
  (deathFinale.third?.hp ?? 10) < 10,
  `«Смертельный Финал» не задел третью миниатюру: ${deathFinale.third?.hp} Жизней`,
);

// 11. У атакующего есть шанс спасения «Зомби»: убийство не считается
//     подтверждённым, основная атака совершается.
const zombieAttacker = runScenario({
  tag: 'fs-zombie-attacker',
  attackerHp: 2,
  main: strike('Основная атака', 5),
  attackerAbilities: [{ name: 'ЗОМБИ', text: '' }],
  primary: {
    hp: 10,
    counter: strike('Встречная атака', 5, { firstStrike: true }),
  },
});
assert(
  zombieAttacker.primary.hp === 5,
  `Основная атака не должна отменяться при доступном спасении: у цели ${zombieAttacker.primary.hp} Жизней`,
);
assert(
  zombieAttacker.logs.some(entry =>
    /Первый Удар.*может спастись.*основная Атака совершается/i.test(
      entry.text,
    ),
  ),
  'В журнале нет пометки о возможном спасении атакующего',
);

// 12. У контратакующего есть шанс спасения «Зомби»: его Встречная Атака
//     совершается, даже если основной удар оставил 0 Жизней.
const zombieCounter = runScenario({
  tag: 'fs-zombie-counter',
  attackerHp: 10,
  main: strike('Первый удар', 5, { firstStrike: true }),
  primary: {
    hp: 2,
    counter: strike('Встречная атака', 5),
    abilities: [{ name: 'ЗОМБИ', text: '' }],
  },
});
assert(
  zombieCounter.attacker.hp === 5,
  `Встречная Атака не должна отменяться при доступном спасении: у атакующего ${zombieCounter.attacker.hp} Жизней`,
);
assert(
  zombieCounter.logs.some(entry =>
    /Первый Удар.*может спастись.*Встречная Атака совершается/i.test(
      entry.text,
    ),
  ),
  'В журнале нет пометки о возможном спасении контратакующего',
);

// 13. Спасение «Зомби» уже использовано в этом Ходу: смерть считается
//     подтверждённой, основная атака отменяется.
const usedSave = runScenario({
  tag: 'fs-zombie-used',
  attackerHp: 2,
  main: strike('Основная атака', 5),
  attackerAbilities: [{ name: 'ЗОМБИ', text: '' }],
  attackerSaveUsed: true,
  primary: {
    hp: 10,
    counter: strike('Встречная атака', 5, { firstStrike: true }),
  },
});
assert(
  usedSave.primary.hp === 10,
  `Основная атака должна быть отменена при использованном спасении: у цели ${usedSave.primary.hp} Жизней`,
);
assert(
  usedSave.logs.some(entry =>
    /Первый Удар.*основная Атака не совершается/i.test(entry.text),
  ),
  'В журнале нет отмены основной атаки после использованного спасения',
);

// 14. «Подрыв Мины» — способность Дальмара, а не погибшей миниатюры:
//     смерть самой миниатюры с этой способностью не взрывает соседей.
const mineOwnerDies = runScenario({
  tag: 'fs-mine-owner',
  attackerHp: 2,
  main: strike('Основная атака', 5),
  attackerAbilities: [
    {
      name: 'ПОДРЫВ МИНЫ',
      text: 'Когда Кёфер, Модификация С умирает, можно выполнить Взрыв.',
    },
  ],
  primary: {
    hp: 10,
    counter: strike('Встречная атака', 5, { firstStrike: true }),
  },
  third: { hp: 10 },
});
assert(
  mineOwnerDies.attacker.hp <= 0 && mineOwnerDies.attacker.dead,
  'Атакующий должен погибнуть от Первого Удара',
);
assert(
  mineOwnerDies.third?.hp === 10,
  `Смерть носителя «Подрыва Мины» не должна взрывать соседей: ${mineOwnerDies.third?.hp} Жизней`,
);

// 15. «Мародер» на контратакующем: убив атакующего с Первым Ударом,
//     он забирает Маркер, который несла погибшая миниатюра.
const marauderKill = runScenario({
  tag: 'fs-marauder',
  attackerHp: 2,
  main: strike('Основная атака', 5),
  attackerCarriesMarker: true,
  primary: {
    hp: 20,
    counter: strike('Встречная атака', 5, { firstStrike: true }),
    abilities: [{ name: 'МАРОДЕР', text: '' }],
  },
});
assert(
  marauderKill.attacker.hp <= 0 && marauderKill.attacker.dead,
  'Атакующий должен погибнуть от Первого Удара',
);
const marauderMarker = marauderKill.scenarioMarkers.find(
  marker => marker.id === 'test-marker',
);
assert(
  marauderMarker?.carrierUnitId === marauderKill.primary.id,
  `Маркер должен перейти к Мародеру: носитель ${marauderMarker?.carrierUnitId}`,
);

const mineScenario = (tag: string, faith: number, withDalmar: boolean) =>
  runScenario({
    tag,
    attackerHp: 20,
    main: strike('Первый удар', 5, { firstStrike: true }),
    primary: {
      hp: 2,
      name: 'Кёфер Модификация С',
      abilities: [{ name: 'СМЕРТЕЛЬНЫЙ ФИНАЛ', text: '' }],
    },
    third: withDalmar
      ? {
          hp: 20,
          abilities: [{ name: 'ПОДРЫВ МИНЫ', text: '' }],
        }
      : undefined,
    player2NoktiisFaith: faith,
    player2FaithMarkers: faith,
  });

// 16. «Подрыв Мины»: при гибели Кёфера открывается окно оплаты 2 Веры
//     Смерти; оплата выполняет «Взрыв» и тратит Веру.
const minePay = mineScenario('mine-pay', 2, true);
assert(
  minePay.pendingAbilityChoice?.id === 'mineExplosion',
  'Окно «Подрыва Мины» не открылось',
);
const minePayAttackerHp = minePay.attacker.hp;
const mineRandom = Math.random;
Math.random = () => 0;
useGameStore.getState().resolveAbilityChoice('pay');
Math.random = mineRandom;
const minePaid = useGameStore.getState();
assert(
  minePaid.pendingAbilityChoice === null,
  'Окно «Подрыва Мины» не закрылось после оплаты',
);
assert(
  minePaid.faithByDomain.player2.noktiis === 0 &&
    minePaid.faithMarkers.player2 === 0,
  'Оплата «Подрыва Мины» не списала 2 Веры Смерти',
);
assert(
  minePaid.logs.some(entry => /«Взрыв»/.test(entry.text)),
  '«Взрыв» не отыгран после оплаты',
);
const minePaidAttacker = minePaid.units.find(
  unit => unit.id === minePay.attacker.id,
)!;
assert(
  minePaidAttacker.hp < minePayAttackerHp,
  'Второй «Взрыв» не нанёс урон',
);

// 17. Отказ от «Подрыва Мины» не тратит Веру и не взрывает поле.
const mineDecline = mineScenario('mine-decline', 2, true);
assert(
  mineDecline.pendingAbilityChoice?.id === 'mineExplosion',
  'Окно «Подрыва Мины» не открылось для отказа',
);
useGameStore.getState().resolveAbilityChoice('decline');
const mineDeclined = useGameStore.getState();
assert(
  mineDeclined.faithByDomain.player2.noktiis === 2 &&
    mineDeclined.faithMarkers.player2 === 2,
  'Отказ от «Подрыва Мины» списал Веру',
);
assert(
  mineDeclined.pendingAbilityChoice === null,
  'Окно «Подрыва Мины» не закрылось после отказа',
);
const mineDeclinedAttacker = mineDeclined.units.find(
  unit => unit.id === mineDecline.attacker.id,
)!;
assert(
  mineDeclinedAttacker.hp === mineDecline.attacker.hp,
  '«Взрыв» отыгран несмотря на отказ',
);

// 18. Без Дальмара или без 2 Веры Смерти окно «Подрыва Мины» не открывается.
const noMineEngineer = mineScenario('mine-no-engineer', 2, false);
assert(
  noMineEngineer.pendingAbilityChoice === null,
  '«Подрыв Мины» открылся без Дальмара',
);
const noMineFaith = mineScenario('mine-no-faith', 0, true);
assert(
  noMineFaith.pendingAbilityChoice === null,
  '«Подрыв Мины» открылся без 2 Веры Смерти',
);

console.log('first-strike-rules-smoke: ok');
