import { generateHexsonGrid } from '../src/lib/hex';
import { prepareScenarioField } from '../src/lib/setup';
import { SCENARIOS, emptyStats } from '../src/lib/scenarios';

// «В Объятия Смерти»: пока Эфирная Нежить жива, оба игрока не получают
// очки за её «уничтожение» — 0 убийств не равно ничьей по урону.
const own = emptyStats();
const opp = emptyStats();
const alive = SCENARIOS.embraceOfDeath.vp(own, opp);
if (alive !== 0) {
  throw new Error(
    `Сценарий 11 начислил ${alive} ПО за живую Эфирную Нежить`,
  );
}

const killer = emptyStats();
killer.etherUndeadKills = 1;
const killed = SCENARIOS.embraceOfDeath.vp(killer, opp);
if (killed !== 2) {
  throw new Error(`Сценарий 11: ожидалось 2 ПО за убийство, получено ${killed}`);
}

const tied = emptyStats();
tied.etherUndeadKills = 1;
const tieScore = SCENARIOS.embraceOfDeath.vp(tied, tied);
if (tieScore !== 1) {
  throw new Error(`Сценарий 11: при равном уроне ожидалось 1 ПО, получено ${tieScore}`);
}

// Сценарий 10: при равном числе снятых Вихрей +1 получают оба, даже если
// ни один Вихрь ещё не снят.
const tieWhirlwinds = SCENARIOS.godsHearUs.vp(emptyStats(), emptyStats());
if (tieWhirlwinds !== 1) {
  throw new Error(
    `Сценарий 10: при равенстве Вихрей ожидалось 1 ПО, получено ${tieWhirlwinds}`,
  );
}

// Сценарий 10: на официальной схеме семь Вихрей с запасом
// 3/2/6/2/6/2/3 и три элемента Объёмного Ландшафта.
const grid = generateHexsonGrid(7);
const centers = [...grid.hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});
const field = prepareScenarioField('godsHearUs', grid.hexes, centers);
if (field.whirlwinds.length !== 7) {
  throw new Error(
    `Сценарий 10: ожидалось 7 Вихрей, расставлено ${field.whirlwinds.length}`,
  );
}
const ethers = field.whirlwinds.map(whirlwind => whirlwind.etherCrystals);
if (ethers.join('/') !== '3/2/6/2/6/2/3') {
  throw new Error(`Сценарий 10: неверный запас Эфира ${ethers.join('/')}`);
}

console.log(
  'OK: сценарии 10 и 11 — Вихри, Эфирная Нежить и схема расстановки',
);
