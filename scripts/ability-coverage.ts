/**
 * Отчёт о покрытии умений: какие карточные способности уже разобраны
 * свойствами или реестром, а какие требуют ручного обработчика.
 *
 * Запуск: npx tsx scripts/ability-coverage.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { compileAbilityEffects } from '../src/lib/abilities';
import { parseUnitProperties } from '../src/lib/effects';

const HANDLED = new Set([
  'ВЕТЕРАН',
  'ОСТОРОЖНЫЙ',
  'СТЕНА ЩИТОВ',
  'СТРАХ',
  'УЖАС',
  'СКРЫТНОСТЬ',
  'ПОКРОВ ТЕНЕЙ',
  'ЛЮТЫЙ ГОЛОД',
  'ТВЁРДАЯ СТОЙКА',
  'ФАНАТИК',
  'БЕССТРАШИЕ',
  'ПОЛЁТ - УРОВЕНЬ 1',
  'ПОЛЁТ - УРОВЕНЬ 2',
  'ПОЛЕТ УРОВЕНЬ 1',
  'ПОЛЕТ УРОВЕНЬ 2',
  'РЕГЕНЕРАЦИЯ - УРОВЕНЬ 1',
  'РЕГЕНЕРАЦИЯ - УРОВЕНЬ 2',
  'РЕГЕНЕРАЦИЯ УРОВЕНЬ 1',
  'РЕГЕНЕРАЦИЯ УРОВЕНЬ 2',
  'ЗНАМЕНОСЕЦ',
  'АУРА ХРАБРОСТИ',
  'ЗАЩИТНИК СЛАБЫХ',
  'АТАКА С ФЛАНГА',
  'ВЫСОКИЙ ПОЛЕТ',
  'ЖИВЫЕ «ВРАТА»',
  'ЗОМБИ',
  'СЫВОРОТКА НЕ-ЖИЗНИ',
  'КАПИТАН ГВАРДИИ',
  'СЕМЕНА СМЕРТИ',
  'СМЕРТЕЛЬНЫЙ ФИНАЛ',
  'СОВМЕСТНАЯ АКТИВАЦИЯ',
  'ОФИЦЕР',
  'ВДОХНОВЛЯЮЩАЯ БАЛЛАДА',
  'ЯЗЫК ЗВЕРЕЙ',
  'КОНТРАТАКА',
  'НАТИСК ТАУРОСА',
  'КУЛАКИ МОЛНИЙ',
  'ПРИТЯНУТЬ',
  'ВЫТАЛКИВАНИЕ',
  'СОПРОТИВЛЕНИЕ ВИХРЯМ - УРОВЕНЬ 1',
  'СОПРОТИВЛЕНИЕ ВИХРЯМ УРОВЕНЬ 1',
  'ВИДЕНИЯ ЭФИРА',
  'ВМЕСТИТЕЛЬНЫЙ',
  'ЛЕТОПИСЕЦ',
  'ЗАСАДА',
  'ЛЕСНАЯ ЗАСАДА',
  'ОХОТНИК ЗА ГОЛОВАМИ',
  'АТАКУЮЩЕЕ ЗВЕНО',
  'ЗАЩИТНОЕ ЗВЕНО',
  'РАЗМЫТЫЙ ОБЛИК',
  'НЕПОВОРОТЛИВЫЙ',
  'ЛЁГКАЯ ПОСТУПЬ',
  'СЦЕПИТЬ ЩИТЫ',
  'ЛЮБИМЕЦ ОТРААКСА',
  'ХАДИР-ЛАБАС',
  'СМЕРТЕЛЬНАЯ ИНЪЕКЦИЯ',
  'ЗАЩИТА ОТ МАЛЫХ',
  'ТЕХНИКА',
  'ПОХОДНОЕ СНАРЯЖЕНИЕ',
  'УДАР МОЛНИИ',
  'ЗАРЯЖЕННОЕ ОРУЖИЕ',
  'ГЕНЕРАТОР МОЛНИЙ',
  'РАЗДАВИТЬ',
]);

const HANDLED_PREFIXES = [
  'СВЯЗАННЫЙ:',
  'НАПАРНИКИ:',
  'АВАНГАРД',
];

const normalize = (value: string): string =>
  value
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/[—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const readCards = (file: string) => {
  const raw = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'data', file), 'utf8'),
  );
  return raw.units as Array<{
    name: string;
    abilities?: Array<{ name: string; text?: string }>;
  }>;
};

const cards = [...readCards('unit-cards.json'), ...readCards('hero-cards.json')];
const seen = new Map<string, boolean>();
const examples: string[] = [];

for (const card of cards) {
  for (const ability of card.abilities ?? []) {
    const key = normalize(ability.name);
    if (seen.has(key)) continue;
    const properties = parseUnitProperties([ability.name]);
    const compiled = compileAbilityEffects([
      { name: ability.name, text: ability.text ?? '' },
    ]);
    const recognized =
      HANDLED.has(key) ||
      HANDLED_PREFIXES.some(prefix => key.startsWith(prefix)) ||
      compiled.length > 0 ||
      properties.defenses.length > 0 ||
      properties.vulnerabilities.length > 0 ||
      properties.immunities.length > 0 ||
      Boolean(
        properties.regenerationLevel ||
          properties.deathConduitLevel ||
          properties.lifeConduitLevel ||
          properties.flightLevel ||
          properties.godCardTargetImmune ||
          properties.chainImmuneElectric,
      );
    seen.set(key, recognized);
    if (!recognized) examples.push(`${ability.name} :: ${ability.text ?? ''}`);
  }
}

const total = seen.size;
const covered = [...seen.values()].filter(Boolean).length;
const missing = total - covered;
console.log(`Уникальных умений: ${total}`);
console.log(`Покрыто обработчиками: ${covered} (${Math.round((covered / total) * 100)}%)`);
console.log(`Требуют ручного обработчика: ${missing}`);
for (const example of process.argv.includes('--all') ? examples : examples.slice(0, 20)) {
  console.log(`  - ${example}`);
}
