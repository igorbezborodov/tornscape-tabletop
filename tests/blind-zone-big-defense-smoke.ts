/**
 * «Атака без видимости» и «Преимущество Больших Миниатюр»:
 * цель в Слепой Зоне получает +1 Кубик Защиты за невидимость, но не
 * получает бонус большой миниатюры из своей защитной зоны.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import {
  generateHexsonGrid,
  hexesOfHexson,
  hexKey,
  hexsonLine,
} from '../src/lib/hex';
import { attackForecastForTarget, useGameStore } from '../src/store/gameStore';
import { bigMiniatureDefenseBonus, canSee } from '../src/lib/visibility';
import type { ActionTile, HexCoord } from '../src/types/game';

const blindShot: ActionTile = {
  id: 'blind-shot',
  name: 'СЛЕПОЙ ВЫСТРЕЛ',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 8,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 2, mastery: 0, agility: 0 },
  attackWithoutVisibility: true,
};

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-shooter`,
    slug: `${tag}-shooter`,
    name: `Стрелок ${tag}`,
    points: 50,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}-shooter`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    moveRun: 6,
    size: 'infantry',
    attackTiles: [blindShot],
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  [
    {
      unitId: 'p2-big',
      slug: 'p2-big',
      name: 'Большая цель',
      points: 50,
      limit: 1,
      weight: 0,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: 'o-p2-big',

      maxHp: 10,
      movement: 3,
      runMovement: 6,
      defensePool: { defense: 0, agility: 0 },
      size: 'big',
      attackTiles: [],
    },
    {
      unitId: 'p2-guard',
      slug: 'p2-guard',
      name: 'Страж',
      points: 50,
      limit: 1,
      weight: 0,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: 'o-p2-guard',

      maxHp: 10,
      movement: 3,
      runMovement: 6,
      defensePool: { defense: 0, agility: 0 },
      size: 'infantry',
      attackTiles: [],
    },
  ],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const attacker = base.units.find(unit => unit.name === 'Стрелок p1')!;
const bigTarget = base.units.find(unit => unit.name === 'Большая цель')!;
const guard = base.units.find(unit => unit.name === 'Страж')!;
if (!attacker || !bigTarget || !guard) throw new Error('Не найдены миниатюры');

const { hexsonCenters } = generateHexsonGrid(9);
const targetCenter: HexCoord = { q: 1, r: 2 };
const coverCenter: HexCoord = { q: 4, r: 1 };
const targetPosition = hexsonLine(targetCenter, coverCenter)[1];
const attackerPosition: HexCoord = coverCenter;
const guardPosition: HexCoord = { q: targetCenter.q - 2, r: targetCenter.r - 2 };
const terrain = new Map(
  hexesOfHexson(coverCenter).map(hex => [
    hexKey(hex),
    { type: 'ruins' as const },
  ]),
);

const bigTargetAtPosition = { ...bigTarget, position: targetPosition, size: 'big' as const };
const attackerAtPosition = { ...attacker, position: attackerPosition };
const visibility = canSee(
  attackerAtPosition,
  bigTargetAtPosition,
  terrain,
  hexsonCenters,
);
if (visibility.visible || !visibility.inDefenderBlindZone) {
  throw new Error('Тестовая расстановка не помещает атакующего в Слепую Зону цели');
}
if (
  bigMiniatureDefenseBonus(
    bigTargetAtPosition,
    attackerAtPosition,
    terrain,
    hexsonCenters,
  ) !== 1
) {
  throw new Error('Тестовая расстановка не даёт Преимущество Большой Миниатюры');
}

store.setState({
  ...base,
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: attacker.id,
  activation: {
    unitId: attacker.id,
    owner: 'player1',
    controller: 'player1',
    usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
    selectedActionId: blindShot.id,
    reachable: [],
    targetIds: [bigTarget.id],
    hazardsTriggered: [],
    selectedTargetId: bigTarget.id,
    counterOptions: [],
    pendingCounters: [],
    startPosition: attackerPosition,
  },
  units: base.units.map(unit =>
    unit.id === attacker.id
      ? { ...attackerAtPosition, attackTiles: [blindShot] }
      : unit.id === bigTarget.id
        ? { ...bigTargetAtPosition, attackTiles: [] }
        : { ...unit, position: guardPosition },
  ),
  terrain,
  hexsonCenters,
  pendingStep11: null,
  pendingAttack: null,
  pendingAttackStage: null,
  pendingRampageCancel: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
});

const forecast = attackForecastForTarget(store.getState(), bigTarget.id);
if (!forecast) throw new Error('Не удалось построить прогноз атаки');
if (forecast.defense !== 1) {
  throw new Error(
    `В Слепой Зоне ожидался 1 Кубик Защиты за невидимость, получено ${forecast.defense}`,
  );
}

console.log('OK: в Слепой Зоне нет Преимущества Больших Миниатюр');
