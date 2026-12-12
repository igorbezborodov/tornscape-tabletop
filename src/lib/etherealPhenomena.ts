/**
 * Карты Эфирных Явлений (глава «Эфирные Вихри»).
 *
 * Колода содержит 16 уникальных карт. У каждой карты два эффекта:
 * положительный (белая половина) и отрицательный (чёрная половина). Какая
 * сторона срабатывает, определяет таблица «Эфирных Явлений» по Приверженности
 * Вихря и типу взаимодействия.
 */

import { shuffle } from './shuffle';
import type {
  DomainSlug,
  HexCoord,
  PlayerId,
  StateMarker,
  Unit,
} from '../types/game';
import { STATE_DIE_FACES } from '../types/game';

export type EtherealPhenomenonSlug =
  | 'wandering_fire'
  | 'air_circulation'
  | 'destructive_fog'
  | 'brazier'
  | 'crystal_doppelganger'
  | 'maze'
  | 'pool_of_time'
  | 'portal'
  | 'dance_of_thorns'
  | 'flow_of_chaos'
  | 'ethereal_tornado'
  | 'hands_of_protection'
  | 'source'
  | 'web_of_lightning'
  | 'mirror_of_fates'
  | 'earth_bonds';

export type EtherealSide = 'positive' | 'negative';

export type EtherealInteraction =
  | 'researchSuccess'
  | 'researchFailure'
  | 'vortexHit';

export type EtherealAllegiance = 'allied' | 'neutral' | 'hostile';

export type EtherealPhenomenon = {
  slug: EtherealPhenomenonSlug;
  name: string;
  positive: string;
  negative: string;
};

export const ETHEREAL_PHENOMENA: Record<
  EtherealPhenomenonSlug,
  EtherealPhenomenon
> = {
  wandering_fire: {
    slug: 'wandering_fire',
    name: 'Блуждающий Огонь',
    positive: 'Исследователь перемещается на дистанцию Шага или меньше.',
    negative:
      'Все миниатюры в пределах 1 Гексона от Вихря получают 1 урон.',
  },
  air_circulation: {
    slug: 'air_circulation',
    name: 'Воздуховорот',
    positive: 'Исследователь перемещается в пределах 1 Гексона от Вихря.',
    negative: 'Исследователь получает 2 урона.',
  },
  destructive_fog: {
    slug: 'destructive_fog',
    name: 'Губительный Туман',
    positive:
      'Все Пехотные Союзники в пределах 2 Гексонов от Вихря могут совершить движение на 1 Гекс.',
    negative: 'Исследователь получает маркер Отравление.',
  },
  brazier: {
    slug: 'brazier',
    name: 'Жаровня',
    positive:
      'Все Союзники [Живой] в пределах 1 Гексона от Исследователя получают +1 Жизнь.',
    negative: 'Исследователь получает маркер Горение.',
  },
  crystal_doppelganger: {
    slug: 'crystal_doppelganger',
    name: 'Кристальный Двойник',
    positive:
      'Создать копию Исследователя в пределах 1 Гексона от Вихря и совершить ей Атаку по врагу, если это возможно. Затем копия исчезает.',
    negative:
      'Исследователь совершает Атаку Ближнего Боя, выбрав целью себя самого.',
  },
  maze: {
    slug: 'maze',
    name: 'Лабиринт',
    positive:
      'Игрок, контролирующий Исследователя, получает один Маркер-Кристалл Веры любого Домена.',
    negative: 'Исследователь получает маркер Паника и 1 урон.',
  },
  pool_of_time: {
    slug: 'pool_of_time',
    name: 'Омут Времен',
    positive:
      'После завершения Активации Исследователь сразу же реактивируется, получая только один Маркер Времени.',
    negative:
      'Исследователь перемещается на Гекс, с которого начинал Активацию, и получает 1 урон.',
  },
  portal: {
    slug: 'portal',
    name: 'Портал',
    positive:
      'Исследователь перемещается в смежный Гекс от любого Эфирного Вихря.',
    negative:
      'Враг перемещает Исследователя в смежный Гекс от любого Вихря. Исследователь не получает Свободных Атак при перемещении.',
  },
  dance_of_thorns: {
    slug: 'dance_of_thorns',
    name: 'Танец Шипов',
    positive: 'Убрать Маркер Состояния с Союзника в пределах 3 Гексонов от Вихря.',
    negative: 'Исследователь получает маркер Кровотечение.',
  },
  flow_of_chaos: {
    slug: 'flow_of_chaos',
    name: 'Течение Хаоса',
    positive:
      'Совершить движение любого Эфирного Вихря на поле по правилам Движения Вихрей.',
    negative:
      'Совершить бросок двух Кубиков Состояний. Исследователь получает выпавшие значения как Маркеры Состояния.',
  },
  ethereal_tornado: {
    slug: 'ethereal_tornado',
    name: 'Эфирный Смерч',
    positive:
      'Совершить бросок Кубика Состояний. Враг в пределах 2 Гексонов от Вихря получает выпавшее значение как Маркер Состояния.',
    negative:
      'Исследователь теряет Маркер Времени; если все его Маркеры Времени израсходованы, он получает 3 урона.',
  },
  hands_of_protection: {
    slug: 'hands_of_protection',
    name: 'Длани Защиты',
    positive:
      'Можете совершить Лечение Союзника [Живой] в этом Вихре или в пределах 3 Гексонов от него: 3 кубика Атаки — +1 Жизнь за каждый успех.',
    negative:
      'Оппонент может совершить Лечение любой миниатюры [Живой] в этом Вихре или в пределах 3 Гексонов от него: 3 кубика Атаки — +1 Жизнь за каждый успех.',
  },
  source: {
    slug: 'source',
    name: 'Источник',
    positive:
      'Исследователь получает +1 Маркер Времени до конца Активации.',
    negative:
      'Вы теряете 1 Маркер-Кристалл Веры. Если это невозможно, исследователь получает 2 Урона Холодом.',
  },
  web_of_lightning: {
    slug: 'web_of_lightning',
    name: 'Паутина Молний',
    positive:
      'Можете выбрать Врага в этом Вихре или в пределах 3 Гексонов от него. Он получает 1 Электрического Урона и Маркер Оглушение.',
    negative:
      'Исследователь получает 1 Электрического Урона и Маркер Оглушение.',
  },
  mirror_of_fates: {
    slug: 'mirror_of_fates',
    name: 'Зеркало Судеб',
    positive:
      'Посмотрите верхнюю Карту Бога в своей колоде и колоде оппонента. Можете положить одну из них вниз колоды.',
    negative:
      'Сбросьте 1 Карту Бога с руки в сброс. Если это невозможно, исследователь получает 2 Ядовитого Урона.',
  },
  earth_bonds: {
    slug: 'earth_bonds',
    name: 'Оковы Земли',
    positive:
      'Можете поменять Приверженность этого Вихря на Домен, соответствующий Приверженности Исследователя. Исследователь может восстановить 1 Жизнь.',
    negative:
      'Исследователь получает Маркер Замедление и 1 Физического Урона.',
  },
};

/**
 * 16-карточная колода: по одной копии каждого уникального явления.
 * Карты не смешиваются с другими колодами и всегда возвращаются после розыгрыша.
 */
export const ETHEREAL_DECK: EtherealPhenomenonSlug[] = [
  'wandering_fire',
  'air_circulation',
  'destructive_fog',
  'brazier',
  'crystal_doppelganger',
  'maze',
  'pool_of_time',
  'portal',
  'dance_of_thorns',
  'flow_of_chaos',
  'ethereal_tornado',
  'hands_of_protection',
  'source',
  'web_of_lightning',
  'mirror_of_fates',
  'earth_bonds',
];

export type EtherealDraw = {
  id: string;
  card: EtherealPhenomenonSlug;
  side: EtherealSide;
  /** Проверка «Сферы Поглощения» уже предложена для этого эффекта. */
  cancellationChecked?: boolean;
};

export type EtherealContext = {
  unitId: string;
  player: PlayerId;
  whirlwindId: string;
  source: EtherealInteraction;
  /** Домен, который Исследователь отыгрывает при взаимодействии. */
  domain?: DomainSlug;
  /** Активная миниатюра, если взаимодействие произошло во время Активации. */
  activeUnitId?: string;
  /** Позиция Вихря на момент взаимодействия (Вихрь мог быть убран). */
  whirlwindPosition?: HexCoord;
  /** Стартовый Гекс и ориентация Активации для «Омута Времён». */
  startPosition?: HexCoord;
  startOrientation?: number;
  /** Опустевший Вихрь убирается после розыгрыша карт (Шаг 3 Исследования). */
  removeWhirlwindAfter?: boolean;
};

export type EtherealPendingAttack = {
  copy: Unit;
  targetId: string;
  cardName: string;
  /** Отрицательный эффект: Исследователь атакует себя, копии нет. */
  selfAttack?: boolean;
};

export type EtherealState = {
  deck: EtherealPhenomenonSlug[];
  /** Вытянутые карты, которые вернутся в колоду после разрешения всей пачки. */
  unreturned: EtherealPhenomenonSlug[];
  /** Очередь карт: сначала положительные эффекты, затем отрицательные. */
  draws: EtherealDraw[];
  context: EtherealContext | null;
  resolving: boolean;
  /** Атака Кристального Двойника ждёт выбора Защиты/Уклонения. */
  pendingAttack?: EtherealPendingAttack | null;
  /** Временная Активация Кристального Двойника. */
  copyActivation?: { copyId: string } | null;
};

let drawCounter = 0;

export const makeEtherealDraw = (
  card: EtherealPhenomenonSlug,
  side: EtherealSide,
): EtherealDraw => {
  drawCounter += 1;
  return { id: `eth-${drawCounter.toString(36)}`, card, side };
};

export const shuffleEtherealDeck = (deck = ETHEREAL_DECK, random = Math.random): EtherealPhenomenonSlug[] =>
  shuffle(deck, random);

export const emptyEtherealState = (): EtherealState => ({
  deck: shuffleEtherealDeck(),
  unreturned: [],
  draws: [],
  context: null,
  resolving: false,
  pendingAttack: null,
  copyActivation: null,
});

/**
 * Таблица Эфирных Явлений: сколько карт взять и какие стороны разыграть.
 */
export const etherealTable = (
  allegiance: EtherealAllegiance,
  interaction: EtherealInteraction,
): EtherealSide[] => {
  if (allegiance === 'allied') {
    if (interaction === 'researchSuccess') return ['positive', 'positive'];
    if (interaction === 'researchFailure') return ['positive'];
    return ['positive', 'negative'];
  }
  if (allegiance === 'neutral') {
    if (interaction === 'researchSuccess') return ['positive'];
    if (interaction === 'researchFailure') return ['positive', 'negative'];
    return ['negative'];
  }
  if (interaction === 'researchSuccess') return ['positive', 'negative'];
  if (interaction === 'researchFailure') return ['negative'];
  return ['negative', 'negative'];
};

const ETHEREAL_SIDE_RANK: Record<EtherealSide, number> = {
  positive: 0,
  negative: 1,
};

/**
 * Очередь розыгрыша Карт Эфирных Явлений: сначала все положительные
 * эффекты, затем отрицательные. Внутри каждой группы сохраняется порядок
 * взятия карт из колоды.
 */
export const orderEtherealDraws = (draws: EtherealDraw[]): EtherealDraw[] =>
  draws
    .map((draw, index) => ({ draw, index }))
    .sort(
      (a, b) =>
        ETHEREAL_SIDE_RANK[a.draw.side] - ETHEREAL_SIDE_RANK[b.draw.side] ||
        a.index - b.index,
    )
    .map(({ draw }) => draw);

/** Бросок Кубика Состояний: номер грани и соответствующий Маркер. */
export const rollStateDie = (): { face: number; marker: StateMarker } => {
  const index = Math.floor(Math.random() * STATE_DIE_FACES.length);
  return {
    face: index + 1,
    marker: STATE_DIE_FACES[index] ?? 'poisoned',
  };
};

/** Бросок Кубика Состояний: только выпавший Маркер. */
export const rollStateMarker = (): StateMarker => rollStateDie().marker;

export const etherealCardFor = (draw: EtherealDraw): EtherealPhenomenon =>
  ETHEREAL_PHENOMENA[draw.card];
