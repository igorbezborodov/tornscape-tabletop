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
      const scenarioButton = page.getByRole('button', { name: /Сценарий 1:/ }).first();
      check(await scenarioButton.count() === 1, 'Нет кнопки сценария в шапке');
      await scenarioButton.click();
      await page.getByRole('dialog').waitFor({ timeout: 5000 });
      const scenarioText = await page.getByRole('dialog').innerText();
      check(scenarioText.includes('Условия победы'), 'В окне сценария нет условий победы');
      check(
        scenarioText.includes('Игрок 1:') && scenarioText.includes('Игрок 2:'),
        'В окне сценария нет текущего счёта',
      );
      await page.getByRole('button', { name: 'Закрыть информацию о сценарии' }).click();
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

  // Адаптивность: на 1024 px компактные панели не должны давать
  // горизонтальную прокрутку; на 1440 px панель Карт Богов видна целиком.
  const layoutSave = readFileSync('tests/fixtures/lightning-faith-1.json', 'utf8');
  for (const width of [1024, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    await page.addInitScript(value => {
      localStorage.setItem('tornscape:save', value);
    }, layoutSave);
    await page.goto(SERVER);
    await page.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await page.getByText('Карты Богов', { exact: true }).waitFor({ timeout: 10000 });
    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      cards: [...document.querySelectorAll('button')].filter(
        button => button.textContent?.trim() === 'Разыграть',
      ).length,
    }));
    check(
      layout.scrollWidth <= layout.innerWidth + 1,
      `${width}px: горизонтальная прокрутка ${layout.scrollWidth} > ${layout.innerWidth}`,
    );
    check(layout.cards === 3, `${width}px: найдено карт ${layout.cards}`);
    console.log(`PASS layout ${width}px`);
    await context.close();
  }

  // Подсказка броска для «Исследовать» и единицы дальности.
  const investigateSave = readFileSync('tests/fixtures/investigate-ui.json', 'utf8');
  const investigateContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const investigatePage = await investigateContext.newPage();
  await investigatePage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, investigateSave);
  await investigatePage.goto(SERVER);
  await investigatePage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await investigatePage.getByRole('button', { name: 'Продолжить' }).click();
  await investigatePage.getByText('ИССЛЕДОВАТЬ', { exact: true }).waitFor({ timeout: 10000 });
  const investigateText = await investigatePage.locator('body').innerText();
  check(
    investigateText.includes('Пул: 2 красных кубика Атаки'),
    'У «Исследовать» не показан цвет и количество кубиков',
  );
  check(
    investigateText.includes('Дист. 3 гекса'),
    'У «Исследовать» не указаны гексы в дальности',
  );
  console.log('PASS investigate dice/range');
  const journalButton = investigatePage.getByRole('button', { name: /Журнал партии/ }).first();
  if (await journalButton.count()) {
    await journalButton.click();
    await investigatePage.getByText('ПЕРВАЯ ЗАПИСЬ (старая)', { exact: true }).waitFor({ timeout: 5000 });
    const journalText = await investigatePage.locator('body').innerText();
    const first = journalText.indexOf('ПЕРВАЯ ЗАПИСЬ (старая)');
    const middle = journalText.indexOf('ВТОРАЯ ЗАПИСЬ');
    const newest = journalText.indexOf('ТРЕТЬЯ ЗАПИСЬ (новая)');
    check(first >= 0 && first < middle && middle < newest, 'Журнал не идёт от старых записей к новым');
    console.log('PASS journal chronological order');
  }
  await investigateContext.close();

  // «Губительный Туман»: подсвеченный Гекс должен обрабатываться как
  // активный выбор Эфирного Явления, даже если ниже в стеке остался
  // запрос прошлого действия (например, «Исследовать Вихрь»).
  const fogSave = readFileSync('tests/fixtures/fog-direction-ui.json', 'utf8');
  const fogContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const fogPage = await fogContext.newPage();
  await fogPage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, fogSave);
  await fogPage.goto(SERVER);
  await fogPage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await fogPage.getByRole('button', { name: 'Продолжить' }).click();
  await fogPage.getByText('Карты Эфирных Явлений').waitFor({ timeout: 10000 });
  await fogPage.getByText(/Кликните нужное место/).waitFor({ timeout: 5000 });
  check(
    (await fogPage.getByText('Исследовать: выберите Вихрь', { exact: true }).count()) === 0,
    '«Губительный Туман»: устаревшее окно Исследования висит поверх выбора Гекса',
  );
  const fogHexes = fogPage.locator('path[fill="#3f6a5a"]');
  check(await fogHexes.count() > 0, '«Губительный Туман»: нет подсвеченных Гексов');
  // Часть Гексов может быть за краем видимой области SVG; кликаем по
  // первому реально видимому (elementFromPoint возвращает сам path).
  const fogPoint = await fogPage.evaluate(() => {
    const nodes = [...document.querySelectorAll('path[fill="#3f6a5a"]')];
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      if (document.elementFromPoint(x, y) === node) return { x, y };
    }
    return null;
  });
  check(Boolean(fogPoint), '«Губительный Туман»: нет видимого подсвеченного Гекса');
  await fogPage.mouse.click(fogPoint.x, fogPoint.y);
  await fogPage.waitForTimeout(500);
  const fogText = await fogPage.locator('body').innerText();
  check(
    !fogText.includes('Кликните нужное место'),
    '«Губительный Туман»: клик по подсвеченному Гексу не обработан',
  );
  check(
    !fogText.includes('Карты Эфирных Явлений'),
    '«Губительный Туман»: окно выбора не закрылось после клика',
  );
  // После Тумана устаревшее окно Исследования снова становится верхним —
  // его нужно уметь закрыть, иначе игра снова блокируется.
  await fogPage
    .getByText('Исследовать: выберите Вихрь', { exact: true })
    .waitFor({ timeout: 5000 });
  await fogPage.getByRole('button', { name: 'Закрыть окно' }).click();
  await fogPage.waitForTimeout(300);
  check(
    (await fogPage.getByText('Исследовать: выберите Вихрь', { exact: true }).count()) === 0,
    '«Исследовать»: устаревшее окно не закрылось кнопкой',
  );
  console.log('PASS fog direction click');
  await fogContext.close();

  // Очередь «Ожидают срабатывания»: при наведении на карту показывается
  // подсказка с изображением карточки и её текстом.
  const queueSave = readFileSync('tests/fixtures/god-queue-tooltip.json', 'utf8');
  const queueContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const queuePage = await queueContext.newPage();
  await queuePage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, queueSave);
  await queuePage.goto(SERVER);
  await queuePage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await queuePage.getByRole('button', { name: 'Продолжить' }).click();
  const queueRow = queuePage.getByText('Воля Света · Игрок 1').first();
  await queueRow.waitFor({ timeout: 10000 });
  const queueRowBox = await queueRow.boundingBox();
  await queueRow.hover();
  const queueTooltip = queuePage.locator('[role="tooltip"]');
  await queueTooltip.waitFor({ timeout: 5000 });
  const queueTooltipText = await queueTooltip.innerText();
  check(queueTooltipText.includes('Воля Света'), 'Подсказка очереди: нет названия карты');
  check(
    queueTooltipText.includes('Перед совершением бросков кубиков Защиты'),
    'Подсказка очереди: нет условия карты',
  );
  const queueCardImage = queueTooltip.locator('img[alt="Карта: Воля Света"]');
  check(
    await queueCardImage.isVisible(),
    'Подсказка очереди: не показано изображение карточки',
  );
  const queueTooltipBox = await queueTooltip.boundingBox();
  check(
    Boolean(queueTooltipBox && queueRowBox),
    'Подсказка очереди: не удалось измерить положение',
  );
  check(
    queueTooltipBox.y >= 0 && queueTooltipBox.y + queueTooltipBox.height <= queueRowBox.y + 1,
    'Подсказка очереди: перекрывает строку или выходит за верх экрана',
  );
  await queuePage.mouse.move(5, 5);
  await queuePage.waitForTimeout(300);
  check(
    (await queueTooltip.count()) === 0,
    'Подсказка очереди: не скрывается после ухода курсора',
  );
  console.log('PASS god queue tooltip');
  await queueContext.close();

  // Окно начала Хода: второй игрок тоже может разыграть карту, и рука
  // в этот момент не заблокирована фразой «ход другого игрока».
  const turnSave = readFileSync('tests/fixtures/god-window-turn-start.json', 'utf8');
  const turnContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const turnPage = await turnContext.newPage();
  await turnPage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, turnSave);
  await turnPage.goto(SERVER);
  await turnPage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await turnPage.getByRole('button', { name: 'Продолжить' }).click();
  await turnPage.getByRole('button', { name: /Фаза I: начать ход/ }).click();
  const turnWindowTitle = turnPage.getByText(
    'Начало Хода: можно разыграть Карту Бога',
    { exact: true },
  );
  await turnWindowTitle.waitFor({ timeout: 5000 });
  check(
    (await turnPage.getByText('Провидение', { exact: true }).count()) > 0,
    'В окне начала Хода нет «Провидения» в руке',
  );
  const turnPlayButtons = turnPage.locator('button', { hasText: 'Разыграть' });
  const turnAnyEnabled = await turnPlayButtons.evaluateAll(buttons =>
    buttons.some(button => !button.disabled),
  );
  check(turnAnyEnabled, 'Окно начала Хода не разблокировало руку');
  await turnPage.getByRole('button', { name: 'Пропустить окно' }).click();
  await turnPage.waitForTimeout(300);
  check(
    (await turnWindowTitle.count()) === 0,
    'Окно начала Хода не закрылось после пропуска',
  );
  console.log('PASS turn start window');
  await turnContext.close();

  // Экран расстановки: панель, выбор миниатюры и Резерв доступны.
  const deploySave = readFileSync('tests/fixtures/deployment-ui.json', 'utf8');
  const deployContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const deployPage = await deployContext.newPage();
  await deployPage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, deploySave);
  await deployPage.goto(SERVER);
  await deployPage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await deployPage.getByRole('button', { name: 'Продолжить' }).click();
  await deployPage.getByText('Шаг 3: расстановка — Игрок 1', { exact: true }).waitFor({ timeout: 10000 });
  check(
    (await deployPage.getByRole('button', { name: /Игрок 1 · 50 очк/ }).count()) > 0,
    'На экране расстановки нет выбора миниатюры',
  );
  check(
    (await deployPage.getByRole('button', { name: /В Резерв/ }).count()) > 0,
    'На экране расстановки нет кнопки Резерва',
  );
  check(
    await deployPage
      .getByRole('button', { name: /Сначала выставьте все Миниатюры/ })
      .isDisabled(),
    'Кнопка завершения расстановки активна при невыставленных миниатюрах',
  );
  await deployPage.getByRole('button', { name: /Игрок 1 · 50 очк/ }).first().click();
  await deployPage.locator('[data-hex="15,-12"]').dispatchEvent('click');
  await deployPage.getByRole('button', { name: 'Подтвердить' }).click();
  await deployPage.getByText(/Выставлено Миниатюр: 1/).waitFor({ timeout: 5000 });
  check(
    (await deployPage.getByText('Шаг 3: расстановка — Игрок 2', { exact: true }).count()) > 0,
    'После выставления миниатюры ход не перешёл к Игроку 2',
  );
  console.log('PASS deployment place');
  console.log('PASS deployment screen');
  await deployContext.close();

  // Движение: выбор «Шага», Гекса и маршрута; сохранение выбора.
  const moveSave = readFileSync('tests/fixtures/movement-ui.json', 'utf8');
  const moveContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const movePage = await moveContext.newPage();
  await movePage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, moveSave);
  await movePage.goto(SERVER);
  await movePage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await movePage.getByRole('button', { name: 'Продолжить' }).click();
  await movePage.waitForTimeout(500);
  await movePage.locator('button').nth(2).click();
  await movePage.locator('[data-hex="11,-1"]').dispatchEvent('click');
  await movePage.getByRole('button', { name: 'Пройти по маршруту' }).waitFor({
    timeout: 5000,
  });
  await movePage.waitForTimeout(1200);
  const moveReload = await moveContext.newPage();
  await moveReload.goto(SERVER);
  await moveReload.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await moveReload.getByRole('button', { name: 'Продолжить' }).click();
  await moveReload.getByRole('button', { name: 'Пройти по маршруту' }).waitFor({
    timeout: 10000,
  });
  await moveReload.close();
  await movePage.getByRole('button', { name: 'Пройти по маршруту' }).click();
  await movePage.waitForTimeout(600);
  check(
    (await movePage.getByText('Маркеры Времени: ◆◆ (2/3)', { exact: false }).count()) > 0,
    'Перемещение не списало Маркер Времени',
  );
  console.log('PASS movement + autosave');
  await moveContext.close();

  // Атака по Площади: выбранный Гексон подсвечивается на поле.
  const areaSave = readFileSync('tests/fixtures/area-hexson-ui.json', 'utf8');
  const areaContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const areaPage = await areaContext.newPage();
  await areaPage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, areaSave);
  await areaPage.goto(SERVER);
  await areaPage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await areaPage.getByRole('button', { name: 'Продолжить' }).click();
  await areaPage.getByText('Атака по Площади.', { exact: false }).waitFor({ timeout: 10000 });
  const areaButtons = areaPage.locator('button').filter({ hasText: /Гексон \d/ });
  check(
    (await areaButtons.count()) >= 2,
    'В Атаке по Площади нет выбора Гексонов',
  );
  const selectedAreaKeys = () =>
    areaPage.evaluate(() =>
      [...document.querySelectorAll('[data-hex]')]
        .filter(el => getComputedStyle(el).fill === 'rgb(160, 106, 42)')
        .map(el => el.getAttribute('data-hex'))
        .sort(),
    );
  const areaBefore = await selectedAreaKeys();
  check(areaBefore.length > 0, 'Выбранный Гексон не подсвечен на поле');
  await areaButtons.nth(1).click();
  await areaPage.waitForTimeout(300);
  const areaAfter = await selectedAreaKeys();
  check(
    JSON.stringify(areaBefore) !== JSON.stringify(areaAfter),
    'Подсветка не изменилась после выбора другого Гексона',
  );
  check(
    (await areaButtons.nth(1).innerText()).includes('✓'),
    'В меню не отмечен выбранный Гексон',
  );
  console.log('PASS area hexson highlight');
  await areaContext.close();

  // Лечение: Критический Успех можно потратить на снятие Маркера.
  const healSave = readFileSync('tests/fixtures/heal-crit-ui.json', 'utf8');
  const healContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const healPage = await healContext.newPage();
  await healPage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, healSave);
  await healPage.goto(SERVER);
  await healPage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await healPage.getByRole('button', { name: 'Продолжить' }).click();
  await healPage.getByText('Бросок действия', { exact: true }).waitFor({ timeout: 10000 });
  const healMarkerButton = healPage.getByRole('button', { name: /Снять «Горение»/ });
  await healMarkerButton.waitFor({ timeout: 5000 });
  await healMarkerButton.click();
  await healPage.waitForTimeout(300);
  check(
    (await healMarkerButton.count()) === 0,
    'Маркер не снят Критическим Успехом Лечения',
  );
  await healPage.getByRole('button', { name: 'Продолжить действие' }).click();
  await healPage.waitForTimeout(300);
  check(
    (await healPage.getByText('Бросок действия', { exact: true }).count()) === 0,
    'Окно Лечения не закрылось после применения',
  );
  console.log('PASS healing critical marker');
  await healContext.close();

  // Двухфазное подтверждение атаки: первый клик запоминает цель,
  // второй запускает броски. Раньше окно между ними сбрасывало цель.
  const attackSave = readFileSync('tests/fixtures/attack-confirm-ui.json', 'utf8');
  const attackContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const attackPage = await attackContext.newPage();
  await attackPage.addInitScript(value => {
    localStorage.setItem('tornscape:save', value);
  }, attackSave);
  await attackPage.goto(SERVER);
  await attackPage.getByRole('button', { name: 'Продолжить' }).waitFor({ timeout: 10000 });
  await attackPage.getByRole('button', { name: 'Продолжить' }).click();
  const confirmTargetButton = attackPage.getByRole('button', {
    name: 'Подтвердить цель',
  });
  await confirmTargetButton.waitFor({ timeout: 10000 });
  check(
    (await attackPage.getByRole('button', { name: 'Завершить Ловкость' }).count()) === 0,
    'Атака началась до подтверждения цели',
  );
  await confirmTargetButton.click();
  const resolveAttackButton = attackPage.getByRole('button', {
    name: 'Разрешить атаку',
  });
  await resolveAttackButton.waitFor({ timeout: 5000 });
  check(
    (await confirmTargetButton.count()) === 0,
    'После подтверждения цели кнопка снова предлагает выбрать цель',
  );
  check(
    (await attackPage.getByRole('button', { name: 'Завершить Ловкость' }).count()) === 0,
    'Броски атаки начались до второго подтверждения',
  );
  await resolveAttackButton.click();
  await attackPage.getByRole('button', { name: 'Завершить Ловкость' }).waitFor({
    timeout: 5000,
  });
  check(
    (await resolveAttackButton.count()) === 0,
    'После запуска бросков осталась кнопка подтверждения атаки',
  );
  // Автосохранение и загрузка: этап боя должен пережить новую страницу.
  // addInitScript не должен перезаписать автосохранение исходной фикстурой.
  await attackPage.waitForTimeout(1200);
  const reloadedPage = await attackContext.newPage();
  await reloadedPage.goto(SERVER);
  await reloadedPage.getByRole('button', { name: 'Продолжить' }).waitFor({
    timeout: 10000,
  });
  await reloadedPage.getByRole('button', { name: 'Продолжить' }).click();
  await reloadedPage.getByRole('button', { name: 'Завершить Ловкость' }).waitFor({
    timeout: 10000,
  });
  check(
    (await reloadedPage.getByRole('button', { name: 'Разрешить атаку' }).count()) === 0,
    'После загрузки атака вернулась к подтверждению цели',
  );
  // Полный бой человека: Защита, сравнение, урон и окно Карт Богов.
  const advanceButtons = [
    reloadedPage.getByRole('button', { name: /^Пропустить окно$/ }),
    reloadedPage.getByRole('button', { name: /^Защита ·/ }),
    reloadedPage.getByRole('button', { name: /^Рассчитать урон$/ }),
    reloadedPage.getByRole('button', { name: /^Применить урон и завершить атаку$/ }),
    reloadedPage.getByRole('button', { name: /^Завершить Ловкость$/ }),
    reloadedPage.getByRole('button', { name: /^Бросить защиту$/ }),
    reloadedPage.getByRole('button', { name: /^Завершить перебросы/ }),
    reloadedPage.getByRole('button', { name: /^Завершить защиту$/ }),
    reloadedPage.getByRole('button', { name: /^Шаг 8: завершить Активацию$/ }),
  ];
  for (let step = 0; step < 30; step += 1) {
    await reloadedPage.waitForTimeout(200);
    let clicked = false;
    for (const button of advanceButtons) {
      if ((await button.count()) > 0) {
        await button.first().click();
        clicked = true;
        break;
      }
    }
    if (!clicked) break;
  }
  check(
    (await reloadedPage
      .getByRole('button', {
        name: /Применить урон|Бросить защиту|Завершить Ловкость/,
      })
      .count()) === 0,
    'Бой человека не завершился: остался этап атаки',
  );
  await reloadedPage.close();
  console.log('PASS attack confirm + autosave + defense');
  await attackContext.close();
} finally {
  await browser.close();
}
console.log('UI smoke: 15/15');
