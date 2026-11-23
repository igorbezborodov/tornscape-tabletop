#!/usr/bin/env node
/**
 * Сетевой UI-smoke: два браузера создают/входят в комнату, каждый собирает
 * ростер автоподбором, оба нажимают «Готов», сервер начинает партию, и
 * активный игрок проводит бросок инициативы через обычный интерфейс.
 *
 * Требует запущенный сетевой сервер, например:
 *   release/Tornscape-Tabletop-Network/START.bat
 *   NETWORK_SERVER=http://127.0.0.1:3417 npm run network:ui:smoke
 */
import { chromium } from 'playwright';

const SERVER = process.env.NETWORK_SERVER ?? 'http://127.0.0.1:3417';
const PASSWORD = process.env.NETWORK_PASSWORD ?? '';
const errors = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
try {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      const response = await fetch(`${SERVER}/api/network/info`);
      if (response.ok) break;
    } catch {
      // Сервер ещё поднимается.
    }
    await wait(500);
  }

  const host = await (
    await browser.newContext({ viewport: { width: 1440, height: 900 } })
  ).newPage();
  host.on('pageerror', error => errors.push(`host: ${error.message}`));
  await host.goto(SERVER);
  await host.getByText('Сетевая игра', { exact: true }).waitFor({ timeout: 10000 });
  if (PASSWORD) {
    await host
      .getByPlaceholder('пароль сервера (если задан)')
      .first()
      .fill(PASSWORD);
  }
  await host.getByRole('button', { name: 'Создать комнату' }).click();
  try {
    await host.getByText('Сетевое лобби', { exact: false }).waitFor({ timeout: 15000 });
  } catch (error) {
    console.error('HOST ERRORS', errors);
    console.error('HOST BODY', (await host.locator('body').innerText()).slice(-2500));
    throw error;
  }
  const hostText = await host.locator('body').innerText();
  const roomCode = /Сетевое лобби · ([A-Z0-9]+)/.exec(hostText)?.[1];
  if (!roomCode) throw new Error('Хост не получил код комнаты');

  const guest = await (
    await browser.newContext({ viewport: { width: 1440, height: 900 } })
  ).newPage();
  guest.on('pageerror', error => errors.push(`guest: ${error.message}`));
  await guest.goto(SERVER);
  await guest.getByText('Сетевая игра', { exact: true }).waitFor({ timeout: 10000 });
  await guest.getByPlaceholder('код комнаты').fill(roomCode);
  if (PASSWORD) {
    await guest
      .getByPlaceholder('пароль сервера (если задан)')
      .last()
      .fill(PASSWORD);
  }
  await guest.getByRole('button', { name: 'Войти в комнату' }).click();
  await guest.getByText('Сетевое лобби', { exact: false }).waitFor({ timeout: 15000 });

  for (const [name, page] of [
    ['host', host],
    ['guest', guest],
  ]) {
    const auto = page.getByRole('button', { name: 'Заполнить до бюджета' });
    await auto.waitFor({ timeout: 15000 });
    await auto.click();
    const ready = page.getByRole('button', { name: 'Готов' });
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (await ready.isEnabled()) break;
      await wait(500);
    }
    if (!(await ready.isEnabled())) {
      throw new Error(`${name}: автоподбор не дал готовый ростер`);
    }
    await ready.click();
  }

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const text = `${await host.locator('body').innerText()}\n${await guest
      .locator('body')
      .innerText()}`;
    if (!text.includes('Сетевое лобби') && /Подготовка|Фаза/.test(text)) break;
    await wait(500);
  }
  const hostInGame = await host.locator('body').innerText();
  const guestInGame = await guest.locator('body').innerText();
  if (hostInGame.includes('Сетевое лобби') || guestInGame.includes('Сетевое лобби')) {
    throw new Error('Партия не началась после готовности обоих');
  }

  for (const page of [host, guest]) {
    const collapse = page.getByRole('button', { name: 'Свернуть' });
    if (await collapse.count()) await collapse.click().catch(() => {});
  }
  const hostBlocked = (await host.locator('body').innerText()).includes(
    'Ход соперника',
  );
  const active = hostBlocked ? guest : host;
  const roll = active.getByRole('button', { name: /Бросить инициативу/ });
  await roll.waitFor({ timeout: 10000 });
  await roll.click();
  await wait(1200);
  const after = await active.locator('body').innerText();
  if (!/Выбор Атакующего|Зона Расстановки/.test(after)) {
    throw new Error('Бросок инициативы не перевёл партию к следующему шагу');
  }
  if (errors.length > 0) {
    throw new Error(errors.join(' | '));
  }
  console.log(
    `OK: сетевое лобби ${roomCode}, оба ростера готовы, партия началась, инициатива брошена.`,
  );
} finally {
  await browser.close();
}
