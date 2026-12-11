/**
 * «Пилотируемый»: при уничтожении техники появляется Пилот-инженер или
 * Глашатай Прелатов. Каждый успех броска 5 Кубиков Атаки снимает 1 Жизнь;
 * при пяти успехах новая миниатюра погибает, а не остаётся с 1 Жизнью.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-unit`, slug: `${tag}-unit`, name: `Машина ${tag}`, points: 80,
    quantity: 1, limit: 1, weight: 0, uniqKey: null, imageUrl: null,
    cardImageUrl: null, cardBackImageUrl: null, requires: [],
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const sword: ActionTile = {
  id: 'piloted-test-attack', name: 'Тестовая атака', kind: 'meleeAttack',
  timeCost: 1, range: 1, damage: 1, damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
};
const clean = (unit: Unit, position: { q: number; r: number }): Unit => ({
  ...unit, position, size: 'infantry', deployed: true, reserve: false,
  flankReady: false, hp: 1, maxHp: 10, timeMarkers: 2, activated: false,
  stateMarkers: [], statuses: [], keywords: [], abilities: [], faithDomains: [],
  attackTiles: [], equipment: [],
});

const run = (abilityText: string): { log: string; transformed: Unit | undefined } => {
  store.getState().startGameWithRosters(
    expandUnitsForBattle(build('p1')),
    expandUnitsForBattle(build('p2')),
    { scenario: 'meetingEngagement' },
  );
  const base = store.getState();
  const attackerBase = base.units.find(unit => unit.player === 'player1')!;
  const targetBase = base.units.find(unit => unit.player === 'player2')!;
  const center = base.grid.find(hex => !base.terrain.get(hexKey(hex)))!;
  const attackerHex = hexNeighbors(center)[0]!;
  const attacker = { ...clean(attackerBase, attackerHex), attackTiles: [sword] };
  const target = {
    ...clean(targetBase, center),
    defensePool: { defense: 0, agility: 0 },
    abilities: [{ name: 'ПИЛОТИРУЕМЫЙ', text: abilityText }],
  };
  store.setState({
    units: base.units.map(unit => {
      if (unit.id === attacker.id) return attacker;
      if (unit.id === target.id) return target;
      return { ...unit, deployed: false, reserve: false, hp: 1 };
    }),
    terrain: new Map(), whirlwinds: [], setupStage: 'complete', phase: 'activation',
    currentPlayer: 'player1', activeUnitId: attacker.id,
    activation: {
      unitId: attacker.id, owner: 'player1', controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: sword.id, reachable: [], targetIds: [target.id],
      hazardsTriggered: [], selectedTargetId: target.id, targetConfirmed: true,
      counterOptions: [], pendingCounters: [], startPosition: attackerHex,
    },
    ethereal: emptyEtherealState(), pendingActionRoll: null, pendingFaithAction: null,
    pendingFaithChoices: [], pendingSealFaith: null, pendingPotion: null,
    pendingAttack: null, pendingAttackStage: null, pendingStep11: null,
    pendingSurface: null, pendingWhirlwindDomain: null,
    selectionStack: [], reachable: [], logs: [], matchFinished: false,
  });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    store.getState().confirmAttack(target.id, { skipReactions: true });
    for (let guard = 0; guard < 20; guard += 1) {
      if (!store.getState().pendingAttackStage) break;
      store.getState().continueAttack(true);
    }
    store.getState().finishStep11?.();
  } finally {
    Math.random = originalRandom;
  }
  const state = store.getState();
  const log = state.logs.find(entry => entry.text.includes('Пилотируемый'))?.text ?? '';
  const transformed = state.units.find(unit => unit.transformed);
  return { log, transformed };
};

const pilot = run('Потеряв последнюю единицу жизни, трансформируется в Пилота-инженера Ангельна. Совершите бросок 5 Кубиков Атаки: за каждый успех Пилот-инженер Ангельна получает 1 Урон.');
if (!pilot.log.includes('Пилот-инженер Ангельна')) {
  throw new Error(`Пилот не сработал: ${pilot.log}`);
}
if (!pilot.log.includes('погибает')) {
  throw new Error(`При пяти успехах пилот не погиб: ${pilot.log}`);
}
if (pilot.transformed) {
  throw new Error('Пилот остался на поле с нулём Жизней');
}

const herald = run('Потеряв последнюю единицу жизни, трансформируется в Глашатая Прелатов. Совершите бросок 5 Кубиков Атаки: за каждый успех Глашатай Прелатов получает 1 Урон.');
if (!herald.log.includes('Глашатай Прелатов')) {
  throw new Error(`Алтарный Колосс превратился не в Глашатая: ${herald.log}`);
}
if (!herald.log.includes('погибает')) {
  throw new Error(`При пяти успехах Глашатай не погиб: ${herald.log}`);
}
if (herald.transformed) {
  throw new Error('Глашатай остался на поле с нулём Жизней');
}

const engineer = run('Потеряв последнюю единицу жизни, трансформируется в Фронтового Инженера Кригмарка. Совершите бросок 5 Кубиков Атаки: за каждый успех Фронтовой Инженер Кригмарка получает 1 Урон.');
if (!engineer.log.includes('Фронтовой Инженер Кригмарка')) {
  throw new Error(`Некрокампфваген превратился не в инженера Кригмарка: ${engineer.log}`);
}

console.log('piloted-transform-smoke: ok');
