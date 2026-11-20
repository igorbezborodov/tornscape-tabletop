import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const save=readFileSync('tests/fixtures/deployment-ui.json','utf8');
const browser=await chromium.launch({headless:true,channel:'chrome'});
const context=await browser.newContext({viewport:{width:1280,height:900}});
const page=await context.newPage();
await page.addInitScript(v=>localStorage.setItem('tornscape:save',v),save);
await page.goto('http://127.0.0.1:3417');
await page.getByRole('button',{name:'Продолжить'}).waitFor();
await page.getByRole('button',{name:'Продолжить'}).click();
await page.getByRole('button',{name:/Игрок 1 · 50 очк/}).first().click();
for (const key of ['15,-12','16,-10','17,-8','14,-13','15,-11']) {
  const el=page.locator(`[data-hex="${key}"]`);
  if (!(await el.count())) { console.log('no hex',key); continue; }
  await el.first().dispatchEvent('click');
  await page.waitForTimeout(250);
  const body=await page.locator('body').innerText();
  if (body.includes('Гекс выбран')) { console.log('selected',key); break; }
  console.log('not selected',key);
}
const confirm=page.getByRole('button',{name:'Подтвердить'});
console.log('confirm',await confirm.count());
if(await confirm.count()){await confirm.first().click(); await page.waitForTimeout(400);}
const body=await page.locator('body').innerText();
console.log('placed', body.match(/Выставлено Миниатюр: \d+/)?.[0]);
console.log('body',body.slice(0,350));
await browser.close();
