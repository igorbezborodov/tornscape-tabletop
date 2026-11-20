/**
 * Реестр ситуативных Карт Богов: каждая карта должна иметь момент окна,
 * эффект и подготовленный тест, который разыгрывает её через это окно.
 * Тест не дублирует сами сценарии, а закрепляет покрытие: удалить тест
 * или сломать окно без падения этого харнесса нельзя.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { SIMPLE_GOD_CARD_EFFECTS } from '../src/lib/godCardEffects';
import { godCardTimingsFor } from '../src/lib/godCardWindowMatrix';
import { SUPPORTED_GOD_CARDS } from '../src/store/gameStore';
import type { GodCardInput } from '../src/types/game';

type HarnessEntry = {
  card: GodCardInput;
  timing: string;
  testFile: string;
};

const catalog = JSON.parse(
  readFileSync('data/option-cards.json', 'utf8'),
) as Array<GodCardInput & { kind: string }>;
const bySlug = new Map(catalog.map(card => [card.slug, card]));
const entries: Array<[string, string, string]> = [
  ['will_of_light', 'beforeDefenseRoll', 'tests/agent-armor-god-cards-smoke.ts'],
  ['counterattack', 'afterDefenseRoll', 'tests/god-window-defense-stages-smoke.ts'],
  ['shield_of_fire', 'afterAttackRoll', 'tests/agent-new-window-cards-smoke.ts'],
  ['return', 'turnEnd', 'tests/god-window-turn-boundary-smoke.ts'],
  ['unlife', 'unlife', 'tests/death-save-smoke.ts'],
  ['restlessness', 'allyDeath', 'tests/god-window-area-target-smoke.ts'],
  ['vengeance_of_thorns', 'attackDamageStep', 'tests/god-window-area-target-smoke.ts'],
  ['strike_from_the_shadows', 'activationEndAny', 'tests/declarative-trigger-smoke.ts'],
  ['hungry_twin', 'activationStartAlly', 'tests/summon-cards-smoke.ts'],
  ['vargat_gift', 'activationStartAlly', 'tests/vargat-smoke.ts'],
];

const harness: HarnessEntry[] = entries.map(([slug, timing, testFile]) => {
  const card = bySlug.get(slug);
  if (!card) throw new Error(`Нет карты ${slug} в каталоге`);
  if (!SUPPORTED_GOD_CARDS.has(slug)) {
    throw new Error(`Карта ${slug} не поддержана движком`);
  }
  if ((SIMPLE_GOD_CARD_EFFECTS[slug]?.length ?? 0) === 0) {
    throw new Error(`У карты ${slug} нет эффекта`);
  }
  if (!godCardTimingsFor(card).includes(timing as never)) {
    throw new Error(
      `Карта ${slug} не попадает в момент ${timing}: ${godCardTimingsFor(card).join(', ')}`,
    );
  }
  if (!existsSync(testFile)) {
    throw new Error(`Нет подготовленного теста ${testFile} для ${slug}`);
  }
  const source = readFileSync(testFile, 'utf8');
  if (!source.includes(slug)) {
    throw new Error(`Тест ${testFile} не упоминает карту ${slug}`);
  }
  return { card, timing, testFile };
});

// Поведенческая часть: каждый подготовленный тест запускается отдельным
// процессом и должен завершиться без ошибок. Это не дублирование npm test,
// а гарантия, что карта привязана именно к исполняемому сценарию.
const tsxCli = path.join(
  process.cwd(),
  'node_modules',
  'tsx',
  'dist',
  'cli.mjs',
);
for (const entry of harness) {
  try {
    execFileSync(process.execPath, [tsxCli, entry.testFile], {
      cwd: process.cwd(),
      stdio: 'pipe',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Подготовленный тест ${entry.testFile} для ${entry.card.slug} упал: ${message}`);
  }
}
console.log(`OK: харнесс ситуативных карт — ${harness.length} (поведенчески)`);
for (const entry of harness) {
  console.log(`  ${entry.card.slug} → ${entry.timing} (${entry.testFile})`);
}
