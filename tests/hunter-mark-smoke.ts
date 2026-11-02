/**
 * «Метка Охотника»: выбор цели вручную после Расстановки и разные
 * пороги/награды по текстам карт.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import {
  applyHunterMarkKill,
  hunterMarkProfile,
  useGameStore,
} from '../src/store/gameStore';
import type { Unit } from '../src/types/game';

const profileUnit = (name: string, text: string): Unit =>
  ({
    id: name,
    name,
    abilities: [{ name: 'МЕТКА ОХОТНИКА', text }],
  }) as Unit;

const keld = hunterMarkProfile(
  profileUnit(
    'Охотник Кельда',
    'После расстановки выберите вражескую Миниатюру на игровом поле (стоимостью не менее 10) целью этого Охотника. Убив ее Охотником, выбравшим ее целью, получите 2 зелёный кристалл.',
  ),
);
if (
  keld.minPoints !== 10 ||
  keld.reward.rouna !== 2 ||
  keld.reward.noktiis !== undefined
) {
  throw new Error('Неверный профиль Охотника Кельда');
}

const naatli = hunterMarkProfile(
  profileUnit(
    "На'атли Дикая Охотница",
    'После расстановки выберите вражескую Миниатюру (стоимостью не менее 5) целью этого Охотника. Убив ее Охотником, выбравшим ее целью, получите 2 зелёный ромб.',
  ),
);
if (
  naatli.minPoints !== 5 ||
  naatli.reward.rouna !== 2 ||
  naatli.reward.noktiis !== undefined
) {
  throw new Error('Неверный профиль На’атли: награда должна быть Верой Жизни');
}

const blackthorn = hunterMarkProfile(
  profileUnit(
    'Охотник Терновника',
    'После расстановки выберите вражескую Миниатюру на игровом поле (стоимостью не менее 5) целью этого Охотника. Убив ее Охотником, выбравшим ее целью, получите 1 зелёный кристалл и 1 чёрный кристалл.',
  ),
);
if (
  blackthorn.minPoints !== 5 ||
  blackthorn.reward.rouna !== 1 ||
  blackthorn.reward.noktiis !== 1
) {
  throw new Error('Неверный профиль Охотника Терновника');
}

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const rewardHunter = {
  ...base.units.find(unit => unit.player === 'player1')!,
  name: "На'атли Дикая Охотница",
  abilities: [
    {
      name: 'МЕТКА ОХОТНИКА',
      text: 'После расстановки выберите вражескую Миниатюру (стоимостью не менее 5) целью этого Охотника. Убив ее Охотником, выбравшим ее целью, получите 2 зелёный ромб.',
    },
  ],
  hunterMarkTargetId: base.units.find(unit => unit.player === 'player2')!.id,
  hunterMarkClaimed: false,
};
const rewardTarget = {
  ...base.units.find(unit => unit.player === 'player2')!,
  hp: 0,
  dead: true,
};
const reward = applyHunterMarkKill(rewardHunter, rewardTarget, {
  units: [rewardHunter, rewardTarget],
  stats: base.stats,
  faithMarkers: { ...base.faithMarkers },
  faithByDomain: base.faithByDomain,
});
if (!reward) throw new Error('Награда «Метки Охотника» не применилась');
if (
  reward.faithMarkers[rewardHunter.player] !==
    base.faithMarkers[rewardHunter.player] + 2 ||
  reward.faithByDomain[rewardHunter.player].rouna !==
    (base.faithByDomain[rewardHunter.player].rouna ?? 0) + 2 ||
  !reward.units.find(unit => unit.id === rewardHunter.id)?.hunterMarkClaimed
) {
  throw new Error('На’атли не получила 2 ромба Веры Жизни за отмеченную цель');
}
const blackthornHunter = {
  ...rewardHunter,
  name: 'Охотник Терновника',
  abilities: [
    {
      name: 'МЕТКА ОХОТНИКА',
      text: 'После расстановки выберите вражескую Миниатюру на игровом поле (стоимостью не менее 5) целью этого Охотника. Убив ее Охотником, выбравшим ее целью, получите 1 зелёный кристалл и 1 чёрный кристалл.',
    },
  ],
};
const blackthornReward = applyHunterMarkKill(blackthornHunter, rewardTarget, {
  units: [blackthornHunter, rewardTarget],
  stats: base.stats,
  faithMarkers: { ...base.faithMarkers },
  faithByDomain: base.faithByDomain,
});
if (!blackthornReward) {
  throw new Error('Награда Охотника Терновника не применилась');
}
if (
  blackthornReward.faithByDomain[blackthornHunter.player].rouna !==
    (base.faithByDomain[blackthornHunter.player].rouna ?? 0) + 1 ||
  blackthornReward.faithByDomain[blackthornHunter.player].noktiis !==
    (base.faithByDomain[blackthornHunter.player].noktiis ?? 0) + 1
) {
  throw new Error(
    'Охотник Терновника должен получить 1 Веру Жизни и 1 Веру Смерти',
  );
}
const hunterBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const secondTargetBase = base.units.filter(
  unit => unit.player === 'player2',
)[1]!;
const hunter = {
  ...hunterBase,
  name: 'На’атли Дикая Охотница',
  points: 30,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  abilities: [
    {
      name: 'МЕТКА ОХОТНИКА',
      text: 'После расстановки выберите вражескую Миниатюру (стоимостью не менее 5) целью этого Охотника. Убив ее Охотником, выбравшим ее целью, получите 2 зелёный ромб.',
    },
  ],
};
const eligible = {
  ...targetBase,
  name: 'Достойная цель',
  points: 6,
  deployed: true,
  reserve: false,
  hp: 5,
  maxHp: 5,
  abilities: [],
};
const tooCheap = {
  ...secondTargetBase,
  name: 'Дешёвая цель',
  points: 4,
  deployed: true,
  reserve: false,
  hp: 5,
  maxHp: 5,
  abilities: [],
};

store.setState({
  units: base.units.map(unit =>
    unit.id === hunter.id
      ? hunter
      : unit.id === eligible.id
        ? eligible
        : unit.id === tooCheap.id
          ? tooCheap
          : { ...unit, deployed: true, reserve: false, hp: 1, maxHp: 1 },
  ),
  setupStage: 'deployment',
  scenarioRolesReady: false,
  hunterMarksReady: false,
  pendingScenarioRole: null,
  pendingHunterMark: null,
  pendingMulLink: null,
  deployingPlayer: null,
  whirlwinds: [],
});

store.getState().finishDeployment();

const pending = store.getState().pendingHunterMark;
if (!pending || pending.unitId !== hunter.id) {
  throw new Error('После Расстановки не открылся ручной выбор «Метки Охотника»');
}
if (pending.minPoints !== 5) {
  throw new Error('В окне выбора указан неверный порог стоимости');
}
if (
  !pending.candidates.some(candidate => candidate.id === eligible.id) ||
  pending.candidates.some(candidate => candidate.id === tooCheap.id)
) {
  throw new Error('Список целей «Метки Охотника» отфильтрован неверно');
}

store.getState().chooseHunterMark(eligible.id);
const afterChoice = store.getState();
const chosen = afterChoice.units.find(unit => unit.id === hunter.id);
if (chosen?.hunterMarkTargetId !== eligible.id) {
  throw new Error('Выбранная цель «Метки Охотника» не сохранилась');
}
if (afterChoice.pendingHunterMark) {
  throw new Error('Окно «Метки Охотника» не закрылось после выбора');
}

console.log('hunter-mark-smoke: ok');
