#!/usr/bin/env node
/**
 * UI-smoke Карт Богов: проверяет, что «Молния» за 2 Веры недоступна при
 * 1 Вере и что при 2 Верах цель выбирает владелец карты, а не бот.
 *
 * Требует запущенный сервер интерфейса на 127.0.0.1:3417:
 *   npm run dev          # или release/Tornscape-Tabletop/START.bat
 *   npm run ui:smoke
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const SERVER = 'http://127.0.0.1:3417';
const fixtures = [
  { name: '1 Вера', path: 'tests/fixtures/lightning-faith-1.json' },
  { name: '2 Веры', path: 'tests/fixtures/lightning-faith-2.json' },
];

const fail = message => {
  throw new Error(message);
};
const check = (condition, message) => {
  if (!condition) fail(message);
};

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
try {
  for (const fixture of fixtures) {
    const save = readFileSync(fixture.path, 'utf8');
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.addInitScript(value => {
      localStorage.setItem('tornscape:save', value);
    }, save);
    await page.goto(SERVER);
    await page.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await page.getByText('Карты Богов', { exact: true }).waitFor({ timeout: 10000 });

    const cards = page.locator('button', { hasText: 'Разыграть' });
    const count = await cards.count();
    check(count === 3, `${fixture.name}: ожидалось 3 карты, найдено ${count}`);
    const disabled = await cards.evaluateAll(buttons =>
      buttons.map(button => button.disabled),
    );

    if (fixture.name === '1 Вера') {
      check(disabled.every(Boolean), 'При 1 Вере карты должны быть заблокированы');
      const reason = await page
        .getByText(/Не хватает цветных Маркеров Веры/)
        .first()
        .textContent();
      check(
        Boolean(reason?.includes('Торгвар — 2') && reason.includes('Торгвар 1')),
        `Нет точной причины блокировки: ${reason ?? '—'}`,
      );
    } else {
      check(
        disabled[0] === false && disabled[1] === false,
        'При 2 Верах обе «Молнии» должны быть доступны',
      );
      await cards.first().click();
      const selects = page.locator('select');
      const options = await selects.evaluateAll(elements => {
        const target = elements.find(select =>
          [...select.options].some(option =>
            option.textContent?.includes('выберите цель'),
          ),
        );
        return target
          ? [...target.options].map(option => option.textContent?.trim() ?? '')
          : [];
      });
      check(options.length > 1, 'После выбора карты нет списка целей');
      check(
        options.some(option => option.includes('Игрок 2')),
        `В целях нет миниатюры Игрока 2: ${options.join(' | ')}`,
      );
      check(
        !options.some(option => option.includes('Игрок 1')),
        `В целях оказалась миниатюра владельца карты: ${options.join(' | ')}`,
      );
    }
    console.log(`PASS UI ${fixture.name}`);
    await context.close();
  }
} finally {
  await browser.close();
}
console.log('UI smoke: Карты Богов — 2/2');
