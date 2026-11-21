/**
 * Новые карточки армибилдера: Харгал, Тос-Батар и призыв «Вепрь Разгула».
 * Проверяем распознавание карт, иконку призыва, платформу I уровня,
 * «Призрачный» и «Прожорливое Брюхо».
 */
import fs from 'node:fs';
import path from 'node:path';
import heroCards from '../data/hero-cards.json';
import unitCards from '../data/unit-cards.json';
import { highPlatformLevel } from '../src/lib/abilities';
import { resolveAttack, type AttackContext } from '../src/lib/combat';
import { unitProperties } from '../src/lib/effects';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import {
  cardActionToTile,
  type RosterUnitAction,
} from '../src/lib/rosterRules';
import { addStateMarker } from '../src/lib/stateMarkers';
import { specialActionCategory } from '../src/lib/specialActions';
import { makeSummonedUnit } from '../src/lib/summons';
import { summonTemplates } from '../src/lib/summonTemplates';
import { useGameStore } from '../src/store/gameStore';
import type {
  ActionTile,
  DieFace,
  DieResult,
  DieType,
  RosterUnitInput,
  Unit,
} from '../src/types/game';

const expect = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

const khargal = heroCards.units.find(card => card.slug === 'khargal');
const tosBatar = unitCards.units.find(card => card.slug === 'tos_batar');
expect(khargal, 'В hero-cards.json нет Харгала');
expect(tosBatar, 'В unit-cards.json нет Тос-Батара');

const withIds = (
  actions: Array<Omit<RosterUnitAction, 'id'> & { id?: string }>,
): RosterUnitAction[] =>
  actions.map((action, index) => ({
    ...action,
    id: action.id ?? `card-${index}`,
  }));

const khargalTiles = withIds(khargal!.actions).map(cardActionToTile);
const summonTile = khargalTiles.find(tile => tile.name === 'ЭФИРНЫЙ ПРИЗЫВ');
expect(summonTile, 'ЭФИРНЫЙ ПРИЗЫВ не превратился в плитку');
expect(summonTile!.kind === 'summon', `Ожидался summon, получен ${summonTile!.kind}`);
expect(
  summonTile!.summon?.kind === 'veprRazgula',
  `Не распознан вид призыва: ${summonTile!.summon?.kind}`,
);
expect(
  summonTile!.summon?.name === 'Вепрь Разгула' &&
    summonTile!.summon?.limit === 2,
  'У призыва неверное имя или предел',
);

const boarTemplate = summonTemplates.veprRazgula;
expect(boarTemplate, 'Нет шаблона Вепря Разгула');
expect(boarTemplate.imageUrl === '/summons/vepr-razgula.png', 'Неверная иконка Вепря');
expect(
  fs.existsSync(path.resolve('public/summons/vepr-razgula.png')),
  'Файл иконки Вепря не найден',
);
expect(
  boarTemplate.cardImageUrl === '/summons/vepr-razgula-card.png' &&
    fs.existsSync(path.resolve('public/summons/vepr-razgula-card.png')),
  'Лицевая карта Вепря не подключена',
);
expect(boarTemplate.maxHp === 3, 'У Вепря не 3 Жизни');
expect(
  boarTemplate.defensePool?.agility === 2 &&
    boarTemplate.defensePool?.defense === 0,
  'У Вепря неверный пул защиты',
);
expect(
  boarTemplate.movement === 3 && boarTemplate.runMovement === 6,
  'У Вепря неверный Шаг/Бег',
);
expect(
  (boarTemplate.attackTiles ?? []).length === 0,
  'У Вепря не должно быть плиток атак',
);
expect(
  (boarTemplate.abilities ?? []).some(
    ability => ability.name === 'РАЗРУШИТЕЛЬНАЯ СУЩНОСТЬ',
  ) &&
    (boarTemplate.abilities ?? []).some(
      ability => ability.name === 'СОВМЕСТНАЯ АКТИВАЦИЯ',
    ),
  'У Вепря нет Разрушительной Сущности или Совместной Активации',
);

const boar = makeSummonedUnit(boarTemplate, 'player1', { q: 0, r: 0 });
const boarProperties = unitProperties(boar);
expect(
  boarProperties.immunities.includes('physical'),
  'У Вепря нет иммунитета к физическому урону',
);
expect(
  boarProperties.vulnerabilities.some(item => item.source === 'ether'),
  'У Вепря нет уязвимости к эфирным атакам',
);
const marker = addStateMarker(boar, 'burning');
expect(!marker.applied, '«Призрачный» пропустил Маркер Горение');

const platformAction = tosBatar!.actions.find(
  action => action.name === 'ПОДНЯТЬ НА ПЛАТФОРМУ',
)!;
const platformTile = cardActionToTile({ ...platformAction, id: 'tos-platform' });
expect(
  specialActionCategory(platformTile) === 'platform',
  'Платформа Тос-Батара не распознана как platform',
);

const dummy = (id: string, name: string): RosterUnitInput => ({
  id,
  slug: id,
  name,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: [],
  points: 30,
});

const level = (name: string): number => {
  const unit = {
    ...dummy('level', 'level'),
    abilities: [{ name, text: '' }],
  } as unknown as Unit;
  return highPlatformLevel(unit);
};
expect(level('ВЫСОКАЯ ПЛАТФОРМА (I)') === 1, 'Уровень I не распознан');
expect(level('ВЫСОКАЯ ПЛАТФОРМА (3)') === 3, 'Арабский уровень не распознан');

const store = useGameStore;
store.getState().startGameWithRosters(
  [dummy('carrier', 'Тос-Батар'), dummy('ally-a', 'Боец А'), dummy('ally-b', 'Боец Б')],
  [dummy('enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const carrier = base.units.find(unit => unit.name === 'Тос-Батар')!;
const allyA = base.units.find(unit => unit.name === 'Боец А')!;
const allyB = base.units.find(unit => unit.name === 'Боец Б')!;
const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
const hexA = hexNeighbors(center)[0]!;
const hexB = hexNeighbors(center)[1]!;
const far = base.grid.find(hex => hexKey(hex) !== hexKey(center))!;

const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit,
  position,
  deployed: true,
  reserve: false,
  hp: 10,
  maxHp: 10,
  timeMarkers: 2,
  activated: false,
  stateMarkers: [],
  statuses: [],
  onPlatform: false,
  platformCarrierId: undefined,
});

store.setState({
  ...base,
  units: base.units.map(unit => {
    if (unit.name === carrier.name) {
      return {
        ...clean(unit, center),
        attackTiles: [platformTile],
        abilities: [{ name: 'ВЫСОКАЯ ПЛАТФОРМА (I)', text: '' }],
      };
    }
    if (unit.name === allyA.name) return clean(unit, hexA);
    if (unit.name === allyB.name) return clean(unit, hexB);
    return { ...clean(unit, far), deployed: true };
  }),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: carrier.id,
  activation: {
    unitId: carrier.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
  },
  pendingAbilityChoice: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});

store.getState().selectAction(platformTile.id);
let state = store.getState();
expect(
  state.pendingAbilityChoice?.options.some(option => option.id === allyA.id) &&
    state.pendingAbilityChoice?.options.some(option => option.id === allyB.id),
  'Платформа I уровня не предложила пехотных союзников',
);
store.getState().resolveAbilityChoice(allyA.id);
state = store.getState();
expect(
  state.units.find(unit => unit.name === allyA.name)?.onPlatform,
  'Союзник не поднялся на платформу',
);
expect(
  !state.pendingAbilityChoice,
  'Платформа I уровня ошибочно предложила вторую цель',
);
expect(
  !state.units.find(unit => unit.name === allyB.name)?.onPlatform,
  'Второй союзник поднялся на платформу сверх лимита I',
);

// Высадка с платформы: игрок сам выбирает свободный Гекс.
store.setState({
  activation: state.activation
    ? {
        ...state.activation,
        usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
        selectedActionId: null,
        selectedTargetId: null,
        targetIds: [],
        reachable: [],
      }
    : null,
  units: state.units.map(unit =>
    unit.name === carrier.name ? { ...unit, timeMarkers: 2 } : unit,
  ),
  pendingAbilityChoice: null,
  logs: [],
});
store.getState().selectAction(platformTile.id);
store.getState().resolveAbilityChoice(allyA.id);
state = store.getState();
expect(
  state.pendingAbilityChoice?.payload?.stage === 'platformDisembark',
  'Высадка не открыла выбор Гекса',
);
const disembarkHex = state.pendingAbilityChoice!.options[0]!.id;
store.getState().resolveAbilityChoice(disembarkHex);
state = store.getState();
const disembarked = state.units.find(unit => unit.name === allyA.name)!;
expect(
  disembarked.deployed &&
    !disembarked.onPlatform &&
    hexKey(disembarked.position) === disembarkHex,
  'Высадка не перенесла союзника в выбранный Гекс',
);
expect(
  state.units.find(unit => unit.name === carrier.name)?.timeMarkers === 1,
  'Высадка не списала Маркер Времени',
);

// «Эфирный призыв» в реальной активации создаёт Вепря с вырезанной иконкой.
const khargalUnit: RosterUnitInput = {
  ...dummy('khargal', 'Харгал'),
  factionSlug: 'broomgar_horde',
  size: 'largeInfantry',
  maxHp: 13,
  movement: 3,
  runMovement: 6,
  defensePool: { defense: 1, agility: 1 },
  attackTiles: khargalTiles,
  keywords: ['Живой', 'Хограм', 'Брумгар', 'Персонаж', 'Проводник Эфира', 'Пила'],
  abilities: khargal!.abilities,
  points: 30,
};
store.getState().startGameWithRosters(
  [khargalUnit],
  [dummy('summon-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const summonBase = store.getState();
const summonHero = summonBase.units.find(unit => unit.name === 'Харгал')!;
const summonCenter = summonBase.grid.find(hex => !summonBase.terrain.get(hexKey(hex)))!;
const summonFar = summonBase.grid.find(
  hex => hexKey(hex) !== hexKey(summonCenter),
)!;
store.setState({
  ...summonBase,
  units: summonBase.units.map(unit =>
    unit.name === summonHero.name
      ? {
          ...clean(unit, summonCenter),
          attackTiles: khargalTiles,
          abilities: khargal!.abilities,
          keywords: khargalUnit.keywords,
          size: 'largeInfantry',
          hp: 13,
          maxHp: 13,
        }
      : { ...clean(unit, summonFar), deployed: true },
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: summonHero.id,
  activation: {
    unitId: summonHero.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: summonCenter,
  },
  pendingAbilityChoice: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});
store.getState().selectAction(summonTile!.id);
state = store.getState();
const boarUnit = state.units.find(unit => unit.name === 'Вепрь Разгула');
expect(boarUnit, '«Эфирный призыв» не создал Вепря Разгула');
expect(
  boarUnit!.imageUrl === '/summons/vepr-razgula.png',
  'У призванного Вепря неверная иконка',
);
expect(boarUnit!.summoned?.kind === 'veprRazgula', 'У Вепря неверный вид призыва');
expect(boarUnit!.maxHp === 3, 'У призванного Вепря не 3 Жизни');
expect(
  state.logs.some(entry => entry.text.includes('призван «Вепрь Разгула»')),
  'Призыв Вепря не записан в журнал',
);

// «Прожорливое Брюхо»: Голод заменяет Разгул в начале второго Хода.
store.getState().startGameWithRosters(
  [dummy('ravenous', 'Тос-Батар'), dummy('voracious', 'Лютый')],
  [dummy('enemy-2', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const phaseBase = store.getState();
const [ravenous, voracious] = phaseBase.units.filter(unit => unit.player === 'player1');
const plain = phaseBase.grid.filter(hex => !phaseBase.terrain.get(hexKey(hex)));
store.setState({
  ...phaseBase,
  setupStage: 'complete',
  phase: 'startOfTurn',
  turn: 2,
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: phaseBase.units.map(unit => {
    if (unit.name === ravenous.name) {
      return {
        ...unit,
        deployed: true,
        reserve: false,
        position: plain[0]!,
        hp: 10,
        maxHp: 10,
        statuses: ['rampage' as const],
        abilities: [{ name: 'ПРОЖОРЛИВОЕ БРЮХО', text: '' }],
      };
    }
    if (unit.name === voracious.name) {
      return {
        ...unit,
        deployed: true,
        reserve: false,
        position: plain[1]!,
        hp: 10,
        maxHp: 10,
        statuses: ['rampage' as const],
        abilities: [{ name: 'ЛЮТЫЙ ГОЛОД', text: '' }],
      };
    }
    return unit;
  }),
  pendingGodCard: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
store.getState().advancePhase();
state = store.getState();
const ravenousAfter = state.units.find(unit => unit.name === ravenous.name)!;
const voraciousAfter = state.units.find(unit => unit.name === voracious.name)!;
expect(
  ravenousAfter.statuses.includes('hunger') &&
    !ravenousAfter.statuses.includes('rampage'),
  '«Прожорливое Брюхо» не заменило Разгул Голодом',
);
expect(
  !voraciousAfter.statuses.includes('hunger'),
  '«Лютый Голод» не должен выдавать Голод поверх Разгула',
);

// «Разрушительная Сущность»: проход сквозь врага и бросок 1 красного кубика.
store.getState().startGameWithRosters(
  [{ ...boarTemplate, id: 'move-boar', name: 'Вепрь Разгула' }],
  [dummy('move-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const moveBase = store.getState();
const moveBoar = moveBase.units.find(unit => unit.name === 'Вепрь Разгула')!;
const moveEnemy = moveBase.units.find(unit => unit.name === 'Враг')!;
const moveCenter = moveBase.grid.find(hex => !moveBase.terrain.get(hexKey(hex)))!;
const moveEnemyHex = hexNeighbors(moveCenter).find(
  hex => !moveBase.terrain.get(hexKey(hex)),
)!;
const moveDestination = hexNeighbors(moveEnemyHex).find(
  hex =>
    hexKey(hex) !== hexKey(moveCenter) &&
    !moveBase.terrain.get(hexKey(hex)),
)!;
store.setState({
  ...moveBase,
  units: moveBase.units.map(unit =>
    unit.name === moveBoar.name
      ? clean(unit, moveCenter)
      : { ...clean(unit, moveEnemyHex), deployed: true },
  ),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: moveBoar.id,
  activation: {
    unitId: moveBoar.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: null,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: null,
    counterOptions: [],
    pendingCounters: [],
    startPosition: moveCenter,
  },
  pendingAbilityChoice: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});
store.getState().selectAction('step');
const stepState = store.getState();
expect(
  stepState.activation?.reachable.some(hex => hexKey(hex) === hexKey(moveDestination)),
  'Вепрь не получил Гекс за врагом',
);
store.getState().moveActiveUnit(moveDestination, [moveCenter, moveEnemyHex, moveDestination]);
state = store.getState();
expect(
  state.logs.some(entry => entry.text.includes('Разрушительная Сущность')),
  'Проход Вепря сквозь врага не записан в журнал',
);
expect(
  hexKey(state.units.find(unit => unit.id === moveBoar.id)!.position) ===
    hexKey(moveDestination),
  'Вепрь не прошёл сквозь врага',
);

// «Совместная Активация» Харгала и Вепря.
store.getState().startGameWithRosters(
  [
    dummy('co-khargal', 'Харгал'),
    { ...boarTemplate, id: 'co-boar', name: 'Вепрь Разгула' },
  ],
  [dummy('co-enemy', 'Враг')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const coBase = store.getState();
const coKhargal = coBase.units.find(unit => unit.name === 'Харгал')!;
const coBoar = coBase.units.find(unit => unit.name === 'Вепрь Разгула')!;
const coCenter = coBase.grid.find(hex => !coBase.terrain.get(hexKey(hex)))!;
const coNeighbor = hexNeighbors(coCenter).find(hex => !coBase.terrain.get(hexKey(hex)))!;
store.setState({
  ...coBase,
  units: coBase.units.map(unit => {
    if (unit.name === coKhargal.name) return clean(unit, coCenter);
    if (unit.name === coBoar.name) return clean(unit, coNeighbor);
    return { ...unit, deployed: false };
  }),
  terrain: new Map(),
  whirlwinds: [],
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingAbilityChoice: null,
  selectionStack: [],
  reachable: [],
  logs: [],
  matchFinished: false,
});
store.getState().beginActivation(coKhargal.id);
state = store.getState();
const coKhargalAfter = state.units.find(unit => unit.id === coKhargal.id)!;
const coBoarAfter = state.units.find(unit => unit.id === coBoar.id)!;
expect(
  Boolean(state.pendingActivationGroupId) &&
    coKhargalAfter.temporaryActivationGroupId ===
      coBoarAfter.temporaryActivationGroupId &&
    Boolean(coKhargalAfter.temporaryActivationGroupId),
  'Совместная Активация Харгала и Вепря не создала группу',
);

// Эфирные Атаки: Защита от Эфира блокирует Маркеры, Уязвимость — добавляет.
const etherAttack: ActionTile = {
  id: 'ether-attack',
  name: 'ЭФИРНЫЙ УДАР',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 3,
  damageType: 'physical',
  ether: true,
  effectOnCritical: 'burning',
  pool: { attack: 2, mastery: 0, agility: 0 },
};
const die = (type: DieType, face: DieFace, id: number): DieResult => ({
  id: `ether-die-${id}`,
  type,
  face,
});
const etherContext = (
  properties: NonNullable<AttackContext['defender']>['properties'],
  attackDice: DieResult[],
): AttackContext => ({
  action: etherAttack,
  kind: 'ranged',
  attackDiceReady: true,
  initialAttackDice: attackDice,
  defenseDiceReady: true,
  initialDefenseDice: [],
  defender: {
    name: 'Цель',
    size: 'infantry',
    defensePool: { defense: 0, agility: 0 },
    maxHp: 10,
    properties,
  },
});
const etherProtected = resolveAttack(
  etherContext(
    {
      defenses: [{ source: 'ether', level: 2, blocksMarker: null }],
      vulnerabilities: [],
      immunities: [],
      blocksAllMarkerSources: ['ether'],
    },
    [die('attack', 'critical', 1)],
  ),
  'Цель',
);
expect(
  etherProtected.stateMarker === null &&
    !etherProtected.effectMarkers.includes('burning'),
  '«Защита от Эфира» пропустила Маркер Эфирной Атаки',
);
const etherVulnerable = resolveAttack(
  etherContext(
    {
      defenses: [],
      vulnerabilities: [{ source: 'ether', level: 1, marker: null }],
      immunities: [],
    },
    [die('attack', 'success', 2)],
  ),
  'Цель',
);
expect(
  etherVulnerable.damageToDefender > 0 &&
    (etherVulnerable.stateMarker === 'burning' ||
      etherVulnerable.effectMarkers.includes('burning')),
  '«Уязвимость к Эфирным Атакам» не наложила Маркер Эффекта',
);

console.log('khargal-tos-batar-smoke: ok');
