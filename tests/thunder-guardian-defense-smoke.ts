/**
 * На карточке «Громового Защитника» нет зелёного Кубика Ловкости:
 * щит показывает только белые значения по аркам. Проверяем, что в бой
 * не попадает лишняя зелёная Защита, а арки совпадают с картой.
 */
import { readFileSync } from 'node:fs';
import {
  cardCombatStats,
  defenseArcsFor,
  deriveCombatStats,
} from '../src/lib/rosterRules';

const cards = JSON.parse(
  readFileSync('data/unit-cards.json', 'utf8'),
).units as Array<Record<string, unknown>>;

for (const slug of ['thunder_guardian_fist', 'thunder_guardian_sword']) {
  const card = cards.find(item => item.slug === slug)!;
  const stats = cardCombatStats(card as never, deriveCombatStats(50))!;
  if (stats.defensePool.defense !== 3 || stats.defensePool.agility !== 0) {
    throw new Error(
      `${slug}: ожидалось 3 белых и 0 зелёных, получено ${JSON.stringify(stats.defensePool)}`,
    );
  }
}

const fistArcs = defenseArcsFor('thunder_guardian_fist');
if (
  !fistArcs ||
  fistArcs.front !== 3 ||
  fistArcs.left !== 2 ||
  fistArcs.right !== 2 ||
  fistArcs.rear !== 2
) {
  throw new Error(`Громовой Защитник: неверные арки ${JSON.stringify(fistArcs)}`);
}
const swordArcs = defenseArcsFor('thunder_guardian_sword');
if (
  !swordArcs ||
  swordArcs.front !== 3 ||
  swordArcs.left !== 3 ||
  swordArcs.right !== 2 ||
  swordArcs.rear !== 2
) {
  throw new Error(
    `Громовой Защитник с мечом: неверные арки ${JSON.stringify(swordArcs)}`,
  );
}

console.log('OK: у Громовых Защитников только белые кубики и верные арки');
