import { createEmptySelection, expandUnitsForBattle, cardActionToTile, specialAttackTilesFor } from '../src/lib/rosterRules';
import { useGameStore } from '../src/store/gameStore';
import {
  avangardLevel,
  beastTongueRerollFor,
  inspiringBalladBonus,
  partnerRerollFor,
  whirlwindResistanceLevel,
} from '../src/lib/abilities';
import { checkActionLegality } from '../src/lib/actions';
import type { Unit } from '../src/types/game';

const build = (tag: string) => {
  const s = createEmptySelection(300);
  for (let i = 0; i < 3; i += 1) {
    s.units.push({
      unitId: `${tag}-${i}`,
      slug: `${tag}-${i}`,
      name: `${tag}-${i}`,
      points: 50,
      limit: 1,
      weight: i,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      optionId: `option-${tag}-${i}`,
    });
  }
  s.heroName = `Лидер ${tag}`;
  return s;
};

const store = useGameStore;
store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement' },
);
const base = store.getState();
const [a, b] = base.units.filter(unit => unit.player === 'player1');
if (!a || !b) throw new Error('Нет тестовых миниатюр');

const withAbilities = (unit: Unit, names: string[], keywords: string[] = []): Unit => ({
  ...unit,
  abilities: names.map(name => ({ name, text: '' })), deployed: true,
  keywords,
});

const bard = withAbilities(a, ['ВДОХНОВЛЯЮЩАЯ БАЛЛАДА']);
const listener = { ...b, position: bard.position };
if (inspiringBalladBonus(listener, [bard, listener], base.hexsonCenters) !== 1) {
  throw new Error('Вдохновляющая Баллада не дала +1');
}
const far = { ...b, position: base.grid[base.grid.length - 1] };
if (inspiringBalladBonus(far, [bard, far], base.hexsonCenters) !== 0) {
  throw new Error('Вдохновляющая Баллада сработала слишком далеко');
}

const partnerUser = withAbilities(a, ['НАПАРНИКИ: ГАТАРХИН']);
const partner = { ...b, name: 'Гатархин Тест', position: partnerUser.position, deployed: true };
if (partnerRerollFor(partnerUser, [partnerUser, partner], base.hexsonCenters) !== 1) {
  throw new Error('Напарники не нашли союзника');
}

const beastTarget = withAbilities(a, ['ЯЗЫК ЗВЕРЕЙ']);
const beastAttacker = { ...b, keywords: ['Зверь'] };
if (beastTongueRerollFor(beastTarget, beastAttacker) !== 1) {
  throw new Error('Язык Зверей не сработал');
}

const avangard = withAbilities(a, ['АВАНГАРД - УРОВЕНЬ 2']);
if (avangardLevel(avangard) !== 2) throw new Error('Авангард не разобрал уровень');
const resistance = withAbilities(a, ['СОПРОТИВЛЕНИЕ ВИХРЯМ - УРОВЕНЬ 1']);
if (whirlwindResistanceLevel(resistance) !== 1) throw new Error('Сопротивление Вихрям не разобрано');

const counterTiles = specialAttackTilesFor('taorgas_blades', ['КОНТРАТАКА'].map(name => ({ name })));
if (!counterTiles.some(tile => tile.id === 'ability:counterattack')) {
  throw new Error('Нет профиля Контратаки');
}
const fistsTiles = specialAttackTilesFor('siege_golem', ['КУЛАКИ МОЛНИЙ'].map(name => ({ name })));
if (!fistsTiles.some(tile => tile.id === 'ability:lightning_fists')) {
  throw new Error('Нет профиля Кулаков Молний');
}
const chargeTiles = specialAttackTilesFor('taorgas_hammer', ['НАТИСК ТАУРОСА'].map(name => ({ name })));
const charge = chargeTiles.find(tile => tile.id === 'ability:tireless_charge');
if (!charge) throw new Error('Нет профиля Натиска');
const blocked = checkActionLegality(a, charge, {
  actionIds: [],
  attackUsed: false,
  timeSpent: 0,
});
if (blocked.allowed) throw new Error('Натиск разрешён без Бега');
const allowed = checkActionLegality(a, charge, {
  actionIds: ['run'],
  attackUsed: false,
  timeSpent: 2,
});
if (!allowed.allowed) throw new Error(`Натиск не разрешён после Бега: ${allowed.reason}`);

const pullTile = cardActionToTile({
  id: 'pull-test',
  source: 'front',
  row: 1,
  sortOrder: 0,
  name: 'Гарпун',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 2,
  damageType: 'physical',
  pool: { attack: 1, mastery: 0, agility: 1 },
  properties: ['Притянуть'],
  text: null,
});
if (!pullTile.pull) throw new Error('Свойство Притянуть не разобрано');
const controlTile = cardActionToTile({
  id: 'control-test',
  source: 'front',
  row: 1,
  sortOrder: 0,
  name: 'Контроль',
  kind: 'rangedAttack',
  timeCost: 1,
  range: 2,
  damage: 1,
  damageType: 'physical',
  pool: { attack: 1, mastery: 0, agility: 0 },
  properties: ['Контроль'],
  text: null,
});
if (!controlTile.control) throw new Error('Свойство Контроль не разобрано');

console.log('OK: ауры, Авангард, Сопротивление, профили Натиска/Контратаки/Кулаков');

// Пассивные боевые правила.
import { defensiveLinkBonus, attackingLinkBonus, hasToughStance, hasDustShield, hasHeadhunter, hasLightStep, hasUnwieldy, hasFavoredByOraaks, hasHadirLabas, hasSmallTargetDefense } from '../src/lib/abilities';
const linkAlly = { ...b, deployed: true, position: a.position, abilities: [{ name: 'АТАКУЮЩЕЕ ЗВЕНО', text: '' }] };
if (attackingLinkBonus(withAbilities(a, ['АТАКУЮЩЕЕ ЗВЕНО']), [linkAlly, withAbilities(a, ['АТАКУЮЩЕЕ ЗВЕНО'])], base.hexsonCenters) < 1) {
  throw new Error('Атакующее Звено не дает бонус');
}
const shieldAlly = { ...b, deployed: true, position: a.position, keywords: ['Гвардеец', 'Щит'] };
if (defensiveLinkBonus(a, [shieldAlly], base.hexsonCenters) < 1) throw new Error('Защитное Звено не дает бонус');
if (!hasToughStance(withAbilities(a, ['СЦЕПИТЬ ЩИТЫ']), [{ ...b, deployed: true, position: a.position, abilities: [{ name: 'СЦЕПИТЬ ЩИТЫ', text: '' }] }], base.hexsonCenters)) throw new Error('Сцепить Щиты не дает Твердую Стойку');
for (const [fn, name] of [[hasDustShield, 'ПЫЛЕВОЙ ЩИТ'], [hasHeadhunter, 'ОХОТНИК ЗА ГОЛОВАМИ'], [hasLightStep, 'ЛЁГКАЯ ПОСТУПЬ'], [hasUnwieldy, 'НЕПОВОРОТЛИВЫЙ'], [hasFavoredByOraaks, 'ЛЮБИМЕЦ ОТРААКСА'], [hasHadirLabas, 'ХАДИР-ЛАБАС'], [hasSmallTargetDefense, 'ЗАЩИТА ОТ МАЛЫХ']] as const) {
  if (!fn(withAbilities(a, [name]))) throw new Error(`Не распознано ${name}`);
}
console.log('OK: пассивные боевые правила');
