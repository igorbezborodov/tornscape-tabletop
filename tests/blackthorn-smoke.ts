import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import { hexKey } from '../src/lib/hex';
import { useGameStore } from '../src/store/gameStore';

const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`, slug: `${tag}-0`, name: `Боец ${tag}`, points: 100,
    limit: 1, weight: 0, uniqKey: null, imageUrl: null, cardImageUrl: null,
    cardBackImageUrl: null, requires: [], quantity: 1, optionId: `o-${tag}`,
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
const ally = base.units.find(unit => unit.player === 'player1')!;
const enemy = base.units.find(unit => unit.player === 'player2')!;
const plainHexes = base.grid.filter(
  hex =>
    !base.terrain.has(hexKey(hex)) &&
    !base.whirlwinds.some(whirlwind => hexKey(whirlwind.position) === hexKey(hex)),
);
if (plainHexes.length < 2) throw new Error('Не найдены равнинные гексы');
const wrath = {
  slug: 'wrath_of_blackthorn',
  name: 'Гнев Терновника',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    'Все миниатюры с правилом Проводник Смерти увеличивают его уровень на 1 до конца этой активации. Поменяйте приверженность всех Вихрей, уже имеющих приверженность, на Жизнь.',
};
const champion = {
  slug: 'blackthorn_champion',
  name: 'Чемпион Терновника',
  faithCost: 0,
  domains: [],
  tags: [],
  conditionText: 'В начале Активации любой Миниатюры.',
  effectText:
    'До конца активации Союзная Миниатюра с Проводником Смерти получает +1 красный кубик и Вытягивание Жизни к Действию: Атака Ближнего Боя и увеличивает уровень способности Проводник Смерти на 1, если это возможно.',
};
const conduitAbility = {
  name: 'ПРОВОДНИК СМЕРТИ - УР.1',
  text: 'Соседние враги получают урон при гибели носителя.',
};
const prepareState = (card: typeof wrath | typeof champion) =>
  store.setState({
    setupStage: 'complete', phase: 'activation', currentPlayer: 'player1',
    activeUnitId: ally.id,
    units: base.units.map(unit => ({
      ...unit,
      deployed: true,
      reserve: false,
      abilities:
        unit.id === ally.id
          ? [...(unit.abilities ?? []), conduitAbility]
          : unit.abilities,
      deathConduitBonus: 0,
      meleeLifeDrainUntilActivation: false,
      position:
        unit.id === ally.id
          ? plainHexes[0]
          : unit.id === enemy.id
            ? plainHexes[1]
            : unit.position,
    })),
    whirlwinds: base.whirlwinds.map((whirlwind, index) =>
      index === 0
        ? { ...whirlwind, domain: 'otraaks', allegiance: 'player1' }
        : index === 1
          ? { ...whirlwind, domain: 'noktiis', allegiance: null }
          : { ...whirlwind, domain: null, allegiance: null },
    ),
    activation: {
      unitId: ally.id, owner: 'player1', controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: null, reachable: [], targetIds: [], hazardsTriggered: [],
      selectedTargetId: null, counterOptions: [], pendingCounters: [],
      startPosition: plainHexes[0],
    },
    godHand: { player1: [card], player2: [] },
    godDeck: { player1: [], player2: [] },
    godDiscard: { player1: [], player2: [] },
    faithByDomain: {
      player1: { torgvar: 10, otraaks: 10, rouna: 10, noktiis: 10 },
      player2: { torgvar: 10, otraaks: 10, rouna: 10, noktiis: 10 },
    },
    faithMarkers: { player1: 10, player2: 10 },
    pendingGodCard: null, resolvingGodCardPlayer: 'player1', godPriority: 'player1',
    selectionStack: [], logs: [], matchFinished: false,
  });

prepareState(wrath);
store.getState().prepareGodCard('wrath_of_blackthorn');
if (!store.getState().pendingGodCard) throw new Error('Гнев Терновника не подготовлен');
store.getState().playGodCard();
let state = store.getState();
const boostedAlly = state.units.find(unit => unit.id === ally.id)!;
if (boostedAlly.deathConduitBonus !== 1) {
  throw new Error('Гнев Терновника не усилил Проводник Смерти');
}
const expectedDomains = ['rouna', 'rouna', null, null];
if (
  state.whirlwinds.some(
    (whirlwind, index) =>
      (whirlwind.domain ?? null) !== expectedDomains[index],
  )
) {
  throw new Error(
    `Гнев Терновника неверно изменил Приверженность Вихрей: ${state.whirlwinds
      .map(whirlwind => whirlwind.domain)
      .join(', ')}`,
  );
}
if (state.whirlwinds[0].allegiance !== 'player1') {
  throw new Error('Гнев Терновника изменил владельца Вихря');
}
store.getState().finishActivation();
state = store.getState();
if ((state.units.find(unit => unit.id === ally.id)?.deathConduitBonus ?? 0) !== 0) {
  throw new Error('Бонус Проводника Смерти не снят в конце Активации');
}

prepareState(champion);
store.getState().prepareGodCard('blackthorn_champion');
if (!store.getState().pendingGodCard) throw new Error('Чемпион Терновника не подготовлен');
store.getState().playGodCard(ally.id);
state = store.getState();
const championed = state.units.find(unit => unit.id === ally.id)!;
if (championed.deathConduitBonus !== 1) {
  throw new Error('Чемпион Терновника не усилил Проводник Смерти');
}
if ((championed.meleeAttackBonusUntilActivation ?? 0) !== 1) {
  throw new Error('Чемпион Терновника не дал +1 Кубик Атаки');
}
if (!championed.meleeLifeDrainUntilActivation) {
  throw new Error('Чемпион Терновника не дал Вытягивание Жизни');
}
store.getState().finishActivation();
state = store.getState();
const afterChampion = state.units.find(unit => unit.id === ally.id)!;
if (
  (afterChampion.deathConduitBonus ?? 0) !== 0 ||
  (afterChampion.meleeAttackBonusUntilActivation ?? 0) !== 0 ||
  afterChampion.meleeLifeDrainUntilActivation
) {
  throw new Error('Временные бонусы Чемпиона Терновника не сняты');
}
console.log('OK blackthorn cards');
