/**
 * «Мародер» забирает Маркер только после убийства в Ближнем Бою.
 * Убийство Дистанционной Атакой не должно передавать Маркер.
 */
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type {
  ActionTile,
  ScenarioMarker,
} from '../src/types/game';

const strike: ActionTile = {
  id: 'marauder-strike',
  name: 'УДАР',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  pool: { attack: 2, mastery: 0, agility: 0 },
};

const unit = (
  id: string,
  name: string,
  abilities: Array<{ name: string; text: string }> = [],
) => ({
  unitId: id,
  slug: id,
  name,
  points: 50,
  limit: 1,
  weight: 0,
  uniqKey: null,
  imageUrl: null,
  cardImageUrl: null,
  cardBackImageUrl: null,
  requires: [],
  quantity: 1,
  optionId: `o-${id}`,
  health: 10,
  defenseDice: 0,
  moveStep: 3,
  moveRun: 6,
  size: 'infantry' as const,
  attackTiles: [strike],
  abilities,
});

const build = (tag: string, marauder: boolean): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push(
    unit(
      `${tag}-killer`,
      `Мародер ${tag}`,
      marauder
        ? [{ name: 'МАРОДЕР', text: 'Забирает Маркер убитого в ближнем бою.' }]
        : [],
    ),
  );
  selection.units.push(unit(`${tag}-ally`, `Союзник ${tag}`));
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1', true)),
  [unit('p2-target', 'Цель'), unit('p2-guard', 'Страж')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = store.getState();
const killer = base.units.find(item => item.name === 'Мародер p1')!;
const target = base.units.find(item => item.name === 'Цель')!;
const guard = base.units.find(item => item.name === 'Страж')!;
const ally = base.units.find(item => item.name === 'Союзник p1')!;
if (!killer || !target || !guard || !ally) throw new Error('Не найдены миниатюры');

const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
const killerHex = plainHexes[0]!;
const targetHex = plainHexes[1]!;
const guardHex = plainHexes[2]!;
const allyHex = plainHexes[3]!;

const markerFor = (targetId: string): ScenarioMarker => ({
  id: 'marauder-marker',
  kind: 'portable',
  position: targetHex,
  owner: 'player2',
  carrierUnitId: targetId,
});

const run = (kind: 'melee' | 'ranged') => {
  store.setState({
    ...base,
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: killer.id,
    activation: {
      unitId: killer.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: strike.id,
      reachable: [],
      targetIds: [target.id],
      hazardsTriggered: [],
      selectedTargetId: target.id,
      counterOptions: [],
      pendingCounters: [],
      startPosition: killerHex,
    },
    units: base.units.map(item => ({
      ...item,
      deployed: true,
      reserve: false,
      activated: false,
      timeMarkers: 0,
      position:
        item.id === killer.id
          ? killerHex
          : item.id === target.id
            ? targetHex
            : item.id === guard.id
              ? guardHex
              : allyHex,
      attackTiles: item.id === killer.id ? [strike] : item.attackTiles,
      hp: item.id === target.id ? 0 : item.hp,
      maxHp: item.maxHp,
      dead: false,
      statuses: [],
      stateMarkers: [],
      boundToUnitId: null,
    })),
    scenarioMarkers: [markerFor(target.id)],
    pendingStep11: {
      attackerId: killer.id,
      targetId: target.id,
      kind,
      damageType: 'physical',
      dyingIds: [target.id],
    },
    pendingAttack: null,
    pendingAttackStage: null,
    pendingRampageCancel: null,
    selectionStack: [],
    logs: [],
    matchFinished: false,
  });
  const random = Math.random;
  Math.random = () => 0.1;
  try {
    store.getState().finishStep11();
  } finally {
    Math.random = random;
  }
  const state = store.getState();
  return state.scenarioMarkers.find(marker => marker.id === 'marauder-marker')!;
};

const meleeMarker = run('melee');
if (meleeMarker.carrierUnitId !== killer.id) {
  throw new Error('«Мародер» не забрал Маркер после убийства в Ближнем Бою');
}

const rangedMarker = run('ranged');
if (rangedMarker.carrierUnitId === killer.id) {
  throw new Error('«Мародер» забрал Маркер после Дистанционной Атаки');
}

console.log('OK: Мародер работает только в Ближнем Бою');
