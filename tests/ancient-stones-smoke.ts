/**
 * Сценарий 8 «Камни Древних»: свойства поднятых артефактов по правилам.
 *
 *  - Торгвар: +1 Кубик Защиты от физического урона и иммунитет к «Кровотечению»;
 *  - Отраакс: три Маркера Времени и только Шаг/Бег/Атака Ближнего Боя/Концентрация;
 *  - Роуны: Полёт 2, Чутьё Эфира и Регенерация 1;
 *  - Ноктиис: проверяется отдельным движком смерти (artifactTriggerTurn).
 */
import { actionsFor } from '../src/lib/actions';
import {
  flightLevel,
  hasScenarioArtifact,
  regenerationLevel,
} from '../src/lib/abilities';
import { addStateMarker } from '../src/lib/stateMarkers';
import {
  activeActions,
  attackForecastForTarget,
  useGameStore,
} from '../src/store/gameStore';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import type { ActionTile, RosterUnitInput, Unit } from '../src/types/game';

const physicalStrike: ActionTile = {
  id: 'stone-physical',
  name: 'Удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const energyStrike: ActionTile = {
  id: 'stone-energy',
  name: 'Эфирный удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'electric',
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const rangedStrike: ActionTile = {
  id: 'stone-ranged',
  name: 'Выстрел',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 3,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const specialStrike: ActionTile = {
  id: 'stone-special',
  name: 'Особое действие',
  kind: 'special',
  timeCost: 1,
  range: 0,
};

const concentrate: ActionTile = {
  id: 'stone-concentrate',
  name: 'Концентрация',
  kind: 'concentrate',
  timeCost: 1,
  range: 0,
  pool: { attack: 1, mastery: 0, agility: 0 },
};

const rosterUnit = (
  id: string,
  extra: Partial<RosterUnitInput> = {},
): RosterUnitInput => ({
  id,
  name: id,
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 40,
  isLeader: false,
  keywords: [],
  abilities: [],
  equipment: [],
  ...extra,
});

useGameStore.getState().startGameWithRosters(
  [
    rosterUnit('stone-carrier', {
      attackTiles: [physicalStrike, rangedStrike, specialStrike, concentrate],
    }),
    rosterUnit('stone-defender'),
  ],
  [
    rosterUnit('stone-attacker', {
      attackTiles: [physicalStrike, energyStrike],
    }),
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);

const base = useGameStore.getState();
const center = base.grid.find(hex => base.hexsonCenters.has(hexKey(hex)))!;
const neighbor = hexNeighbors(center).find(hex =>
  base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const otherNeighbor = hexNeighbors(center).find(
  hex =>
    hexKey(hex) !== hexKey(neighbor) &&
    base.grid.some(cell => hexKey(cell) === hexKey(hex)),
)!;
const carrier = base.units.find(unit => unit.name === 'stone-carrier')!;
const defender = base.units.find(unit => unit.name === 'stone-defender')!;
const attacker = base.units.find(unit => unit.name === 'stone-attacker')!;

useGameStore.setState({
  ...base,
  units: base.units.map(unit => {
    if (unit.id === carrier.id) {
      return {
        ...unit,
        position: otherNeighbor,
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
        scenarioArtifact: 'stoneOtraaks',
      };
    }
    if (unit.id === defender.id) {
      return {
        ...unit,
        position: neighbor,
        deployed: true,
        reserve: false,
        hp: 10,
        maxHp: 10,
        scenarioArtifact: 'stoneTorgvar',
      };
    }
    return {
      ...unit,
      position: center,
      deployed: true,
      reserve: false,
      hp: 10,
      maxHp: 10,
    };
  }),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player2',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player2',
    controller: 'player2',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: physicalStrike.id,
    reachable: [],
    targetIds: [],
    hazardsTriggered: [],
    selectedTargetId: defender.id,
    counterOptions: [],
    pendingCounters: [],
    startPosition: center,
    startOrientation: 0,
  },
  selectionStack: [],
  pendingAttackStage: null,
  pendingStep11: null,
  logs: [],
});

// Торгвар: +1 Кубик Защиты только против физического урона.
const physicalForecast = attackForecastForTarget(
  useGameStore.getState(),
  defender.id,
);
if (!physicalForecast) {
  throw new Error('Не удалось построить предпросмотр физической атаки');
}
if (physicalForecast.defense !== physicalForecast.defenseBase.defense + 1) {
  throw new Error(
    `Камень Торгвара не дал +1 Защиты от физического урона: ${physicalForecast.defense} вместо ${physicalForecast.defenseBase.defense + 1}`,
  );
}
if (!physicalForecast.defenseNotes.some(note => note.includes('+1🛡'))) {
  throw new Error('Камень Торгвара не отмечен в предпросмотре защиты');
}

useGameStore.setState({
  ...useGameStore.getState(),
  activation: {
    ...useGameStore.getState().activation!,
    selectedActionId: energyStrike.id,
  },
});
const energyForecast = attackForecastForTarget(
  useGameStore.getState(),
  defender.id,
);
if (!energyForecast) {
  throw new Error('Не удалось построить предпросмотр электрической атаки');
}
if (energyForecast.defense !== energyForecast.defenseBase.defense) {
  throw new Error(
    `Камень Торгвара дал Защиту против электрического урона: ${energyForecast.defense}`,
  );
}

// Торгвар: иммунитет к «Кровотечению» из любых источников и с любым
// вариантом хранения артефакта (одиночный или «Вместительный»).
const defenderNow = useGameStore
  .getState()
  .units.find(unit => unit.id === defender.id)!;
const blocked = addStateMarker(defenderNow, 'bleeding');
if (blocked.applied) {
  throw new Error('Камень Торгвара не защитил от Маркера «Кровотечение»');
}
const blockedByList = addStateMarker(
  {
    ...defenderNow,
    scenarioArtifact: undefined,
    scenarioArtifacts: ['stoneTorgvar'],
  },
  'bleeding',
);
if (blockedByList.applied) {
  throw new Error('Камень Торгвара в списке артефактов не защитил от «Кровотечения»');
}
const poisoned = addStateMarker(defenderNow, 'poisoned');
if (!poisoned.applied) {
  throw new Error('Камень Торгвара ошибочно блокирует «Отравление»');
}

// Отраакс: доступны только Шаг, Бег, Атака Ближнего Боя и Концентрация;
// дальняя атака и особое действие недоступны.
const carrierNow = useGameStore
  .getState()
  .units.find(unit => unit.id === carrier.id)!;
const allowedKinds = new Set([
  'step',
  'run',
  'meleeAttack',
  'concentrate',
]);
const carrierActions = actionsFor(carrierNow);
if (carrierActions.some(tile => !allowedKinds.has(tile.kind))) {
  throw new Error(
    `Камень Отраакса не ограничил действия: ${carrierActions.map(tile => tile.kind).join(', ')}`,
  );
}
if (!carrierActions.some(tile => tile.kind === 'meleeAttack')) {
  throw new Error('Камень Отраакса ошибочно запретил Атаку Ближнего Боя');
}

// Особые действия из specialAttackTiles тоже недоступны носителю Отраакса.
const runSpecial: ActionTile = {
  ...specialStrike,
  id: 'stone-run-special',
  requiresRunAction: true,
};
const beforeSpecial = useGameStore.getState();
useGameStore.setState({
  ...beforeSpecial,
  activeUnitId: carrierNow.id,
  activation: {
    ...beforeSpecial.activation!,
    unitId: carrierNow.id,
    usage: { actionIds: ['run'], attackUsed: false, timeSpent: 2 },
  },
  units: beforeSpecial.units.map(unit =>
    unit.id === carrierNow.id
      ? { ...unit, specialAttackTiles: [runSpecial] }
      : unit,
  ),
});
const carrierActiveActions = activeActions(useGameStore.getState());
if (carrierActiveActions.some(tile => tile.id === runSpecial.id)) {
  throw new Error('Камень Отраакса не скрыл особое действие после Бега');
}

// Отраакс: три Маркера Времени на Активацию.
useGameStore.setState({
  ...useGameStore.getState(),
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  units: useGameStore.getState().units.map(unit =>
    unit.id === carrier.id ? { ...unit, timeMarkers: 0 } : unit,
  ),
});
useGameStore.getState().beginActivation(carrier.id, undefined, {
  skipOfficerPrompt: true,
  skipStartHazards: true,
});
const activatedCarrier = useGameStore
  .getState()
  .units.find(unit => unit.id === carrier.id)!;
if (activatedCarrier.timeMarkers !== 3) {
  throw new Error(
    `Камень Отраакса выдал ${activatedCarrier.timeMarkers} Маркеров Времени вместо 3`,
  );
}

// Роуна: Полёт 2, Чутьё Эфира (проверяется движком Вихрей) и Регенерация 1.
const rouna: Unit = {
  ...carrierNow,
  scenarioArtifact: 'stoneRouna',
  scenarioArtifacts: undefined,
};
if (flightLevel(rouna) !== 2) {
  throw new Error('Камень Роуны не дал Полёт 2');
}
if (regenerationLevel(rouna) !== 1) {
  throw new Error('Камень Роуны не дал Регенерацию 1');
}

// «Вместительный»: несколько артефактов одновременно.
const both = {
  ...carrierNow,
  scenarioArtifact: undefined,
  scenarioArtifacts: ['stoneTorgvar', 'stoneRouna'] as const,
};
if (
  !hasScenarioArtifact(both, 'stoneTorgvar') ||
  !hasScenarioArtifact(both, 'stoneRouna')
) {
  throw new Error('Носитель двух Камней не получает оба артефакта');
}

console.log(
  'OK: Камни Древних — Торгвар, Отраакс и Роуны дают бонусы по правилам',
);
