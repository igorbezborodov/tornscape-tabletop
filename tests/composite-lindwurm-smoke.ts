/**
 * Составная миниатюра Линдвурма: Голова и Хвост — две карточки одной
 * миниатюры с общим запасом Жизней и общей Активацией.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { hexKey, hexNeighbors, hexsonNeighbors } from '../src/lib/hex';
import { unitProperties } from '../src/lib/effects';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';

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
    ],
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
        properties: [], text: 'Уберите миниатюру с игрового поля и замените ее на Хвост Линдвурма.',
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
        {
          source: 'front', row: 2, sortOrder: 1, name: 'КОНЦЕНТРАЦИЯ',
          kind: 'action', timeCost: 1, range: null, damage: null,
          damageType: null, pool: { attack: 0, mastery: 0, agility: 1 },
          properties: [], text: null,
        },
      ],
      abilities: [
        { id: 'sweep', name: 'ВЗМАХ ХВОСТА', text: '', sortOrder: 0 },
        { id: 'x', name: 'ПРОВОДНИК СМЕРТИ - УРОВЕНЬ 2', text: '', sortOrder: 1 },
        { id: 'm', name: 'ИММУНИТЕТ К МЕНТАЛЬНЫМ ИСТОЧНИКАМ', text: '', sortOrder: 1 },
        { id: 'f', name: 'УЯЗВИМОСТЬ К ОГНЮ УРОВЕНЬ 1', text: '', sortOrder: 2 },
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
if (!headHex) throw new Error('Нет Гексона с соседним Гексоном');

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
if (!store.getState().deployUnit(head.id, headHex)) {
  throw new Error('Голова не выставилась');
}
let state = store.getState();
const tailAfter = state.units.find(unit => unit.compositeRole === 'tail')!;
const headAfter = state.units.find(unit => unit.compositeRole === 'head')!;
if (!tailAfter.deployed) throw new Error('Хвост не появился рядом с Головой');
if (tailAfter.hp !== headAfter.hp || tailAfter.maxHp !== headAfter.maxHp) {
  throw new Error('У частей разный запас Жизней');
}
if (tailAfter.compositeGroupId !== headAfter.compositeGroupId) {
  throw new Error('Части не связаны общим compositeGroupId');
}
if (tailAfter.linkGroupId !== headAfter.linkGroupId) {
  throw new Error('Части не в одной группе Активации');
}

// Общий запас Жизней: урон Голове уменьшает Хвост.
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === headAfter.id ? { ...unit, hp: 20 } : unit,
  ),
}));
state = store.getState();
if (state.units.find(unit => unit.id === tailAfter.id)!.hp !== 20) {
  throw new Error('Урон Голове не перенёсся на Хвост');
}
// Лечение Хвоста возвращает Жизни Голове.
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === tailAfter.id ? { ...unit, hp: 30 } : unit,
  ),
}));
state = store.getState();
if (state.units.find(unit => unit.id === headAfter.id)!.hp !== 30) {
  throw new Error('Лечение Хвоста не перенеслось на Голову');
}
// Маркеры остаются на конкретной части.
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === headAfter.id
      ? { ...unit, stateMarkers: ['bleeding' as const] }
      : unit,
  ),
}));
state = store.getState();
if (state.units.find(unit => unit.id === tailAfter.id)!.stateMarkers.length !== 0) {
  throw new Error('Маркер Головы попал на Хвост');
}


// Способности Хвоста разобраны: Проводник Смерти ур.2, иммунитет к ментальному,
// уязвимость к огню ур.1.
const tailProps = unitProperties(tailAfter);
if (tailProps.deathConduitLevel !== 2) {
  throw new Error('У Хвоста не распознан Проводник Смерти уровня 2');
}
if (!tailProps.immunities.includes('mental')) {
  throw new Error('У Хвоста не распознан иммунитет к ментальным источникам');
}
if (tailProps.vulnerabilities.find(item => item.source === 'fire')?.level !== 1) {
  throw new Error('У Хвоста не распознана уязвимость к огню');
}

// Общая Активация: после Головы активируется Хвост в той же группе.
store.setState(current => ({
  ...current,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingActivationGroupId: null,
  units: current.units.map(unit => ({
    ...unit,
    activated: false,
    timeMarkers: 0,
  })),
}));
store.getState().beginActivation(headAfter.id);
state = store.getState();
if (!state.pendingActivationGroupId) {
  throw new Error('Голова не открыла общую группу Активации');
}
const groupId = state.pendingActivationGroupId;
store.getState().finishActivation();
state = store.getState();
if (state.pendingActivationGroupId !== groupId) {
  throw new Error('Группа Активации потерялась после завершения Активации Головы');
}
const nextPrompt = promptFor(state);
const available = nextPrompt?.payload?.availableUnitIds;
if (!Array.isArray(available) || !available.includes(tailAfter.id)) {
  throw new Error('В окне Активации нет Хвоста из той же группы');
}
store.getState().beginActivation(tailAfter.id);
state = store.getState();
if (state.activation?.unitId !== tailAfter.id) {
  throw new Error('Хвост не активировался в той же группе после Головы');
}

// Действие «Удар Хвостом» доступно и находит соседнюю цель.
const tailNow = state.units.find(unit => unit.id === tailAfter.id)!;
const tailAttack = tailNow.attackTiles.find(tile => tile.name.includes('УДАР ХВОСТОМ'));
if (!tailAttack) throw new Error('У Хвоста нет действия «Удар Хвостом»');
const enemyUnit = state.units.find(unit => unit.player === 'player2')!;
const enemyHex = hexNeighbors(tailNow.position)[0]!;
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === enemyUnit.id
      ? { ...unit, deployed: true, reserve: false, position: enemyHex, hp: 20, maxHp: 20 }
      : unit,
  ),
}));
store.getState().selectAction(tailAttack.id);
state = store.getState();
if (!(state.activation?.targetIds ?? []).includes(enemyUnit.id)) {
  throw new Error('«Удар Хвостом» не нашёл соседнюю цель');
}

// «Взмах Хвоста»: когда Голова уходит под землю, Хвост покидает свой
// Гексон и атакует врагов вокруг старой позиции.
const sweepEnemy = state.units.find(unit => unit.player === 'player2')!;
const tailBeforeSweep = state.units.find(unit => unit.id === tailAfter.id)!;
const sweepEnemyHex = hexNeighbors(tailBeforeSweep.position)[0]!;
store.setState(current => ({
  ...current,
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  pendingActivationGroupId: null,
  units: current.units.map(unit => ({
    ...unit,
    activated: false,
    stateMarkers: [],
    timeMarkers: unit.id === headAfter.id ? 2 : 0,
    ...(unit.id === sweepEnemy.id
      ? {
          deployed: true,
          reserve: false,
          position: sweepEnemyHex,
          hp: 20,
          maxHp: 20,
          dead: false,
          defensePool: { defense: 0, agility: 0 },
        }
      : {}),
  })),
}));
store.getState().beginActivation(headAfter.id);
state = store.getState();
const burrowTile = state.units
  .find(unit => unit.id === headAfter.id)!
  .attackTiles.find(tile => tile.name.includes('УЙТИ ПОД ЗЕМЛЮ'));
if (!burrowTile) throw new Error('У Головы нет действия «Уйти под землю»');
const originalRandomForSweep = Math.random;
Math.random = () => 0;
try {
  store.getState().selectAction(burrowTile.id);
} finally {
  Math.random = originalRandomForSweep;
}
state = store.getState();
if (!state.logs.some(entry => entry.text.includes('Взмах Хвоста'))) {
  throw new Error('«Взмах Хвоста» не сработал при уходе Головы под землю');
}
const sweepEnemyAfter = state.units.find(unit => unit.id === sweepEnemy.id)!;
if (sweepEnemyAfter.hp >= 20) {
  throw new Error('«Взмах Хвоста» не нанёс урон');
}
const tailAfterSweep = state.units.find(unit => unit.id === tailAfter.id)!;
if (hexKey(tailAfterSweep.position) !== hexKey(headAfter.position)) {
  throw new Error('Хвост не занял место ушедшей под землю Головы');
}

// Смерть одной части означает смерть всей Составной миниатюры.
store.setState(current => ({
  units: current.units.map(unit =>
    unit.id === headAfter.id ? { ...unit, hp: 0 } : unit,
  ),
}));
state = store.getState();
if (!state.units.find(unit => unit.id === headAfter.id)!.dead) {
  throw new Error('Голова не отмечена мёртвой');
}
if (!state.units.find(unit => unit.id === tailAfter.id)!.dead) {
  throw new Error('Хвост не погиб вместе с Головой');
}

console.log('composite-lindwurm-smoke: ok');
