/**
 * Чистый формат журнала партии без зависимости от фронтенд-стора.
 * Используется и интерфейсом, и локальным сервером для имён файлов.
 */
export type BattleJournalFileUnit = {
  name: string;
  points: number;
  size: string;
  isLeader?: boolean;
  equipment: string[];
};

export type BattleJournalFilePlayer = {
  units: BattleJournalFileUnit[];
  godCards: Array<{ name: string }>;
};

export type BattleJournalFileData = {
  version: 1 | 2;
  id: string;
  startedAt: number;
  finishedAt?: number;
  scenario: string;
  hazard: string;
  players: Record<string, BattleJournalFilePlayer>;
  entries: Array<{
    turn: number;
    phase: string;
    step?: string;
    text: string;
  }>;
  /** Машиночитаемые события; JSON сохраняет их без изменений. */
  events?: Array<Record<string, unknown>>;
  score?: {
    player1: number;
    player2: number;
    winner: string;
  } | null;
};

export const battleJournalToJson = (journal: BattleJournalFileData): string =>
  JSON.stringify(journal, null, 2);

const EVENT_TYPE_LABEL: Record<string, string> = {
  battle_start: 'Начало партии',
  setup: 'Подготовка',
  initiative: 'Инициатива',
  deployment: 'Расстановка',
  turn_start: 'Начало хода',
  phase: 'Смена фазы',
  activation_start: 'Начало активации',
  activation_end: 'Конец активации',
  move: 'Перемещение',
  action: 'Действие',
  attack: 'Атака',
  reaction: 'Реакция',
  damage: 'Урон',
  death: 'Гибель',
  status: 'Статус',
  summon: 'Призыв',
  god_card: 'Карта Бога',
  ethereal: 'Эфирное явление',
  whirlwind: 'Эфирный Вихрь',
  vp: 'Победные очки',
  match_end: 'Конец партии',
  agent_decision: 'Решение агента',
  system: 'Система',
};

const fileNamePart = (value: string): string =>
  Array.from(value)
    .map(char => (char.charCodeAt(0) < 32 ? '_' : char))
    .join('')
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60) || 'unknown';

const leaderName = (journal: BattleJournalFileData, player: string): string =>
  journal.players[player]?.units.find(unit => unit.isLeader)?.name ??
  journal.players[player]?.units[0]?.name ??
  player;

/** Типизированное имя файла партии: дата, сценарий, ландшафт и лидеры. */
export const battleJournalFileBase = (
  journal: BattleJournalFileData,
): string => {
  const date = new Date(journal.startedAt);
  const pad = (value: number) => value.toString().padStart(2, '0');
  const stamp =
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
  return [
    'Tornscape_battle',
    stamp,
    fileNamePart(journal.scenario),
    fileNamePart(journal.hazard),
    `${fileNamePart(leaderName(journal, 'player1'))}_vs_${fileNamePart(leaderName(journal, 'player2'))}`,
    fileNamePart(journal.id.slice(-8)),
  ].join('_');
};

export const battleJournalToMarkdown = (
  journal: BattleJournalFileData,
): string => {
  const lines: string[] = [];
  lines.push(`# Лог партии ${journal.id}`);
  lines.push('');
  lines.push(`- Сценарий: ${journal.scenario}`);
  lines.push(`- Опасный ландшафт: ${journal.hazard}`);
  lines.push(`- Начало: ${new Date(journal.startedAt).toLocaleString('ru-RU')}`);
  if (journal.finishedAt) {
    lines.push(
      `- Завершение: ${new Date(journal.finishedAt).toLocaleString('ru-RU')}`,
    );
  }
  if (journal.events && journal.events.length > 0) {
    lines.push(`- Структурированных событий: ${journal.events.length}`);
  }
  if (journal.score) {
    lines.push(
      `- Счёт: Игрок 1 — ${journal.score.player1}, Игрок 2 — ${journal.score.player2}, победитель — ${journal.score.winner}`,
    );
  }
  for (const player of ['player1', 'player2']) {
    const data = journal.players[player];
    if (!data) continue;
    lines.push('');
    lines.push(`## ${player === 'player1' ? 'Игрок 1' : 'Игрок 2'}`);
    lines.push('');
    lines.push('### Ростер');
    for (const unit of data.units) {
      lines.push(
        `- ${unit.name} (${unit.points} очк., ${unit.size})` +
          (unit.isLeader ? ' — Лидер' : '') +
          (unit.equipment.length > 0
            ? `; снаряжение: ${unit.equipment.join(', ')}`
            : ''),
      );
    }
    if (data.godCards.length > 0) {
      lines.push('');
      lines.push('### Карты Богов');
      for (const card of data.godCards) {
        lines.push(`- ${card.name}`);
      }
    }
  }
  lines.push('');
  lines.push('## Журнал');
  lines.push('');
  const eventCounts = new Map<string, number>();
  for (const event of journal.events ?? []) {
    const type = typeof event.type === 'string' ? event.type : 'system';
    eventCounts.set(type, (eventCounts.get(type) ?? 0) + 1);
  }
  if (eventCounts.size > 0) {
    lines.push('### Сводка событий');
    lines.push('');
    for (const [type, count] of [...eventCounts].sort((a, b) =>
      a[0].localeCompare(b[0]),
    )) {
      lines.push(`- ${EVENT_TYPE_LABEL[type] ?? type}: ${count}`);
    }
    lines.push('');
  }
  for (const entry of journal.entries) {
    lines.push(
      `- [Ход ${entry.turn} · ${entry.phase}]` +
        (entry.step ? ` [${entry.step}]` : '') +
        ` ${entry.text}`,
    );
  }
  return lines.join('\n');
};
