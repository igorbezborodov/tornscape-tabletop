import {
  etherealTable,
  makeEtherealDraw,
  orderEtherealDraws,
  type EtherealAllegiance,
  type EtherealInteraction,
} from '../src/lib/etherealPhenomena';

// Смешанная пачка, где отрицательные карты вытянуты раньше положительных.
const draws = [
  makeEtherealDraw('wandering_fire', 'negative'),
  makeEtherealDraw('air_circulation', 'positive'),
  makeEtherealDraw('destructive_fog', 'negative'),
  makeEtherealDraw('brazier', 'positive'),
];
const ordered = orderEtherealDraws(draws);

const sides = ordered.map(draw => draw.side).join(',');
if (sides !== 'positive,positive,negative,negative') {
  throw new Error(`Неверный порядок эффектов: ${sides}`);
}

// Внутри каждой группы сохраняется исходный порядок взятия карт.
const cards = ordered.map(draw => draw.card).join('/');
const expected = 'air_circulation/brazier/wandering_fire/destructive_fog';
if (cards !== expected) {
  throw new Error(`Нарушен порядок карт внутри группы: ${cards}`);
}

// Таблица не должна возвращать смешанную пачку с отрицательной картой первой.
const allegiances: EtherealAllegiance[] = ['allied', 'neutral', 'hostile'];
const interactions: EtherealInteraction[] = [
  'researchSuccess',
  'researchFailure',
  'vortexHit',
];
for (const allegiance of allegiances) {
  for (const interaction of interactions) {
    const tableSides = etherealTable(allegiance, interaction);
    const firstNegative = tableSides.indexOf('negative');
    const lastPositive = tableSides.lastIndexOf('positive');
    if (firstNegative !== -1 && lastPositive > firstNegative) {
      throw new Error(
        `Таблица ${allegiance}/${interaction} ставит отрицательный эффект перед положительным`,
      );
    }
  }
}

console.log('OK: Карты Эфирных Явлений — сначала положительные, затем отрицательные');
