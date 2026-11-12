/**
 * Составная миниатюра Линдвурма по принятым решениям:
 * - во время расстановки выставляется только Голова;
 * - Хвост появляется вместо Головы, когда Голова уходит под землю;
 * - при выходе на поверхность Хвост остаётся на месте ухода под землю;
 * - у частей общий запас Жизней, но раздельные Маркеры Времени;
 * - вход из Резерва Хвост не создаёт.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexDistance, hexKey, hexsonNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const COMPOSITE = '\u0421\u041e\u0421\u0422\u0410\u0412\u041d\u0410\u042f \u041c\u0418\u041d\u0418\u0410\u0422\u042e\u0420\u0410';
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-head`,
    slug: `${tag}-lindwurm`,
    name: `Линдвурм ${tag}`,
    points: 80,
    quantity: 1,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    health: 30,
    defenseDice: 2,
    agilityDice: null,
    moveStep: null,
    moveRun: null,
    size: 'big',
    faith: ['life', 'death'],
    actions: [
      {
        source: 'front', row: 1, sortOrder: 0, name: 'УДАР ГОЛОВОЙ',
        kind: 'meleeAttack', timeCost: 1, range: 1, damage: 5,
        damageType: 'physical', pool: { attack: 2, mastery: 0, agility: 0 },
        properties: [], text: null,
      },
      {
        source: 'back', row: 2, sortOrder: 1, name: 'УЙТИ ПОД ЗЕМЛЮ',
        kind: 'action', timeCost: 2, range: null, damage: null,
        damageType: null, pool: { attack: 0, mastery: 0, agility: 0 },
        properties: [], text: 'Уберите миниатюру и замените её Хвостом.',
      },
      {
        source: 'back', row: 3, sortOrder: 2, name: 'ВЫЙТИ НА ПОВЕРХНОСТЬ',
        kind: 'action', timeCost: 0, range: 2, damage: null,
        damageType: null, pool: { attack: 0, mastery: 0, agility: 0 },
        properties: [], text: 'Выйти в пределах 2 Гексонов от Хвоста.',
      },
    ],
    abilities: [{ id: 'comp', name: COMPOSITE, text: '', sortOrder: 0 }],
    keywords: ['Живой', 'Древесный', 'Зверь', 'Великий Терновника'],
    secondCard: {
      name: 'Линдвурм Терновника Хвост',
      cardName: 'Линдвурм Терновника Хвост',
      cardImageUrl: 'x',
      cardBackImageUrl: 'y',
      iconUrl: '/lindwurm-tail.png',
      health: 30,
      defenseDice: 2,
      agilityDice: null,
      moveStep: null,
      moveRun: null,
      size: 'big',
      faith: ['life', 'death'],
      actions: [
        {
          source: 'front', row: 1, sortOrder: 0, name: 'УДАР ХВОСТОМ',
          kind: 'meleeAttack', timeCost: 1, range: 1, damage: 4,
          damageType: 'poison', pool: { attack: 2, mastery: 0, agility: 0 },
          properties: [], text: null,
        },
      ],
      abilities: [
        { id: 'sweep', name: 'ВЗМАХ ХВОСТА', text: '', sortOrder: 0 },
        { id: 'x', name: 'ПРОВОДНИК СМЕРТИ - УРОВЕНЬ 2', text: '', sortOrder: 1 },
        { id: 'm', name: 'ИММУНИТЕТ К МЕНТАЛЬНЫМ ИСТОЧНИКАМ', text: '', sortOrder: 2 },
        { id: 'f', name: 'УЯЗВИМОСТЬ К ОГНЮ УРОВЕНЬ 1', text: '', sortOrder: 3 },
      ],
      keywords: ['Живой', 'Древесный', 'Зверь', 'Великий Терновника'],
    },
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const enemy = createEmptySelection(300);
enemy.units.push({
  unitId: 'p2-unit', slug: 'p2-unit', name: 'Враг', points: 50,
  quantity: 1, limit: 1, weight: 0, uniqKey: null, imageUrl: null,
  cardImageUrl: null, cardBackImageUrl: null, requires: [],
});
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(enemy),
  { scenario: 'meetingEngagement', hazard: 'none' },
);
let base = store.getState();
const head = base.units.find(unit => unit.player === 'player1' && unit.compositeRole === 'head');
const tail = base.units.find(unit => unit.player === 'player1' && unit.compositeRole === 'tail');
if (!head || !tail) throw new Error('Составная миниатюра не собрана');

if (base.setupStage === 'initiative') store.getState().rollSetupInitiative();
base = store.getState();
if (base.setupStage === 'attacker') store.getState().chooseAttacker('player1');
base = store.getState();
if (base.setupStage === 'zone') store.getState().chooseDeploymentZone('north');
base = store.getState();
if (!base.deploymentZones.some(zone => zone.player === 'player1')) {
  store.setState(current => ({
    deploymentZones: current.deploymentZones.map((zone, index) =>
      index === 0 ? { ...zone, player: 'player1' } : zone,
    ),
    deployingPlayer: 'player1',
  }));
  base = store.getState();
}
const zone = base.deploymentZones.find(item => item.player === 'player1');
if (!zone) throw new Error('Нет зоны расстановки');
const headHex = zone.hexsons.find(center =>
  hexsonNeighbors(center).some(next => base.hexsonCenters.has(hexKey(next))),
);
if (!headHex) throw new Error('Нет Гексона для Головы');

store.setState({
  ...base,
  setupStage: 'deployment',
  deployingPlayer: 'player1',
  terrain: new Map(),
  whirlwinds: [],
  selectionStack: [],
  pendingTakeItem: null,
  pendingWhirlwindDomain: null,
});
if (store.getState().deployUnit(tail.id, headHex)) {
  throw new Error('Хвост ошибочно разрешено выставлять отдельно от Головы');
}
if (!store.getState().deployUnit(head.id, headHex)) {
  throw new Error('Голова не выставилась');
}
let state = store.getState();
if (state.units.find(unit => unit.id === tail.id)?.deployed) {
  throw new Error('Хвост появился при обычной расстановке — по решению он должен ждать ухода под землю');
}
if (state.scenarioMarkers.some(marker => marker.kind === 'lindwurmTail')) {
  throw new Error('Создан старый маркер Хвоста вместо реальной второй карточки');
}

// Общие Жизни, но собственные Маркеры Времени у каждой части.
state = store.getState();
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === head.id
      ? { ...unit, hp: 20, timeMarkers: 1 }
      : unit.id === tail.id
        ? { ...unit, timeMarkers: 2 }
        : unit,
  ),
}));
state = store.getState();
const tailNow = state.units.find(unit => unit.id === tail.id)!;
if (tailNow.hp !== 20) throw new Error('Урон Головы не перешёл на Хвост');
if (
  state.units.find(unit => unit.id === head.id)!.timeMarkers !== 1 ||
  tailNow.timeMarkers !== 2
) {
  throw new Error('Маркеры Времени Головы и Хвоста должны быть раздельными');
}
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === tail.id ? { ...unit, timeMarkers: 1 } : unit,
  ),
}));
if (
  store.getState().units.find(unit => unit.id === head.id)!.timeMarkers !== 1
) {
  throw new Error('Маркер Времени Хвоста изменил Маркеры Головы');
}

// Уход под землю: Хвост появляется вместо Головы.
store.setState(current => ({
  ...current,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: current.units.map(unit => ({
    ...unit, activated: false, timeMarkers: 0, stateMarkers: [],
  })),
}));
store.getState().beginActivation(head.id);
state = store.getState();
const burrowTile = state.units
  .find(unit => unit.id === head.id)!
  .attackTiles.find(tile => tile.name.includes('УЙТИ ПОД ЗЕМЛЮ'));
if (!burrowTile) throw new Error('Нет действия «Уйти под землю»');
const headOldPosition = state.units.find(unit => unit.id === head.id)!.position;
store.getState().selectAction(burrowTile.id);
state = store.getState();
const headAfterBurrow = state.units.find(unit => unit.id === head.id)!;
const tailAfterBurrow = state.units.find(unit => unit.id === tail.id)!;
if (!headAfterBurrow.underground) throw new Error('Голова не ушла под землю');
if (!tailAfterBurrow.deployed) throw new Error('Хвост не появился вместо Головы');
if (hexKey(tailAfterBurrow.position) !== hexKey(headOldPosition)) {
  throw new Error('Хвост появился не в Гексоне Головы');
}
if (!state.pendingActivationGroupId?.startsWith('composite:')) {
  throw new Error('После ухода Головы Хвост остался вне общей Активации');
}
store.getState().beginActivation(tail.id);
if (store.getState().activation?.unitId !== tail.id) {
  throw new Error('Хвост нельзя активировать сразу после появления');
}

// Выход на поверхность: окно «Взмаха» и удаление Хвоста.
store.setState(current => ({
  ...current,
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingAbilityChoice: null,
  units: current.units.map(unit => ({
    ...unit, activated: false, timeMarkers: 0,
  })),
}));
store.getState().beginActivation(head.id);
const surfaceTile = store.getState().units
  .find(unit => unit.id === head.id)!
  .attackTiles.find(tile => tile.name.includes('ВЫЙТИ НА ПОВЕРХНОСТЬ'));
if (!surfaceTile) throw new Error('Нет действия «Выйти на поверхность»');
store.getState().selectAction(surfaceTile.id);
state = store.getState();
if (state.pendingAbilityChoice?.payload?.category === 'tailSweep') {
  throw new Error('«Взмах Хвоста» не должен предлагаться при выходе Головы');
}
if (!state.pendingSurface) {
  console.log('SURFACE LOGS', state.logs.slice(0,6).map(l=>l.text));
  console.log('HEAD TILES', state.units.find(u=>u.id===head.id)?.attackTiles.map(t=>[t.id,t.kind,t.name]));
  throw new Error('Не открылся выбор Гекса для выхода');
}
const destination = state.pendingSurface.options[0]!;
if (!store.getState().resolveSurfacePlacement(destination)) {
  throw new Error('Голова не вышла на поверхность');
}
state = store.getState();
const tailAfterSurface = state.units.find(unit => unit.id === tail.id)!;
if (!tailAfterSurface.deployed) {
  throw new Error('Хвост исчез после выхода Головы');
}
if (hexKey(tailAfterSurface.position) !== hexKey(headOldPosition)) {
  throw new Error('Хвост сдвинулся с места, где Голова ушла под землю');
}
const headAfterSurface = state.units.find(unit => unit.id === head.id)!;
if (hexKey(headAfterSurface.position) !== hexKey(destination)) {
  throw new Error('Голова вышла не в выбранный Гекс');
}

// Состояния частей независимы: они не переносятся между Головой и Хвостом.
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === head.id
      ? { ...unit, stateMarkers: ['bleeding'] }
      : unit.id === tail.id
        ? { ...unit, stateMarkers: ['poisoned'] }
        : unit,
  ),
}));
state = store.getState();
if (
  !state.units.find(unit => unit.id === head.id)!.stateMarkers.includes('bleeding') ||
  state.units.find(unit => unit.id === head.id)!.stateMarkers.includes('poisoned') ||
  !state.units.find(unit => unit.id === tail.id)!.stateMarkers.includes('poisoned') ||
  state.units.find(unit => unit.id === tail.id)!.stateMarkers.includes('bleeding')
) {
  throw new Error('Маркеры Состояний Головы и Хвоста смешались');
}
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === head.id ? { ...unit, stateMarkers: [] } : unit,
  ),
}));

// Повторный уход под землю переносит Хвост к новой позиции Головы.
// Если рядом с Хвостом есть враг, перед переносом предлагается «Взмах Хвоста».
const nearbyEnemy = state.units.find(unit => unit.player === 'player2')!;
const adjacentToTail = base.grid.find(
  hex => hexDistance(hex, tailAfterSurface.position) === 1,
);
if (!adjacentToTail) throw new Error('Нет Гекса рядом с Хвостом');
store.setState(current => ({
  ...current,
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingAbilityChoice: null,
  units: current.units.map(unit =>
    unit.id === nearbyEnemy.id
      ? {
          ...unit,
          deployed: true,
          reserve: false,
          position: adjacentToTail,
          hp: 5,
          dead: false,
        }
      : {
          ...unit, activated: false, timeMarkers: 2,
        },
  ),
}));
store.getState().beginActivation(head.id);
const burrowAgain = store.getState().units
  .find(unit => unit.id === head.id)!
  .attackTiles.find(tile => tile.name.includes('УЙТИ ПОД ЗЕМЛЮ'));
if (!burrowAgain) throw new Error('Нет повторного действия «Уйти под землю»');
store.getState().selectAction(burrowAgain.id);
state = store.getState();
if (state.pendingAbilityChoice?.payload?.category !== 'tailSweep') {
  throw new Error('Перед переносом Хвоста не предложен «Взмах Хвоста»');
}
if (state.pendingAbilityChoice.payload.resume !== 'burrow') {
  throw new Error('«Взмах Хвоста» не продолжает уход под землю');
}
store.getState().resolveAbilityChoice('skip');
state = store.getState();
const tailAfterSecondBurrow = state.units.find(unit => unit.id === tail.id)!;
if (
  !tailAfterSecondBurrow.deployed ||
  hexKey(tailAfterSecondBurrow.position) !== hexKey(destination)
) {
  throw new Error('Хвост не переместился к новой позиции Головы');
}
if (!tailAfterSecondBurrow.stateMarkers.includes('poisoned')) {
  throw new Error('Маркер Состояния Хвоста потерялся при переносе');
}

console.log('composite-lindwurm-smoke: ok');
