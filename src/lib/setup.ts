/**
 * Подготовка Игрового Поля по правилам (structure_game.txt, scenario.txt).
 *
 * Шаг 1 «Подготовка к игре»: игроки выбирают Сценарий и располагают на поле
 * все необходимые элементы согласно «Схеме Расстановки» карточки сценария:
 *  - Элементы Ландшафта (Объёмный и Опасный);
 *  - Эфирные Вихри (с указанным запасом Эфира);
 *  - Маркеры Сценария (Переносимые / Связанные / Пленники / Общие);
 *  - Зоны Расстановки обоих игроков.
 *
 * Шаг 3 «Расстановка»: Атакующий Игрок выбирает одну из двух зон, после чего
 * игроки поочерёдно выставляют по одной Миниатюре. Здесь же описаны
 * геометрические проверки зоны (`zoneHexKeys`, `fitsInZone`).
 *
 * Схемы заданы декларативно, потому что картинки схем в правилах — растровые:
 * каждая схема описывает состав элементов и их взаимное расположение
 * (центр / кольцо вокруг центра / половины поля / зоны расстановки).
 */

import type {
  DeploymentZone,
  DeploymentZoneId,
  HexCoord,
  MiniSize,
  PlayerId,
  ScenarioArtifactId,
  ScenarioMarker,
  ScenarioMarkerKind,
  TerrainData,
  TerrainType,
  Whirlwind,
} from '../types/game';
import { hexKey, hexToPixel, hexesOfHexson } from './hex';
import { footprintFor } from './footprint';
import { createWhirlwind } from './whirlwinds';
import type { ScenarioId } from './scenarios';
import { SCENARIO_LAYOUTS, SCENARIO_MARKERS, type ScenarioZoneAxis } from './scenarioLayouts';

/** Где именно схема сценария размещает группу маркеров. */
export type MarkerPlacement =
  /** Центральный Гексон поля. */
  | 'center'
  /** Кольцо Гексонов вокруг центрального. */
  | 'innerRing'
  /** Половина маркеров в западной части поля, половина — в восточной. */
  | 'splitSides'
  /** Внутри Зон Расстановки (по одному на зону). */
  | 'zones';

export type MarkerSpec = {
  kind: ScenarioMarkerKind;
  count: number;
  placement: MarkerPlacement;
  /** Владелец маркера по схеме (сценарии 6 и 14 размечают стороны цветом). */
  owner?: PlayerId | null;
  isWell?: boolean;
  isPortal?: boolean;
  portalPairId?: string;
  /** Подпись для легенды поля. */
  label: string;
};

/** «Схема Расстановки» сценария. */
export type ScenarioScheme = {
  /** Доля ширины поля (по горизонтали) под каждую Зону Расстановки. */
  zoneShare: number;
  /** Вид Объёмного Ландшафта схемы: все элементы одного вида (правило игры). */
  coverKind: 'ruins' | 'etherCrystals';
  coverCount: number;
  /** Опасный Ландшафт схемы: вид и число Гексонов. */
  hazard: { kind: TerrainType; count: number } | null;
  /** Эфирные Вихри на начало игры. */
  whirlwinds: { count: number; ether: number; maelstrom?: boolean; special?: boolean };
  markers: MarkerSpec[];
  /** Специальные правила сценария, влияющие на подготовку и ход партии. */
  notes: string[];
};

/** Маркер-пленник схемы: «Общий Маркер» со сторонами доменов. */
const PRISONERS = (count: number): MarkerSpec => ({
  kind: 'prisoner',
  count,
  placement: 'splitSides',
  owner: null,
  label: 'Пленник («Общий Маркер»)',
});

export const SCENARIO_SCHEMES: Record<ScenarioId, ScenarioScheme> = {
  meetingEngagement: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'quicksand', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [],
    notes: ['В сценарии нет специальных правил: расположите ландшафт по схеме и начинайте игру.'],
  },

  lostRelic: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 4,
    hazard: { kind: 'flame', count: 3 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [
      {
        kind: 'common',
        count: 4,
        placement: 'innerRing',
        owner: null,
        label: 'Хранилище реликвии (4 маркера, по одному на Домен)',
      },
    ],
    notes: [
      'Перед началом перемешайте четыре Маркера Сценария (по одному каждого Домена) стороной «Общий Маркер» вверх.',
      'Как только стартовый Эфирный Вихрь теряет последнюю единицу Эфира, положите случайный Маркер в любой Гекс его Гексона.',
      'Действие «Взять Предмет» переворачивает Маркер: «Маркер Торгвара» становится Переносимым, любой другой убирается с поля.',
    ],
  },

  rescue: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 2,
    hazard: { kind: 'swamp', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [PRISONERS(3)],
    notes: [
      'Три Маркера Сценария «Общий Маркер» считаются Пленниками.',
      'Контроль над Пленником даёт Миниатюра, связанная с ним.',
      'Убийство Пленника приносит игроку −2 ПО.',
    ],
  },

  bloodAndFlame: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'flame', count: 5 },
    whirlwinds: { count: 4, ether: 3 },
    markers: [],
    notes: [
      'После расстановки каждый игрок назначает Лейтенанта: Миниатюра не менее 20 очков, не Лидер и не Огромная.',
      'Затем каждый игрок назначает Сержанта: Миниатюра не менее 10 очков, не Лидер, не Лейтенант и не Огромная.',
      'Если подходящей Миниатюры нет, Лейтенант или Сержант считается потерянным при подсчёте ПО.',
      'Лейтенант, Сержант и союзники в пределах 1 Гексона от них проходят Тест на Панику автоматически при потере Лидера.',
    ],
  },

  cursedArtifact: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 2,
    hazard: { kind: 'flame', count: 6 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [
      {
        kind: 'portable',
        count: 4,
        placement: 'innerRing',
        owner: null,
        label: 'Проклятый Артефакт (4 маркера, по одному на Домен)',
      },
    ],
    notes: [
      'Один Маркер кладётся на поле стороной «Общий Маркер», остальные отложите не переворачивая.',
      'Маркер — Переносимый: при первом действии «Взять Предмет» переверните его, свойства зависят от Домена.',
      'Если носитель убирается с поля, Маркер остаётся в любом Гексе, который занимала Миниатюра.',
    ],
  },

  otraaksHarvest: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 4,
    hazard: { kind: 'flame', count: 5 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [
      { kind: 'bound', count: 2, placement: 'splitSides', owner: 'player1', label: 'Маркер Торна (Игрок 1)' },
      { kind: 'bound', count: 2, placement: 'splitSides', owner: 'player2', label: 'Маркер Торна (Игрок 2)' },
    ],
    notes: [
      'Четыре Маркера Сценария «Маркер Торна» считаются Связанными Маркерами.',
      'Синие маркеры принадлежат Игроку 1, зелёные — Игроку 2.',
      'Союзная Миниатюра в смежном Гексе может принять урон Маркера на себя.',
    ],
  },

  wildHunt: {
    zoneShare: 0.22,
    coverKind: 'etherCrystals',
    coverCount: 3,
    hazard: { kind: 'quicksand', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [],
    notes: [
      'После расстановки каждый игрок, начиная с того, кто последним выставил все Миниатюры, назначает Цель.',
      'Целью не может быть Лидер Отряда или Миниатюра дешевле 15 Игровых Очков.',
      'Миниатюра-Цель имеет иммунитет к вражеским Картам Богов.',
    ],
  },

  ancientStones: {
    zoneShare: 0.22,
    coverKind: 'etherCrystals',
    coverCount: 4,
    hazard: { kind: 'swamp', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [
      {
        kind: 'portable',
        count: 4,
        placement: 'innerRing',
        owner: null,
        label: 'Камень Древних (Торгвар / Отраакс / Роуна / Ноктиис)',
      },
    ],
    notes: [
      'Каждый Маркер — Переносимый и берётся действием «Взять Предмет».',
      'Пока Миниатюра игрока несёт Маркер, игрок контролирует этот Артефакт.',
    ],
  },

  exodus: {
    zoneShare: 0.22,
    coverKind: 'etherCrystals',
    coverCount: 3,
    hazard: { kind: 'swamp', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [PRISONERS(3)],
    notes: [
      'Три Маркера Сценария «Общий Маркер» считаются Пленниками.',
      'Пленник в вашей Зоне Расстановки приносит +3 ПО.',
      'Убийство Пленника приносит игроку −2 ПО.',
    ],
  },

  godsHearUs: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 2,
    hazard: { kind: 'swamp', count: 6 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [],
    notes: [
      'Каждый раз, когда с Эфирного Вихря снимается последняя единица Эфира, кладите его рядом с собой, а не в сброс.',
      'В конце сценария убранные Вихри подсчитываются для Победных Очков.',
    ],
  },

  embraceOfDeath: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'swamp', count: 8 },
    whirlwinds: { count: 2, ether: 4 },
    markers: [
      {
        kind: 'common',
        count: 1,
        placement: 'center',
        owner: null,
        label: 'Эфирная Нежить (Ноктиис)',
      },
    ],
    notes: [
      'Маркер «Ноктиис» — враждебная обоим игрокам Миниатюра Эфирной Нежити.',
      'Эфирная Нежить имеет «Покров Теней»: дистанционная атака может выбрать её только с 1 Гексона или ближе.',
      'В конце каждого Хода Нежить движется к ближайшей Миниатюре и атакует, если может.',
      'Зона Смертоносного Тумана расширяется: в конце 2–3 ходов 1 Гексон, 4–5 ходов 2 Гексона, 6 хода 3 Гексона от длинных краёв — 2 урона и «Отравлен».',
    ],
  },

  source: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 2,
    hazard: { kind: 'swamp', count: 4 },
    whirlwinds: { count: 6, ether: 3 },
    markers: [
      {
        kind: 'common',
        count: 4,
        placement: 'innerRing',
        owner: null,
        label: 'Эфирный Узел',
      },
    ],
    notes: [
      'Маркеры не являются ни Переносимыми, ни Связанными: Миниатюры могут занимать их Гексы.',
      'Гексоны с Маркером считаются Эфирными Узлами; Вихри не могут их занимать.',
      'В конце сценария Узел захвачен игроком с большей суммой стоимости Миниатюр на Гексоне.',
    ],
  },

  domination: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'quicksand', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [
      { kind: 'common', count: 3, placement: 'innerRing', owner: null, label: 'Маркер Доминации' },
    ],
    notes: [
      'Маркеры нейтральны и не являются Переносимыми или Связанными.',
      'В конце каждого хода Маркер становится союзным, если в его Гексоне только союзные Миниатюры.',
      'Победные Очки за союзные Маркеры начисляются в конце 2, 4 и 6 ходов.',
    ],
  },

  sabotage: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'quicksand', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [
      { kind: 'common', count: 2, placement: 'splitSides', owner: 'player1', label: 'Маркер Саботажа (Игрок 1)' },
      { kind: 'common', count: 2, placement: 'splitSides', owner: 'player2', label: 'Маркер Саботажа (Игрок 2)' },
    ],
    notes: [
      'Две пары Маркеров двух разных Доменов; Вихри не могут занимать их Гексоны.',
      'В конце Шага III игроки выбирают по две союзные Миниатюры с действием «Взять Предмет» и выдают им «Эфирный Заряд».',
      'В конце каждого хода Маркеры с «Эфирным Зарядом» взрываются: Маркер Состояния и 2 урона в Гексоне и в пределах 1 Гексона.',
    ],
  },

  whirlwindHunter: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'quicksand', count: 2 },
    whirlwinds: { count: 3, ether: 3, special: true },
    markers: [],
    notes: [
      'Три Эфирных Вихря с начала игры имеют особые правила: броски приверженности не производятся.',
      'Опустевший Вихрь перестаёт перемещаться в Фазу V и не убирается с поля никакими источниками.',
      'В конце сценария Вихрь без Кристаллов считается захваченным Миниатюрой на его Гексоне.',
    ],
  },

  etherealMaelstrom: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'flame', count: 3 },
    whirlwinds: { count: 3, ether: 3, maelstrom: true },
    markers: [],
    notes: [
      'Эфирный Вихрь в центре поля является Эфирным Смерчем.',
      'При каждом взаимодействии Смерч заново определяет приверженность броском.',
      'В конце хода Смерч делает 2 движения: сначала игрок, выигравший инициативу, затем его оппонент.',
    ],
  },

  etherPossession: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'swamp', count: 3 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [],
    notes: [
      'При первом взаимодействии Миниатюры (не Огромной) с Эфирным Вихрем она становится Первой Целью.',
      'После гибели Первой Цели её владелец назначает Второй Целью ближайшую союзную не-Огромную Миниатюру.',
      'Погибшая Вторая Цель превращается во враждебную обоим игрокам Эфирную Нежить.',
    ],
  },

  breakthrough: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'quicksand', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [],
    notes: [
      '«Засада», «Лесная Засада» и «Атака с Фланга» могут выходить на поле только до 4-го Хода включительно.',
      'ПО за прорыв начисляются по лучшему Гексу, который занимает союзная Миниатюра: в Зоне противника, смежном Гексе или в 1 Гексе от неё.',
    ],
  },

  etherWells: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 2,
    hazard: { kind: 'swamp', count: 3 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [
      {
        kind: 'common',
        count: 2,
        placement: 'splitSides',
        owner: null,
        isWell: true,
        label: 'Эфирный Колодец',
      },
    ],
    notes: [
      'Миниатюры не могут занимать Гекс с Эфирным Колодцем; Вихри не могут входить в такие Гексоны.',
      'Пехота несёт 1 Кристалл Эфира, Крупная Пехота — 2, Большая и Огромная — 3.',
      'Действием «Взять предмет» Кристаллы можно передавать союзнику или сдавать в Эфирный Колодец.',
    ],
  },

  portals: {
    zoneShare: 0.22,
    coverKind: 'ruins',
    coverCount: 3,
    hazard: { kind: 'swamp', count: 2 },
    whirlwinds: { count: 3, ether: 3 },
    markers: [
      {
        kind: 'common',
        count: 1,
        placement: 'splitSides',
        owner: 'player1',
        label: 'Маркер Игрока 1',
      },
      {
        kind: 'common',
        count: 1,
        placement: 'splitSides',
        owner: 'player2',
        label: 'Маркер Игрока 2',
      },
      {
        kind: 'common',
        count: 2,
        placement: 'center',
        owner: null,
        isPortal: true,
        portalPairId: 'torgvar',
        label: 'Портал Торгвара',
      },
    ],
    notes: [
      'Два Портала Торгвара образуют пару: при движении их Гексы считаются смежными, если игрок потратит 1 Маркер Веры.',
      'Огромные Миниатюры игнорируют Порталы.',
      'В конце Шага III две союзные Миниатюры с действием «Взять предмет» получают Эфирные Заряды.',
      'В конце каждого хода Эфирные Заряды в Гексоне с Маркером убираются вместе с этим Маркером; оппонент получает за него ПО.',
    ],
  },
};

export const scenarioScheme = (id: ScenarioId): ScenarioScheme =>
  SCENARIO_SCHEMES[id] ?? SCENARIO_SCHEMES.meetingEngagement;


/**
 * Делит поле на две Зоны Расстановки по горизонтали.
 *
 * Пиксельная координата Гексона линейна по его координатам
 * (`x = size · √3/2 · (2q + r)`), поэтому зоны — это Гексоны у левого и
 * правого края поля. Сетка ромбовидная, и такая полоса повторяет её край.
 */
export const buildDeploymentZones = (
  centers: HexCoord[],
  share = 0.22,
): Record<DeploymentZoneId, HexCoord[]> => {
  if (centers.length === 0) return { west: [], east: [] };

  const withX = centers.map(center => ({ center, x: hexToPixel(center).x }));
  const xs = withX.map(item => item.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const span = maxX - minX || 1;
  const depth = span * share;

  const byX = (a: { x: number; center: HexCoord }, b: { x: number; center: HexCoord }) =>
    a.x - b.x || a.center.r - b.center.r;

  let west = withX.filter(item => item.x <= minX + depth).sort(byX);
  let east = withX.filter(item => item.x >= maxX - depth).sort(byX);

  // Страховка: в крошечной сетке зона не должна оказаться пустой.
  const minimum = Math.min(3, Math.floor(centers.length / 4));
  const sorted = [...withX].sort(byX);
  if (west.length < minimum) west = sorted.slice(0, minimum);
  if (east.length < minimum) east = sorted.slice(sorted.length - minimum);

  return {
    west: west.map(item => item.center),
    east: east.map(item => item.center),
  };
};

/** Гексоны (все 7 гексов) зоны — для подсветки и проверки размера Миниатюры. */
export const zoneHexKeys = (zone: DeploymentZone): Set<string> => {
  const keys = new Set<string>();
  for (const center of zone.hexsons) {
    for (const hex of hexesOfHexson(center)) keys.add(hexKey(hex));
  }
  return keys;
};

/**
 * Проверяет, помещается ли Миниатюра в Зону Расстановки.
 *
 * Миниатюра должна стоять в зоне целиком: крупная пехота — всеми 3 Гексами,
 * большая — всем Гексоном, огромная — всеми 3 Гексонами. Частично выходить
 * за линию расстановки нельзя.
 */
export const fitsInZone = (
  zone: DeploymentZone,
  hex: HexCoord,
  size: string,
  orientation = 0,
): boolean => {
  const keys = zoneHexKeys(zone);
  const centers = new Set(zone.hexsons.map(hexKey));
  // Проверяем именно выбранный якорь, а не ближайший центр зоны: иначе
  // Большая/Огромная Миниатюра могла бы «прилипнуть» к зоне якорем снаружи.
  centers.add(hexKey(hex));
  const footprint = footprintFor(size as MiniSize, hex, orientation, centers);
  return footprint.hexes.every(item => keys.has(hexKey(item)));
};

/** Центральный Гексон поля (по среднему пиксельному положению центров). */
const centralHexsonOf = (centers: HexCoord[]): HexCoord => {
  const points = centers.map(center => ({ center, ...hexToPixel(center) }));
  const avgX = points.reduce((total, item) => total + item.x, 0) / points.length;
  const avgY = points.reduce((total, item) => total + item.y, 0) / points.length;

  let best = centers[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const item of points) {
    const dist = (item.x - avgX) ** 2 + (item.y - avgY) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = item.center;
    }
  }
  return best;
};

const FIELD_ROTATION_DEG = -40;
const rotateAround = (
  point: { x: number; y: number },
  center: { x: number; y: number },
  degrees = FIELD_ROTATION_DEG,
): { x: number; y: number } => {
  const rad = (degrees * Math.PI) / 180;
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: center.y + dx * Math.sin(rad) + dy * Math.cos(rad),
  };
};

const rotationCenterFor = (centers: HexCoord[]): { x: number; y: number } => {
  const points = centers.map(hexToPixel);
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
};

type ScenarioZones = {
  west: HexCoord[];
  east: HexCoord[];
  labels: Record<DeploymentZoneId, string>;
  screen: Array<{ center: HexCoord; x: number; y: number }>;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
};

/** Зоны по схеме: сверху/снизу, слева/справа или по диагонали. */
const buildScenarioZones = (
  centers: HexCoord[],
  axis: ScenarioZoneAxis,
): ScenarioZones => {
  const rotationCenter = rotationCenterFor(centers);
  const screen = centers.map(center => {
    const point = rotateAround(hexToPixel(center), rotationCenter);
    return { center, x: point.x, y: point.y };
  });
  const xs = screen.map(item => item.x);
  const ys = screen.map(item => item.y);
  const bounds = {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
  const spanX = bounds.maxX - bounds.minX || 1;
  const spanY = bounds.maxY - bounds.minY || 1;

  const score = (item: { x: number; y: number }): number => {
    if (axis === 'topBottom') return item.y;
    if (axis === 'leftRight') return item.x;
    return (item.x - bounds.minX) / spanX + (item.y - bounds.minY) / spanY;
  };
  const sorted = [...screen].sort((a, b) => score(a) - score(b));

  let firstCenters: HexCoord[] = [];
  let secondCenters: HexCoord[] = [];

  if (axis === 'topBottom') {
    // Верхняя и нижняя зоны — ровно по одному ряду Гексонов.
    const rows = new Map<number, HexCoord[]>();
    for (const center of centers) {
      const row = 2 * center.q - center.r;
      const list = rows.get(row);
      if (list) list.push(center);
      else rows.set(row, [center]);
    }
    const rowKeys = [...rows.keys()].sort((a, b) => a - b);
    // rowKey растёт снизу вверх по экрану: верхняя зона — последний ряд.
    firstCenters = rows.get(rowKeys[rowKeys.length - 1]) ?? [];
    secondCenters = rows.get(rowKeys[0]) ?? [];
  } else if (axis === 'diagonal') {
    // Диагональные зоны — ровно 2 ряда по 3 Гексона в верхнем-левом
    // и нижнем-правом углах.
    const rows = new Map<number, HexCoord[]>();
    for (const center of centers) {
      const row = 2 * center.q - center.r;
      const list = rows.get(row);
      if (list) list.push(center);
      else rows.set(row, [center]);
    }
    const rowKeys = [...rows.keys()].sort((a, b) => a - b);
    const byKey = new Map(screen.map(item => [hexKey(item.center), item]));
    const rowItems = (rowKey: number) =>
      (rows.get(rowKey) ?? [])
        .map(center => byKey.get(hexKey(center))!)
        .sort((a, b) => a.x - b.x);
    const topFirst = rowItems(rowKeys[rowKeys.length - 1]);
    const topSecond = rowItems(rowKeys[rowKeys.length - 2]);
    const bottomFirst = rowItems(rowKeys[0]);
    const bottomSecond = rowItems(rowKeys[1]);
    firstCenters = [
      ...topFirst.slice(0, 3),
      ...topSecond.slice(0, 3),
    ].map(item => item.center);
    secondCenters = [
      ...bottomFirst.slice(-3),
      ...bottomSecond.slice(-3),
    ].map(item => item.center);
  } else {
    // Боковые зоны — одна линия вдоль края, а не широкая полоса.
    const lineSize = Math.max(3, Math.ceil(centers.length / 7));
    firstCenters = sorted.slice(0, lineSize).map(item => item.center);
    secondCenters = sorted.slice(sorted.length - lineSize).map(item => item.center);
  }

  const minimum = Math.min(3, Math.floor(centers.length / 4));
  if (firstCenters.length < minimum) firstCenters = sorted.slice(0, minimum).map(item => item.center);
  if (secondCenters.length < minimum) {
    secondCenters = sorted.slice(sorted.length - minimum).map(item => item.center);
  }

  const labelPair: Record<ScenarioZoneAxis, [string, string]> = {
    topBottom: ['Верхняя зона', 'Нижняя зона'],
    leftRight: ['Западная зона', 'Восточная зона'],
    diagonal: ['Верхняя-левая зона', 'Нижняя-правая зона'],
  };

  return {
    west: firstCenters,
    east: secondCenters,
    labels: {
      west: labelPair[axis][0],
      east: labelPair[axis][1],
    },
    screen,
    bounds,
  };
};

/** Точка нормализованной схемы → ближайший свободный Гексон. */
const nearestFreeCenter = (
  point: { x: number; y: number },
  zones: ScenarioZones,
  occupied: Set<string>,
  forbidden: Set<string>,
): HexCoord | null => {
  const target = {
    x: zones.bounds.minX + point.x * (zones.bounds.maxX - zones.bounds.minX),
    y: zones.bounds.minY + point.y * (zones.bounds.maxY - zones.bounds.minY),
  };
  const candidates = [...zones.screen].sort(
    (a, b) =>
      (a.x - target.x) ** 2 + (a.y - target.y) ** 2 -
      ((b.x - target.x) ** 2 + (b.y - target.y) ** 2),
  );
  for (const candidate of candidates) {
    const key = hexKey(candidate.center);
    if (occupied.has(key) || forbidden.has(key)) continue;
    occupied.add(key);
    return candidate.center;
  }
  return null;
};

export type PreparedField = {
  terrain: Map<string, TerrainData>;
  whirlwinds: Whirlwind[];
  markers: ScenarioMarker[];
  /** Зоны расстановки без назначенных игроков (их назначает Шаг 3). */
  zones: DeploymentZone[];
  /** Центральный Гексон схемы — для правил сценариев и подсказок. */
  center: HexCoord;
};

/**
 * Готовит поле по «Схеме Расстановки» выбранного сценария.
 *
 * Ландшафт и вихри расставляются детерминированно (по seed от id сценария),
 * чтобы партию можно было воспроизвести и прогнать в headless-симуляции.
 */
/** Выбор Опасного Ландшафта для игрового поля. */
export type HazardTerrainChoice = 'none' | 'flame' | 'swamp' | 'quicksand';

export const prepareScenarioField = (
  scenarioId: ScenarioId,
  hexes: HexCoord[],
  centers: HexCoord[],
  options: { hazard?: HazardTerrainChoice } = {},
): PreparedField => {
  const scheme = scenarioScheme(scenarioId);
  const layout = SCENARIO_LAYOUTS[scenarioId];

  const center = centralHexsonOf(centers);
  const zones = buildScenarioZones(centers, layout.zones);
  const zoneCenterKeys = new Set<string>([
    ...zones.west.map(hexKey),
    ...zones.east.map(hexKey),
  ]);

  const gridKeys = new Set(hexes.map(hexKey));
  const inGrid = (hex: HexCoord) => gridKeys.has(hexKey(hex));

  const terrain = new Map<string, TerrainData>();
  const occupied = new Set<string>();

  // Объёмный Ландшафт: фиксированные Гексоны со схемы сценария.
  for (const point of layout.covers) {
    const cover = nearestFreeCenter(point, zones, occupied, zoneCenterKeys);
    if (!cover) continue;
    for (const hex of hexesOfHexson(cover)) {
      if (!inGrid(hex)) continue;
      terrain.set(hexKey(hex), { type: scheme.coverKind, coverBonus: 0 });
    }
  }

  // Эфирные Вихри: фиксированные позиции и запас Эфира со схемы.
  // Стартовые направления различаются, как на схемах подготовки сценариев.
  const startOrientations = [0, 3, 1, 4, 2, 5];
  const whirlwinds: Whirlwind[] = [];
  for (const [index, point] of layout.whirlwinds.entries()) {
    const position = nearestFreeCenter(point, zones, occupied, zoneCenterKeys);
    if (!position) continue;
    const whirlwind = createWhirlwind(position, {
      etherCrystals: point.ether,
      isMaelstrom: scenarioId === 'etherealMaelstrom' && index === 0,
      orientation:
        point.orientation ??
        startOrientations[index % startOrientations.length],
    });
    whirlwinds.push({
      ...whirlwind,
      initial: true,
      ...(scenarioId === 'whirlwindHunter' ||
      (scenarioId === 'etherealMaelstrom' && whirlwind.isMaelstrom)
        ? { special: true }
        : {}),
    });
  }

  // Маркеры Сценария: фиксированные позиции со схемы.
  const ancientStones: ScenarioArtifactId[] = [
    'stoneTorgvar',
    'stoneOtraaks',
    'stoneRouna',
    'stoneNoktiis',
  ];
  const cursedArtifacts: ScenarioArtifactId[] = [
    'cursedHorn',
    'blackStone',
    'eternalHungerDagger',
    'weaknessRing',
  ];
  const markers: ScenarioMarker[] = [];
  for (const point of SCENARIO_MARKERS[scenarioId] ?? []) {
    const position = nearestFreeCenter(point, zones, occupied, zoneCenterKeys);
    if (!position) continue;
    const index = markers.length;
    const marker: ScenarioMarker = {
      id: `marker-${scenarioId}-${index + 1}`,
      kind: point.kind,
      position,
      owner: point.owner ?? null,
      carrierUnitId: null,
      homeOwner: point.owner ?? null,
      revealed: scenarioId !== 'cursedArtifact',
      ...(point.isWell ? { isWell: true } : {}),
      ...(point.isPortal
        ? {
            isPortal: true,
            portalPairId: point.portalPairId ?? 'torgvar',
          }
        : {}),
    };
    if (point.kind === 'bound' || point.kind === 'prisoner') {
      // Пленники: Защита 1, Жизни 5 (карточка «Защита и количество Жизней
      // Пленников» в scenario.txt).
      marker.hp = 5;
      marker.maxHp = 5;
      marker.defense = 1;
    }
    if (point.kind === 'undead') {
      marker.hp = 20;
      marker.maxHp = 20;
      marker.defense = 2;
      marker.damageBy = { player1: 0, player2: 0 };
    }
    if (scenarioId === 'ancientStones') {
      marker.artifactId = ancientStones[index % ancientStones.length];
    }
    if (scenarioId === 'cursedArtifact') {
      marker.artifactId =
        cursedArtifacts[Math.floor(Math.random() * cursedArtifacts.length)] ??
        cursedArtifacts[0];
    }
    markers.push(marker);
  }

  const hazardKind =
    options.hazard && options.hazard !== 'none' ? options.hazard : null;
  if (hazardKind) {
    const count = scheme.hazard?.count ?? 4;
    const hash = (text: string): number => {
      let value = 2166136261;
      for (let index = 0; index < text.length; index += 1) {
        value ^= text.charCodeAt(index);
        value = Math.imul(value, 16777619);
      }
      return value >>> 0;
    };
    const candidates = centers.filter(center => {
      const centerKey = hexKey(center);
      if (zoneCenterKeys.has(centerKey)) return false;
      if (whirlwinds.some(item => hexKey(item.position) === centerKey)) {
        return false;
      }
      const cells = hexesOfHexson(center).filter(inGrid);
      if (cells.length === 0) return false;
      if (cells.some(hex => terrain.has(hexKey(hex)))) return false;
      if (
        markers.some(marker =>
          cells.some(hex => hexKey(hex) === hexKey(marker.position)),
        )
      ) {
        return false;
      }
      return true;
    });
    const picked = [...candidates]
      .sort(
        (a, b) =>
          hash(`${hazardKind}:${scenarioId}:${hexKey(a)}`) -
            hash(`${hazardKind}:${scenarioId}:${hexKey(b)}`) ||
          hexKey(a).localeCompare(hexKey(b)),
      )
      .slice(0, count);
    for (const center of picked) {
      for (const hex of hexesOfHexson(center)) {
        if (!inGrid(hex)) continue;
        terrain.set(hexKey(hex), { type: hazardKind, coverBonus: 0 });
      }
    }
  }

  return {
    terrain,
    whirlwinds,
    markers,
    center,
    zones: [
      { id: 'west', player: null, hexsons: zones.west, label: zones.labels.west },
      { id: 'east', player: null, hexsons: zones.east, label: zones.labels.east },
    ],
  };
};

/** Русские названия видов Маркеров — для легенды поля. */
export const MARKER_KIND_LABEL: Record<ScenarioMarkerKind, string> = {
  portable: 'Переносимый',
  bound: 'Связанный',
  prisoner: 'Пленник',
  common: 'Общий',
  undead: 'Эфирная Нежить',
  lindwurmTail: 'Хвост Линдвурма',
};
