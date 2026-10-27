/**
 * Карты Эфирных Явлений (глава «Эфирные Вихри»).
 *
 * Колода содержит 16 карт. В официальном тексте правил описаны 11 уникальных
 * явлений; точное количество повторных копий в опубликованных материалах не
 * приведено. Базовые пять явлений добавлены вторыми копиями — если появится
 * официальный состав колоды, достаточно изменить `ETHEREAL_DECK`.
 *
 * У каждой карты два эффекта: положительный (белая половина) и отрицательный
 * (чёрная половина). Какая сторона срабатывает, определяет таблица
 * «Эфирных Явлений» по Приверженности Вихря и типу взаимодействия.
 */

import type { DomainSlug, HexCoord, PlayerId, StateMarker } from '../types/game';
import { STATE_MARKER_ORDER } from '../types/game';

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
  | 'ethereal_tornado';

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
};

/**
 * 16-карточная колода. Пять базовых явлений встречаются дважды.
 * Карты не смешиваются с другими колодами и всегда возвращаются после розыгрыша.
 */
export const ETHEREAL_DECK: EtherealPhenomenonSlug[] = [
  'wandering_fire',
  'wandering_fire',
  'air_circulation',
  'air_circulation',
  'destructive_fog',
  'destructive_fog',
  'brazier',
  'brazier',
  'crystal_doppelganger',
  'crystal_doppelganger',
  'maze',
  'pool_of_time',
  'portal',
  'dance_of_thorns',
  'flow_of_chaos',
  'ethereal_tornado',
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

export type EtherealState = {
  deck: EtherealPhenomenonSlug[];
  /** Вытянутые карты, которые вернутся в колоду после разрешения всей пачки. */
  unreturned: EtherealPhenomenonSlug[];
  /** Очередь карт: разрешается сверху вниз, в порядке взятия. */
  draws: EtherealDraw[];
  context: EtherealContext | null;
  resolving: boolean;
};

let drawCounter = 0;

export const makeEtherealDraw = (
  card: EtherealPhenomenonSlug,
  side: EtherealSide,
): EtherealDraw => {
  drawCounter += 1;
  return { id: `eth-${drawCounter.toString(36)}`, card, side };
};

export const shuffleEtherealDeck = (deck = ETHEREAL_DECK): EtherealPhenomenonSlug[] =>
  [...deck].sort(() => Math.random() - 0.5);

export const emptyEtherealState = (): EtherealState => ({
  deck: shuffleEtherealDeck(),
  unreturned: [],
  draws: [],
  context: null,
  resolving: false,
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

/** Бросок Кубика Состояний: одно из шести значений. */
export const rollStateMarker = (): StateMarker =>
  STATE_MARKER_ORDER[Math.floor(Math.random() * STATE_MARKER_ORDER.length)];

export const etherealCardFor = (draw: EtherealDraw): EtherealPhenomenon =>
  ETHEREAL_PHENOMENA[draw.card];
