import { generateHexsonGrid, hexesOfHexson, hexKey } from '../src/lib/hex';
import { prepareScenarioField } from '../src/lib/setup';
import { SCENARIOS, emptyStats } from '../src/lib/scenarios';
import { SCENARIO_LAYOUTS, SCENARIO_MARKERS } from '../src/lib/scenarioLayouts';
import { allegianceFor } from '../src/lib/whirlwinds';
import type { ScenarioId } from '../src/lib/scenarios';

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

// Сценарий 16: +3 даёт только снятый Эфирный Смерч, а не любой Вихрь.
const ordinaryWhirlwind = emptyStats();
ordinaryWhirlwind.whirlwindsRemoved = 2;
if (SCENARIOS.etherealMaelstrom.vp(ordinaryWhirlwind, emptyStats()) !== 0) {
  throw new Error('Сценарий 16 начислил ПО за обычные снятые Вихри');
}
const maelstrom = emptyStats();
maelstrom.maelstromsRemoved = 1;
if (SCENARIOS.etherealMaelstrom.vp(maelstrom, emptyStats()) !== 3) {
  throw new Error('Сценарий 16 не начислил 3 ПО за снятый Эфирный Смерч');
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
const expectedGodsWhirlwinds =
  '11,-6:3/7,-7:2/8,-5:6/10,-1:2/11,1:6/13,5:2/9,4:3';
const godsWhirlwinds = field.whirlwinds.map(
  whirlwind =>
    `${whirlwind.position.q},${whirlwind.position.r}:${whirlwind.etherCrystals}`,
);
if (godsWhirlwinds.join('/') !== expectedGodsWhirlwinds) {
  throw new Error(
    `Сценарий 10: неверная расстановка Вихрей ${godsWhirlwinds.join('/')}`,
  );
}
const godsCoverCenters = new Set(
  [...field.terrain.entries()]
    .filter(([, terrain]) => terrain.type === 'ruins')
    .map(([key]) => {
      const [q, r] = key.split(',').map(Number);
      const center = centers.find(candidate =>
        hexesOfHexson(candidate).some(
          hex => hex.q === q && hex.r === r,
        ),
      );
      return center ? `${center.q},${center.r}` : '';
    }),
);
if (
  !godsCoverCenters.has('12,-11') ||
  !godsCoverCenters.has('15,2') ||
  !godsCoverCenters.has('3,-1')
) {
  throw new Error(
    `Сценарий 10: неверные Укрытия ${[...godsCoverCenters].join('/')}`,
  );
}

// Сценарий 2: шесть Вихрей стоят в среднем ряду по схеме
// 3/3/6 · Укрытие · 6/3/3, без смещения на соседний ряд.
const relicField = prepareScenarioField('lostRelic', grid.hexes, centers);
const relicWhirlwinds = relicField.whirlwinds.map(
  whirlwind =>
    `${whirlwind.position.q},${whirlwind.position.r}:${whirlwind.etherCrystals}`,
);
const expectedRelic = '7,-7:3/8,-5:3/9,-3:6/11,1:6/12,3:3/13,5:3';
if (relicWhirlwinds.join('/') !== expectedRelic) {
  throw new Error(
    `Сценарий 2: неверная расстановка Вихрей ${relicWhirlwinds.join('/')}`,
  );
}
const relicRows = new Set(
  relicField.whirlwinds.map(whirlwind => 2 * whirlwind.position.q - whirlwind.position.r),
);
if (relicRows.size !== 1) {
  throw new Error('Сценарий 2: Вихри расставлены не в один ряд');
}
if (!relicField.terrain.has('10,-1')) {
  throw new Error('Сценарий 2: центральное Укрытие не на месте');
}

// Сценарий 4: верхняя пара Вихрей стоит в одном ряду, верхнее Укрытие —
// на ряд выше неё, а не на месте первого Вихря.
const flameField = prepareScenarioField('bloodAndFlame', grid.hexes, centers);
const flameWhirlwinds = flameField.whirlwinds.map(
  whirlwind => `${whirlwind.position.q},${whirlwind.position.r}:${whirlwind.etherCrystals}`,
);
if (flameWhirlwinds.join('/') !== '11,-6:3/14,0:3/10,-1:3/9,4:3') {
  throw new Error(
    `Сценарий 4: неверная расстановка Вихрей ${flameWhirlwinds.join('/')}`,
  );
}
const flameTopRows = new Set(
  flameField.whirlwinds
    .slice(0, 2)
    .map(whirlwind => 2 * whirlwind.position.q - whirlwind.position.r),
);
if (flameTopRows.size !== 1) {
  throw new Error('Сценарий 4: верхняя пара Вихрей расставлена не в один ряд');
}
for (const coverCenter of ['13,-9', '3,-1', '10,6']) {
  if (!flameField.terrain.has(coverCenter)) {
    throw new Error(`Сценарий 4: Укрытие ${coverCenter} не на месте`);
  }
}

// Сценарий 11: по официальной схеме два Вихря с запасом 4 —
// справа сверху и в центре снизу; три Укрытия: слева сверху,
// слева снизу и справа снизу.
const deathField = prepareScenarioField('embraceOfDeath', grid.hexes, centers);
const deathWhirlwinds = deathField.whirlwinds.map(
  whirlwind => `${whirlwind.position.q},${whirlwind.position.r}:${whirlwind.etherCrystals}`,
);
if (deathWhirlwinds.join('/') !== '15,2:4/8,2:4') {
  throw new Error(
    `Сценарий 11: неверная расстановка Вихрей ${deathWhirlwinds.join('/')}`,
  );
}
for (const coverCenter of ['11,-6', '7,-7', '10,6']) {
  if (!deathField.terrain.has(coverCenter)) {
    throw new Error(`Сценарий 11: Укрытие ${coverCenter} не на месте`);
  }
}

// Сценарий 15: крайние Вихри стоят на боковых Гексонах, центральный — в центре.
const hunterField = prepareScenarioField(
  'whirlwindHunter',
  grid.hexes,
  centers,
);
const hunterWhirlwinds = hunterField.whirlwinds.map(
  whirlwind =>
    `${whirlwind.position.q},${whirlwind.position.r}:${whirlwind.etherCrystals}`,
);
if (hunterWhirlwinds.join('/') !== '7,-7:3/10,-1:6/13,5:3') {
  throw new Error(
    `Сценарий 15: неверная расстановка Вихрей ${hunterWhirlwinds.join('/')}`,
  );
}
for (const whirlwind of hunterField.whirlwinds) {
  if (!whirlwind.special || whirlwind.domain !== null) {
    throw new Error('Сценарий 15: Вихрь должен быть особым и без приверженности');
  }
  const forcedDomain = { ...whirlwind, domain: 'rouna' as const };
  if (allegianceFor(forcedDomain, 'rouna') !== 'neutral') {
    throw new Error('Сценарий 15: Вихрь получил приверженность');
  }
}

// Сценарий 12: верхняя пара Вихрей — 17,-8 и 18,-6; верхние маркеры —
// 14,-7 и 16,-3; Укрытия — 14,-9 и 7,7. Вихри не стоят на Узлах.
const sourceField = prepareScenarioField('source', grid.hexes, centers);
const sourceWhirlwinds = sourceField.whirlwinds.map(
  whirlwind => `${whirlwind.position.q},${whirlwind.position.r}:${whirlwind.etherCrystals}`,
);
if (sourceWhirlwinds.join('/') !== '17,-8:2/18,-6:3/9,-3:3/10,-1:2/5,3:3/3,6:2') {
  throw new Error(
    `Сценарий 12: неверная расстановка Вихрей ${sourceWhirlwinds.join('/')}`,
  );
}
for (const coverCenter of ['14,-9', '7,7']) {
  if (!sourceField.terrain.has(coverCenter)) {
    throw new Error(`Сценарий 12: Укрытие ${coverCenter} не на месте`);
  }
}
const sourceMarkers = sourceField.markers.map(marker => hexKey(marker.position));
if (sourceMarkers.join('/') !== '14,-7/16,-3/4,1/6,5') {
  throw new Error(
    `Сценарий 12: неверная расстановка Узлов ${sourceMarkers.join('/')}`,
  );
}
if (
  sourceField.whirlwinds.some(whirlwind =>
    sourceField.markers.some(
      marker => hexKey(marker.position) === hexKey(whirlwind.position),
    ),
  )
) {
  throw new Error('Сценарий 12: Вихрь стоит на Эфирном Узле');
}
const sourceNodeScore = emptyStats();
sourceNodeScore.etherNodesCaptured = 2;
sourceNodeScore.lossesPoints = 40;
sourceNodeScore.crystals = 4;
const sourceOppScore = emptyStats();
sourceOppScore.etherNodesCaptured = 1;
sourceOppScore.lossesPoints = 20;
if (SCENARIOS.source.vp(sourceNodeScore, sourceOppScore) !== 9) {
  throw new Error(
    `Сценарий 12: ожидалось 9 ПО, получено ${SCENARIOS.source.vp(sourceNodeScore, sourceOppScore)}`,
  );
}

// Сценарий 8: верхнее правое Укрытие по схеме стоит на Гексоне 17,-1
// (прежняя точка 0.77/0.25 привязывалась к 14,0), а четвёртый маркер —
// в правом краю среднего ряда (13,5), а не в 12,3.
const stonesField = prepareScenarioField('ancientStones', grid.hexes, centers);
const stoneCoverCells = [
  '17,-1',
  '18,-1',
  '18,-2',
  '17,-2',
  '16,-1',
  '16,0',
  '17,0',
];
if (!stoneCoverCells.every(key => stonesField.terrain.has(key))) {
  throw new Error('Сценарий 8: верхнее правое Укрытие не на 17,-1');
}
if (stonesField.terrain.has('14,0')) {
  throw new Error('Сценарий 8: Укрытие осталось на старой точке 14,0');
}
const stoneMarkers = stonesField.markers.map(marker => hexKey(marker.position));
if (stoneMarkers.join('/') !== '7,-7/9,-3/11,1/13,5') {
  throw new Error(
    `Сценарий 8: неверная расстановка маркеров ${stoneMarkers.join('/')}`,
  );
}
const stoneArtifacts = stonesField.markers.map(marker => marker.artifactId);
if (
  stoneArtifacts.join('/') !==
  'stoneTorgvar/stoneOtraaks/stoneRouna/stoneNoktiis'
) {
  throw new Error(
    `Сценарий 8: неверные артефакты ${stoneArtifacts.join('/')}`,
  );
}

// Все сценарии: Вихри, Укрытия и Маркеры должны расставляться без потерь,
// дублей и наложений на Укрывающий Ландшафт.
for (const [scenarioId, layout] of Object.entries(SCENARIO_LAYOUTS) as [
  ScenarioId,
  (typeof SCENARIO_LAYOUTS)[ScenarioId],
][]) {
  const scenarioField = prepareScenarioField(scenarioId, grid.hexes, centers);
  if (scenarioField.whirlwinds.length !== layout.whirlwinds.length) {
    throw new Error(
      `${scenarioId}: ожидалось ${layout.whirlwinds.length} Вихрей, расставлено ${scenarioField.whirlwinds.length}`,
    );
  }
  const placedEthers = scenarioField.whirlwinds.map(
    whirlwind => whirlwind.etherCrystals,
  );
  const layoutEthers = layout.whirlwinds.map(point => point.ether);
  if (placedEthers.join('/') !== layoutEthers.join('/')) {
    throw new Error(
      `${scenarioId}: запас Эфира ${placedEthers.join('/')} не совпадает со схемой ${layoutEthers.join('/')}`,
    );
  }
  if (scenarioField.terrain.size !== layout.covers.length * 7) {
    throw new Error(`${scenarioId}: не все Укрытия расставлены`);
  }
  const expectedMarkers = SCENARIO_MARKERS[scenarioId]?.length ?? 0;
  if (scenarioField.markers.length !== expectedMarkers) {
    throw new Error(
      `${scenarioId}: ожидалось ${expectedMarkers} Маркеров, расставлено ${scenarioField.markers.length}`,
    );
  }
  const whirlwindKeys = scenarioField.whirlwinds.map(whirlwind =>
    hexKey(whirlwind.position),
  );
  if (new Set(whirlwindKeys).size !== whirlwindKeys.length) {
    throw new Error(`${scenarioId}: два Вихря стоят на одном Гексоне`);
  }
  if (
    scenarioField.whirlwinds.some(whirlwind =>
      scenarioField.terrain.has(hexKey(whirlwind.position)),
    )
  ) {
    throw new Error(`${scenarioId}: Вихрь стоит на Укрывающем Ландшафте`);
  }
}

// Новые сценарии 17–20: проверяем базовые формулы ПО.
const possession = emptyStats();
possession.firstTargetKills = 1;
possession.secondTargetKills = 1;
possession.possessionUndeadKills = 1;
if (SCENARIOS.etherPossession.vp(possession, emptyStats()) < 5) {
  throw new Error('Сценарий 17: не начислены ПО за Первую/Вторую Цель и Нежить');
}
const breakthrough = emptyStats();
breakthrough.breakthroughLevel = 3;
if (SCENARIOS.breakthrough.vp(breakthrough, emptyStats()) < 3) {
  throw new Error('Сценарий 18: не начислены ПО за прорыв');
}
const wells = emptyStats();
wells.wellCrystalsDeposited = 1;
wells.leaderAlive = true;
wells.faithMarkers = 1;
if (SCENARIOS.etherWells.vp(wells, emptyStats()) < 4) {
  throw new Error('Сценарий 19: не начислены ПО за Колодцы');
}
const portalScore = emptyStats();
portalScore.portalMarkersLost = 1;
portalScore.portalOccupants = 1;
if (SCENARIOS.portals.vp(portalScore, emptyStats()) < 4) {
  throw new Error('Сценарий 20: не начислены ПО за Порталы');
}
if (Object.keys(SCENARIOS).length !== 20) {
  throw new Error(`Ожидалось 20 сценариев, найдено ${Object.keys(SCENARIOS).length}`);
}

console.log(
  'OK: все 20 сценариев — Вихри, Укрытия и Маркеры; сценарии 2, 10, 11 и 17–20 — схема и ПО',
);
