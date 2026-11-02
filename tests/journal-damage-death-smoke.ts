/**
 * Структурированный журнал должен содержать урон и гибель, а не только
 * текстовые записи: пост-игровой разбор и аналитика читают battleJournal.events.
 */
import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { hasAbility } from '../src/lib/abilities';
import { hexKey, hexNeighbors } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';
import type { ActionTile, Unit } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-unit`, slug: `${tag}-unit`, name: `Боец ${tag}`, points: 50,
    quantity: 1, limit: 1, weight: 0, uniqKey: null, imageUrl: null,
    cardImageUrl: null, cardBackImageUrl: null, requires: [],
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const sword: ActionTile = {
  id: 'journal-test-attack', name: 'Тестовая атака', kind: 'meleeAttack',
  timeCost: 1, range: 1, damage: 3, damageType: 'physical',
  pool: { attack: 3, agility: 0, mastery: 0 },
};
const clean = (unit: Unit, position: { q: number; r: number }, hp: number): Unit => ({
  ...unit, position, size: 'infantry', deployed: true, reserve: false,
  flankReady: false, hp, maxHp: 20, timeMarkers: 2, activated: false,
  stateMarkers: [], statuses: [], keywords: [], abilities: [], faithDomains: [],
  attackTiles: [], equipment: [],
});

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
const attacker = { ...clean(attackerBase, attackerHex, 20), attackTiles: [sword] };
const target = {
  ...clean(targetBase, center, 1),
  defensePool: { defense: 0, agility: 0 },
  abilities: [{ name: 'ХАДИР-АЙН: АВТОИНЬЕКТОР' }],
};
if (!hasAbility(target, 'ХАДИР-АЙН: АВТОИНЬЕКТОР')) {
  throw new Error('У тестовой цели не распознан «Автоиньектор»');
}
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
  battleJournal: {
    ...(base.battleJournal ?? {
      version: 2, id: 'journal-test', startedAt: Date.now(), scenario: 'meetingEngagement',
      hazard: 'none', players: { player1: { units: [], godCards: [] }, player2: { units: [], godCards: [] } },
      entries: [], events: [], score: null, stats: null,
    }),
    events: [],
  },
});
const originalRandom = Math.random;
Math.random = () => 0;
try {
  store.getState().confirmAttack(target.id, { skipReactions: true });
  for (let guard = 0; guard < 20; guard += 1) {
    if (!store.getState().pendingAttackStage) break;
    store.getState().continueAttack(true);
  }
  store.getState().finishStep11();
} finally {
  Math.random = originalRandom;
}
const state = store.getState();
const events = state.battleJournal?.events ?? [];
const damage = events.filter(event => event.type === 'damage' && event.target?.id === target.id);
const deaths = events.filter(event => event.type === 'death' && event.target?.id === target.id);
console.log('damage events', damage.length, damage.map(e => ({ amount: e.amount, hp: e.data?.hp, step: e.step })), 'death events', deaths.length);
if (damage.length === 0) throw new Error('В журнале нет события damage');
if (damage[0]!.amount === undefined || damage[0]!.amount <= 0) {
  throw new Error('Событие damage без количества урона');
}
if (deaths.length !== 1) {
  throw new Error(`Ожидалось одно событие death, получено ${deaths.length}`);
}
if (!state.units.find(unit => unit.id === target.id)?.dead) {
  throw new Error('Цель не отмечена мёртвой');
}
if (state.logs.some(entry => entry.text.includes('Автоиньектор'))) {
  throw new Error('«Автоиньектор» сработал при смертельном уроне');
}

// Журнал показывается старыми записями вверх: шаги одной атаки должны идти
// сверху вниз в том же порядке, в котором они происходили.
const displayedLogs = state.logs.slice().reverse().map(entry => entry.text);
const attackStart = displayedLogs.findIndex(
  text => text.includes('атакует') && text.includes('Тестовая атака'),
);
if (attackStart < 0) throw new Error('В журнале нет записи об объявлении атаки');
const attackStepNumbers = displayedLogs
  .slice(attackStart + 1)
  .map(text => /^Шаг (\d+)/.exec(text))
  .filter((match): match is RegExpExecArray => Boolean(match))
  .map(match => Number(match[1]));
if (attackStepNumbers.length < 2) {
  throw new Error('После объявления атаки в журнале нет шагов расчёта');
}
for (let index = 1; index < attackStepNumbers.length; index += 1) {
  if (attackStepNumbers[index]! < attackStepNumbers[index - 1]!) {
    throw new Error(
      `Шаги атаки в журнале идут не сверху вниз: ${attackStepNumbers.join(', ')}`,
    );
  }
}

console.log('journal-damage-death-smoke: ok');
