import { API_BASE_URL } from './api';
import type { BattleJournal } from './battleJournal';

export type SavedBattleLog = {
  saved: boolean;
  base: string;
  folder: string;
};

/** Отправляет итоговый журнал на локальный сервер: он кладёт файлы в logs/battle-journal. */
export const saveBattleJournalToServer = async (
  journal: BattleJournal,
): Promise<SavedBattleLog> => {
  const response = await fetch(`${API_BASE_URL}/api/battle-logs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(journal),
  });
  if (!response.ok) {
    throw new Error(`сервер вернул ${response.status}`);
  }
  return (await response.json()) as SavedBattleLog;
};
