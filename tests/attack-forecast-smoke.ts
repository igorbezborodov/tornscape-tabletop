import { createEmptySelection, expandUnitsForBattle, type RosterSelection } from '../src/lib/rosterRules';
import { attackForecastFor, useGameStore } from '../src/store/gameStore';
import { hexNeighbors } from '../src/lib/hex';
import type { ActionTile } from '../src/types/game';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  ['Лидер', 'Воин', 'Стрелок'].forEach((name, index) => {
    selection.units.push({
      unitId: `${tag}-${index}`,
      slug: `${tag}-${index}`,
      name: `${name} ${tag}`,
      points: 60,
      limit: 1,
      weight: index,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `o-${tag}-${index}`,
    });
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);

const base = store.getState();
const attackerBase = base.units.find(unit => unit.player === 'player1')!;
const targetBase = base.units.find(unit => unit.player === 'player2')!;
const center = base.grid.find(hex => !base.terrain.get(`${hex.q},${hex.r}`))!;
const targetHex = hexNeighbors(center).find(hex =>
  base.grid.some(cell => cell.q === hex.q && cell.r === hex.r),
)!;

const attackTile: ActionTile = {
  id: 'forecast-strike',
  name: 'Тестовый удар',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 3,
  pool: { attack: 3, agility: 1, mastery: 0 },
};

const prepare = (patch: {
  tile?: Partial<ActionTile>;
  targetMaxHp?: number;
  targetIgnoreArmorRules?: boolean;
  targetIgnoreArmorPiercing?: boolean;
  targetDefense?: number;
  targetAbilities?: { name: string; text: string }[];
  targetArtifact?: 'stoneTorgvar';
  concentration?: number;
} = {}): void => {
  const tile = { ...attackTile, ...patch.tile };
  const attacker = {
    ...attackerBase,
    position: center,
    size: 'infantry' as const,
    deployed: true,
    reserve: false,
    hp: 10,
    maxHp: 10,
    stateMarkers: [],
    statuses: [],
    equipment: [],
    equipmentBonuses: undefined,
    keywords: [],
    abilities: [],
    effects: [],
    properties: undefined,
    defenseArcs: undefined,
    technique: undefined,
    attackTiles: [tile],
    concentration: patch.concentration ?? 0,
    meleeAttackBonus: 0,
    rangedAttackBonus: 0,
    timeMarkers: 2,
    activated: false,
  };
  const target = {
    ...targetBase,
    position: targetHex,
    size: 'infantry' as const,
    deployed: true,
    reserve: false,
    hp: patch.targetMaxHp ?? 10,
    maxHp: patch.targetMaxHp ?? 10,
    stateMarkers: [],
    statuses: [],
    equipment: [],
    equipmentBonuses: undefined,
    keywords: [],
    abilities: patch.targetAbilities ?? [],
    effects: [],
    properties: undefined,
    defenseArcs: undefined,
    technique: undefined,
    ignoreArmorRules: patch.targetIgnoreArmorRules ?? false,
    ignoreArmorPiercing: patch.targetIgnoreArmorPiercing ?? false,
    defensePool: { defense: patch.targetDefense ?? 2, agility: 1 },
    defenseBonus: 0,
    scenarioArtifact: patch.targetArtifact,
    attackTiles: [],
  };
  store.setState({
    units: base.units.map(unit =>
      unit.id === attacker.id
        ? attacker
        : unit.id === target.id
          ? target
          : { ...unit, deployed: false, reserve: false, hp: 1 },
    ),
    whirlwinds: [],
    setupStage: 'complete',
    phase: 'activation',
    currentPlayer: 'player1',
    activeUnitId: attacker.id,
    activation: {
      unitId: attacker.id,
      owner: 'player1',
      controller: 'player1',
      usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
      selectedActionId: tile.id,
      selectedTargetId: target.id,
      targetConfirmed: true,
      reachable: [],
      targetIds: [target.id],
      hazardsTriggered: [],
      counterOptions: [],
      pendingCounters: [],
    },
    pendingAttackStage: null,
    pendingStep11: null,
    defenseChoice: 'defend',
    matchFinished: false,
  });
};

prepare();
let forecast = attackForecastFor(store.getState());
console.log(
  'base',
  forecast?.attack,
  forecast?.defense,
  forecast?.agility,
  forecast?.evasionAgility,
);
if (!forecast) throw new Error('Прогноз атаки не построен');
if (forecast.attack.attack !== 3 || forecast.attack.agility !== 1) {
  throw new Error('Неверный пул атаки');
}
if (forecast.defense !== 2 || forecast.agility !== 1) {
  throw new Error('Неверный пул Защиты');
}
if (forecast.evasionAgility !== 1) throw new Error('Неверный пул Уклонения');

prepare({ concentration: 1 });
forecast = attackForecastFor(store.getState());
console.log('concentration', forecast?.attack.attack);
if (forecast?.attack.attack !== 4) {
  throw new Error('Концентрация не попала в прогноз');
}

prepare({ tile: { armorPiercing: 2 }, targetDefense: 3 });
forecast = attackForecastFor(store.getState());
console.log('armor piercing', forecast?.defense, forecast?.appliedPiercing);
if (forecast?.defense !== 1 || forecast.appliedPiercing !== 2) {
  throw new Error('Бронебойность не попала в прогноз');
}

prepare({ targetDefense: 3, targetIgnoreArmorPiercing: true, tile: { armorPiercing: 2 } });
forecast = attackForecastFor(store.getState());
console.log('plates', forecast?.defense);
if (forecast?.defense !== 3) {
  throw new Error('«Укреплённые Пластины» не отменили Бронебойность в прогнозе');
}

prepare();
store.setState({ defenseChoice: 'evasion' });
forecast = attackForecastFor(store.getState());
console.log('evasion choice', forecast?.evasion, forecast?.defense, forecast?.evasionAgility);
if (!forecast?.evasion || forecast.evasionAgility !== 1 || forecast.defense !== 2) {
  throw new Error('Выбор Уклонения не отразился в прогнозе');
}

prepare({ targetMaxHp: 3 });
forecast = attackForecastFor(store.getState());
console.log('crushing', forecast?.mustEvade, forecast?.evasion, forecast?.defense);
if (!forecast?.mustEvade || !forecast.evasion || forecast.defense !== 0) {
  throw new Error('Сокрушительный Урон не отразился в прогнозе');
}

prepare({ targetMaxHp: 3, targetIgnoreArmorRules: true });
forecast = attackForecastFor(store.getState());
console.log('thick skin', forecast?.mustEvade, forecast?.defense);
if (forecast?.mustEvade || forecast.defense !== 2) {
  throw new Error('«Толстая Шкура» не отменила Сокрушительный Урон в прогнозе');
}

prepare({
  tile: { damage: 5 },
  targetMaxHp: 5,
  targetAbilities: [{ name: 'ХОДЯЧАЯ БРОНЯ', text: '' }],
});
forecast = attackForecastFor(store.getState());
console.log('walking armor', forecast?.mustEvade, forecast?.defense);
if (forecast?.mustEvade || forecast.defense !== 2) {
  throw new Error('«Ходячая Броня» не отменила Сокрушительный Урон в прогнозе');
}

prepare({
  targetArtifact: 'stoneTorgvar',
  tile: { damageType: 'physical' },
});
forecast = attackForecastFor(store.getState());
console.log('stone Torgvar physical', forecast?.defense);
if (forecast?.defense !== 3) {
  throw new Error('Камень Торгвара не дал +1 Защиты от Физического Урона');
}

prepare({
  targetArtifact: 'stoneTorgvar',
  tile: { damageType: 'fire' },
});
forecast = attackForecastFor(store.getState());
console.log('stone Torgvar fire', forecast?.defense);
if (forecast?.defense !== 2) {
  throw new Error('Камень Торгвара дал Защиту от нефизического урона');
}

// Проверяем, что выбор защищающегося действительно доходит до контекста атаки.
prepare();
forecast = attackForecastFor(store.getState());
const target = store.getState().units.find(unit => unit.player === 'player2')!;
store.getState().confirmAttack(target.id, {
  skipReactions: true,
  evasion: true,
});
let stage = store.getState().pendingAttackStage;
console.log('staged evasion choice', stage?.staged.ctx.evasion);
if (!stage?.staged.ctx.evasion) {
  throw new Error('Выбор Уклонения не дошёл до пошаговой атаки');
}
if (stage && forecast) {
  const actual = {
    attack: stage.staged.attackDice.filter(die => die.type === 'attack').length,
    agility: stage.staged.attackDice.filter(die => die.type === 'agility').length,
    mastery: stage.staged.attackDice.filter(die => die.type === 'mastery').length,
  };
  console.log('pool forecast/actual', forecast.attack, actual);
  if (
    actual.attack !== forecast.attack.attack ||
    actual.agility !== forecast.attack.agility ||
    actual.mastery !== forecast.attack.mastery
  ) {
    throw new Error('Пул в тултипе разошёлся с фактическим броском');
  }
}

prepare();
store.getState().confirmAttack(target.id, {
  skipReactions: true,
  evasion: false,
});
stage = store.getState().pendingAttackStage;
console.log('staged defense choice', stage?.staged.ctx.evasion);
if (stage?.staged.ctx.evasion) {
  throw new Error('Защита по умолчанию превратилась в Уклонение');
}

console.log('OK attack forecast');
