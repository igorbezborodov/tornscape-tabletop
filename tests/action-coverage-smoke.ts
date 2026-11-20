/**
 * Все карточные Действия (kind=action) должны обрабатываться движком,
 * а не упираться в fallback «пока не поддерживается в прототипе».
 */
import { auditCardActions } from '../scripts/action-audit-lib';

const result = auditCardActions();
if (result.errors.length > 0) {
  throw new Error(
    `Ошибки аудита действий: ${result.errors
      .map(item => `${item.name}: ${item.error}`)
      .join('; ')}`,
  );
}
if (result.hits.length > 0) {
  throw new Error(
    `Действия без обработчика: ${result.hits
      .map(item => item.name)
      .join(', ')}`,
  );
}
if (result.total === 0) {
  throw new Error('Аудит не нашёл ни одного карточного Действия');
}

console.log(
  `OK: ${result.total} уникальных действий обработаны без fallback`,
);
