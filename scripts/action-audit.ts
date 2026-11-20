/**
 * Диагностика покрытия карточных Действий (kind=action).
 * Запуск: npm run actions:audit
 *
 * Все действия прогоняются через реальный selectAction; скрипт печатает
 * те, что упираются в fallback «пока не поддерживается в прототипе».
 */
import { auditCardActions } from './action-audit-lib';

const result = auditCardActions();
console.log(`Проверено уникальных действий: ${result.total}`);
console.log(
  `Обработано: ${result.handled}; fallback: ${result.hits.length}; ошибок: ${result.errors.length}`,
);
if (result.hits.length > 0) {
  console.log('\nFALLBACK:');
  for (const hit of result.hits) {
    console.log(`- ${hit.name} [${hit.card}] :: ${hit.text.slice(0, 160)}`);
  }
}
if (result.errors.length > 0) {
  console.log('\nОШИБКИ:');
  for (const error of result.errors.slice(0, 20)) {
    console.log(`- ${error.name} [${error.card}] :: ${error.error}`);
  }
}
if (result.hits.length > 0 || result.errors.length > 0) {
  process.exitCode = 1;
}
