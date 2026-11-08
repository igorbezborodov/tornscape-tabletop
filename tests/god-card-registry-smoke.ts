import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { emptyEtherealState } from '../src/lib/etherealPhenomena';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Лидер ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}-0`,
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};
const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const p1 = base.units.find(unit => unit.player === 'player1')!;
const p2 = base.units.find(unit => unit.player === 'player2')!;
const card = {
  slug: 'despair',
  name: 'Отчаяние',
  faithCost: 0,
  domains: ['noktiis'],
  tags: [],
};
store.setState({
  units: base.units.map(unit =>
    unit.id === p1.id || unit.id === p2.id
      ? {
          ...unit,
          deployed: true,
          hp: 20,
          maxHp: 20,
          position: { q: 0, r: 0 },
          defensePool: { defense: 0, agility: 0 },
        }
      : unit,
  ),
  setupStage: 'complete',
  phase: 'activation',
  currentPlayer: 'player1',
  activeUnitId: p1.id,
  activation: null,
  ethereal: emptyEtherealState(),
  godHand: { player1: [card], player2: [] },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  faithByDomain: {
    player1: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 },
    player2: { torgvar: 1, otraaks: 1, rouna: 1, noktiis: 1 },
  },
  faithMarkers: { player1: 4, player2: 4 },
  pendingGodCard: null,
  selectionStack: [],
  logs: [],
  matchFinished: false,
});
store.getState().prepareGodCard('despair');
if (!store.getState().pendingGodCard) throw new Error('Карта не подготовлена');
const completeGodAttack = () => {
  let guard = 0;
  while (store.getState().pendingAttackStage && guard < 24) {
    store.getState().continueAttack(true);
    guard += 1;
  }
  if (store.getState().pendingAttackStage) {
    throw new Error('Пошаговая атака Карты Бога не завершилась');
  }
};
const originalRandom = Math.random;
Math.random = () => 0;
try {
  store.getState().playGodCard(p2.id);
  store.getState().passGodPriority();
  store.getState().passGodPriority();
  const staged = store.getState();
  if (
    staged.pendingAttackStage?.role !== 'god' ||
    staged.pendingGodAttack?.cardSlug !== 'despair'
  ) {
    throw new Error('«Отчаяние» не открыло пошаговое окно атаки');
  }
  completeGodAttack();
} finally {
  Math.random = originalRandom;
}
const after = store.getState();
const target = after.units.find(unit => unit.id === p2.id)!;
const logs = after.logs.map(entry => entry.text).join('\n');
console.log('despair target hp', target.hp, after.logs[0]?.text);
if (target.hp !== 15) {
  throw new Error(
    `«Отчаяние» должно нанести 5 урона пятью критическими кубиками, сейчас ${target.hp}`,
  );
}
if ((logs.match(/🟥/g) ?? []).length !== 5) {
  throw new Error(`«Отчаяние» бросило не 5 Кубиков Атаки: ${logs}`);
}
if (after.faithByDomain.player1.noktiis !== 1) {
  throw new Error(
    `За критические успехи Карты Бога начислена Вера: ${after.faithByDomain.player1.noktiis}`,
  );
}
if (after.faithMarkers.player1 !== 4) {
  throw new Error(
    `Карта Бога изменила запас Веры атакующего: ${after.faithMarkers.player1}`,
  );
}
if (/Веры атакующему/.test(logs)) {
  throw new Error(`В журнале осталось начисление Веры за Карту Бога: ${logs}`);
}
if (!logs.includes('Тест на Панику')) {
  throw new Error('«Отчаяние» не провело Тест на Панику цели');
}
console.log('OK god card registry');
