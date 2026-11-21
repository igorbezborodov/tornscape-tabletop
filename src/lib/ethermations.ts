/**
 * Карты Случайных Эфирнаций Харгала.
 *
 * По правилам миниатюра со способностью «Случайные Эфирнации» имеет колоду
 * из пяти карт. В начале Хода контролирующий игрок берёт верхнюю карту, её
 * действия добавляются к действиям Харгала, а в конце Хода карта
 * замешивается обратно. Три строки на карте — три уровня действия с
 * напечатанной дистанцией и стоимостью Веры.
 */
import type { ActionTile } from '../types/game';

export type EthermationCardSlug =
  | 'fury'
  | 'chaos'
  | 'ether_stomp'
  | 'hunger_kindling'
  | 'great_feast';

export type EthermationRow = {
  range: number;
  faithCost: number;
  text: string;
  target: 'broomgarAlly' | 'enemy' | 'vepr';
  targets?: number;
  moveRange?: number;
  stateDice?: number;
};

export type EthermationCard = {
  slug: EthermationCardSlug;
  name: string;
  rows: [EthermationRow, EthermationRow, EthermationRow];
};

export const ETHERMATION_CARDS: Record<EthermationCardSlug, EthermationCard> = {
  fury: {
    slug: 'fury',
    name: 'ЯРОСТЬ',
    rows: [
      {
        range: 3,
        faithCost: 0,
        target: 'broomgarAlly',
        text: 'Совместная активация с союзником [Брумгар].',
      },
      {
        range: 3,
        faithCost: 1,
        target: 'broomgarAlly',
        text: 'Совместная активация с союзником [Брумгар]. Этот союзник получает: может совершить движение на дистанцию 7 Гексов, после чего использовать Действие Атака Ближнего Боя.',
      },
      {
        range: 3,
        faithCost: 2,
        target: 'broomgarAlly',
        text: 'Совместная активация с союзником [Брумгар]. Этот союзник получает +1 [красный кубик] к Атакам Ближнего Боя и: может совершить движение на дистанцию 7 Гексов, после чего использовать Действие Атака Ближнего Боя.',
      },
    ],
  },
  chaos: {
    slug: 'chaos',
    name: 'ХАОС',
    rows: [
      {
        range: 3,
        faithCost: 0,
        target: 'enemy',
        stateDice: 1,
        text: 'Совершите бросок 1 Кубика Состояний. Враг получает выпавшее значение как Маркер Состояния.',
      },
      {
        range: 3,
        faithCost: 0,
        target: 'enemy',
        stateDice: 2,
        text: 'Совершите бросок 2 Кубиков Состояний. Враг получает выпавшие значения как Маркеры Состояния.',
      },
      {
        range: 3,
        faithCost: 0,
        target: 'enemy',
        stateDice: 3,
        text: 'Совершите бросок 3 Кубиков Состояний. Враг получает выпавшие значения как Маркеры Состояния.',
      },
    ],
  },
  ether_stomp: {
    slug: 'ether_stomp',
    name: 'ЭФИРНЫЙ ТОПОТ',
    rows: [
      {
        range: 2,
        faithCost: 0,
        target: 'vepr',
        text: 'Реактивация Вепря Разгула.',
      },
      {
        range: 3,
        faithCost: 0,
        target: 'vepr',
        text: 'Реактивация Вепря Разгула.',
      },
      {
        range: 4,
        faithCost: 0,
        target: 'vepr',
        text: 'Реактивация Вепря Разгула.',
      },
    ],
  },
  hunger_kindling: {
    slug: 'hunger_kindling',
    name: 'РАЗЖИГАНИЕ ГОЛОДА',
    rows: [
      {
        range: 3,
        faithCost: 0,
        target: 'broomgarAlly',
        moveRange: 2,
        text: 'Союзник [Брумгар] получает статус Голод. Переместите его на дистанцию до 2 Гексов.',
      },
      {
        range: 3,
        faithCost: 0,
        target: 'broomgarAlly',
        moveRange: 4,
        text: 'Союзник [Брумгар] получает статус Голод. Переместите его на дистанцию до 4 Гексов.',
      },
      {
        range: 3,
        faithCost: 0,
        target: 'broomgarAlly',
        moveRange: 5,
        text: 'Союзник [Брумгар] получает статус Голод. Переместите его на дистанцию до 5 Гексов.',
      },
    ],
  },
  great_feast: {
    slug: 'great_feast',
    name: 'ВЕЛИКИЙ ПИР',
    rows: [
      {
        range: 2,
        faithCost: 0,
        target: 'broomgarAlly',
        targets: 1,
        text: 'Один союзник [Брумгар] получает статус Разгул и теряет Маркер Состояния.',
      },
      {
        range: 2,
        faithCost: 0,
        target: 'broomgarAlly',
        targets: 2,
        text: 'Два союзника [Брумгар] получают статус Разгул и теряют Маркер Состояния.',
      },
      {
        range: 2,
        faithCost: 0,
        target: 'broomgarAlly',
        targets: 3,
        text: 'Три союзника [Брумгар] получают статус Разгул и теряют Маркер Состояния.',
      },
    ],
  },
};

export const ETHERMATION_SLUGS = Object.keys(
  ETHERMATION_CARDS,
) as EthermationCardSlug[];

const ROMAN = ['I', 'II', 'III'];

export const ethermationActionTiles = (slug: EthermationCardSlug): ActionTile[] => {
  const card = ETHERMATION_CARDS[slug];
  return card.rows.map((row, index) => {
    const tier = index + 1;
    // Три уровня: 1 ОД, 2 ОД и 2 ОД + 2 красных кристалла.
    // У «Ярости» второй уровень дополнительно требует 1 кристалл.
    const timeCost = tier === 1 ? 1 : 2;
    const faithAmount =
      row.faithCost > 0 ? row.faithCost : tier === 3 ? 2 : 0;
    const faith =
      faithAmount > 0
        ? { faithCost: { domain: 'otraaks' as const, amount: faithAmount } }
        : {};
    return {
      id: `ether:${slug}:${tier}`,
      name: `${card.name} ${ROMAN[index]}`,
      kind: 'special',
      timeCost,
      range: row.range,
      pool: { attack: 0, mastery: 0, agility: 0 },
      ...faith,
      ethermation: {
        card: slug,
        tier,
        target: row.target,
        ...(row.targets ? { targets: row.targets } : {}),
        ...(row.moveRange ? { moveRange: row.moveRange } : {}),
        ...(row.stateDice ? { stateDice: row.stateDice } : {}),
      },
      description: `${
        faithAmount > 0 ? `Стоимость Веры: ${faithAmount}. ` : ''
      }${row.text}`,
    };
  });
};

export const isEthermationTile = (tile: ActionTile): boolean =>
  Boolean(tile.ethermation);
