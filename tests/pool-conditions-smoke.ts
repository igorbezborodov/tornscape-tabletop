/**
 * Два «исчезающих» кубика из отчёта:
 *  - Дальмар теряет зелёный кубик против «Генератора Миража»;
 *  - у Креа появляется зелёный кубик рядом с Бойдом («Вдохновляющая Баллада»).
 * Проверяем и сам пул, и пояснение к нему.
 */
import cards from '../data/unit-cards.json';
import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterUnitOption,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { useGameStore, attackForecastForTarget } from '../src/store/gameStore';
import type { ActionTile } from '../src/types/game';

const cardUnits = Object.values(cards.units) as Array<Record<string, any>>;
const optionFor = (slug: string): RosterUnitOption & { quantity: number } => {
  const card = cardUnits.find(item => item.slug === slug);
  if (!card) throw new Error(`Нет карточки ${slug}`);
  return {
    optionId: `test-${slug}`,
    unitId: `test-${slug}`,
    slug,
    name: card.name,
    points: 50,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    cardName: card.catalogName ?? card.name,
    health: card.health,
    defenseDice: card.defenseDice,
    agilityDice: card.agilityDice,
    moveStep: card.moveStep,
    moveRun: card.moveRun,
    size: card.size,
    faith: card.faith,
    actions: card.actions,
    abilities: card.abilities,
    keywords: card.keywords,
    requires: [],
    quantity: 1,
  } as never;
};

const build = (tag: string, slugs: string[]) => {
  const selection = createEmptySelection(999);
  selection.heroName = `Лидер ${tag}`;
  for (const slug of slugs) selection.units.push(optionFor(slug));
  return selection;
};

const start = (p1: string[], p2: string[]) => {
  useGameStore.getState().startGameWithRosters(
    expandUnitsForBattle(build('p1', p1)),
    expandUnitsForBattle(build('p2', p2)),
    { scenario: 'meetingEngagement' },
  );
  const state = useGameStore.getState();
  const plain = state.grid.filter(hex => !state.terrain.has(hexKey(hex)));
  const byPlayer = (player: 'player1' | 'player2') =>
    state.units.filter(unit => unit.player === player);
  useGameStore.setState({
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: byPlayer('player1')[0].id,
    defenseChoice: 'shield',
    units: state.units.map((unit, index) => ({
      ...unit,
      position: plain[index] ?? unit.position,
      deployed: true,
      reserve: false,
      activated: false,
      defenseBonus: 0,
      defenseAgilityBonus: 0,
    })),
  });
  return useGameStore.getState();
};

const selectAttack = (
  attackerId: string,
  targetId: string,
  tile: ActionTile,
) => {
  const attacker = useGameStore.getState().units.find(unit => unit.id === attackerId)!;
  useGameStore.setState({
    units: useGameStore.getState().units.map(unit =>
      unit.id === attacker.id
        ? {
            ...unit,
            attackTiles: [
              ...unit.attackTiles.filter(item => item.id !== tile.id),
              tile,
            ],
          }
        : unit,
    ),
    activation: {
      unitId: attacker.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: tile.id,
      reachable: [],
      targetIds: [targetId],
      hazardsTriggered: [],
      selectedTargetId: targetId,
      counterOptions: [],
      pendingCounters: [],
      startPosition: attacker.position,
    },
  });
  return attackForecastForTarget(useGameStore.getState(), targetId)!;
};

// 1. Дальмар против Сааха: Мираж 1 снимает зелёный кубик.
let state = start(['dalmar_shultz_unit'], ['saah_light_light_rifle']);
const dalmar = state.units.find(unit => unit.player === 'player1')!;
const saah = state.units.find(unit => unit.player === 'player2')!;
const shot = dalmar.attackTiles.find(tile => tile.kind === 'rangedAttack')!;
const mirage = selectAttack(dalmar.id, saah.id, shot);
if (
  mirage.attack.attack !== 4 ||
  mirage.attack.mastery !== 2 ||
  mirage.attack.agility !== 0 ||
  mirage.attackBase.agility !== 1
) {
  throw new Error(`Дальмар/Миражи: ${JSON.stringify(mirage.attack)}`);
}
if (!mirage.attackNotes.some(note => note.includes('Генератор Миража'))) {
  throw new Error(`Дальмар/Миражи: нет пояснения ${mirage.attackNotes.join('; ')}`);
}

// 2. Креа рядом с Бойдом: +1 зелёный от Баллады, +1 белый от Реакции.
state = start(['dalmar_shultz_unit'], ['boyd', 'tormentor_krea']);
const enemyAttacker = state.units.find(unit => unit.player === 'player1')!;
const krea = state.units.find(unit => /Крэа/.test(unit.name))!;
const boyd = state.units.find(unit => /Бойд/.test(unit.name))!;
useGameStore.setState({
  units: useGameStore.getState().units.map(unit =>
    unit.id === boyd.id ? { ...unit, position: krea.position } : unit,
  ),
});
const poisonTile: ActionTile = {
  id: 'test-poison',
  name: 'ТЕСТОВЫЙ ЯД',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 1,
  damageType: 'poison',
  pool: { attack: 4, mastery: 2, agility: 1 },
};
const before = selectAttack(enemyAttacker.id, krea.id, poisonTile);
if (before.defense !== 1 || before.agility !== 3) {
  throw new Error(`Креа/Баллада до Реакции: ${before.defense}/${before.agility}`);
}
useGameStore.getState().declareReaction(krea.id, 'defend');
const after = attackForecastForTarget(
  useGameStore.getState(),
  krea.id,
)!;
if (after.defense !== 2 || after.agility !== 3) {
  throw new Error(`Креа/Баллада после Реакции: ${after.defense}/${after.agility}`);
}
if (
  !after.defenseNotes.some(note => note.includes('Вдохновляющая Баллада')) ||
  !after.defenseNotes.some(note => note.includes('Реакция'))
) {
  throw new Error(`Креа/Баллада: нет пояснений ${after.defenseNotes.join('; ')}`);
}

console.log('Пулы Дальмара и Креа совпадают с карточными модификаторами.');
