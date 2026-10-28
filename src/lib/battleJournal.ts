import type {
  BattleLog,
  GodCardInput,
  PlayerId,
  RosterUnitInput,
  TurnPhase,
} from '../types/game';
import type {
  MatchScore,
  PlayerScenarioStats,
  ScenarioId,
} from './scenarios';
import type { HazardTerrainChoice } from './setup';

export const BATTLE_JOURNAL_HISTORY_KEY = 'tornscape:battle-journal-history';
export const BATTLE_JOURNAL_HISTORY_LIMIT = 20;
export const BATTLE_JOURNAL_ENTRY_LIMIT = 20_000;

export type BattleJournalRosterUnit = {
  id: string;
  name: string;
  points: number;
  size: string;
  factionSlug?: string;
  domain?: string;
  faithDomains?: string[];
  isLeader?: boolean;
  keywords: string[];
  abilities: string[];
  equipment: string[];
  actions: Array<{
    id: string;
    name: string;
    kind: string;
    timeCost: number;
    range: number;
    damage?: number;
    damageType?: string;
  }>;
};

export type BattleJournalGodCard = {
  slug: string;
  name: string;
  faithCost: GodCardInput['faithCost'];
  domains: string[];
  rarity?: string;
  conditionText?: string | null;
  effectText?: string | null;
};

export type BattleJournalEntry = BattleLog & {
  turn: number;
  phase: TurnPhase;
};

export type BattleJournal = {
  version: 1;
  id: string;
  startedAt: number;
  finishedAt?: number;
  scenario: ScenarioId;
  hazard: HazardTerrainChoice;
  players: Record<PlayerId, {
    units: BattleJournalRosterUnit[];
    godCards: BattleJournalGodCard[];
  }>;
  entries: BattleJournalEntry[];
  score?: MatchScore | null;
  stats?: Record<PlayerId, PlayerScenarioStats> | null;
};

const rosterUnit = (unit: RosterUnitInput): BattleJournalRosterUnit => ({
  id: unit.id,
  name: unit.name,
  points: unit.points,
  size: unit.size,
  factionSlug: unit.factionSlug,
  domain: unit.domain,
  faithDomains: unit.faithDomains,
  isLeader: unit.isLeader,
  keywords: [...(unit.keywords ?? [])],
  abilities: (unit.abilities ?? []).map(ability => ability.name),
  equipment: (unit.equipment ?? []).map(item => item.name),
  actions: (unit.attackTiles ?? []).map(tile => ({
    id: tile.id,
    name: tile.name,
    kind: tile.kind,
    timeCost: tile.timeCost,
    range: tile.range,
    damage: tile.damage,
    damageType: tile.damageType,
  })),
});

const godCard = (card: GodCardInput): BattleJournalGodCard => ({
  slug: card.slug,
  name: card.name,
  faithCost: card.faithCost,
  domains: [...(card.domains ?? [])],
  rarity: card.rarity,
  conditionText: card.conditionText,
  effectText: card.effectText,
});

export const emptyBattleJournal = (): BattleJournal => ({
  version: 1,
  id: 'battle-empty',
  startedAt: Date.now(),
  scenario: 'meetingEngagement',
  hazard: 'none',
  players: {
    player1: { units: [], godCards: [] },
    player2: { units: [], godCards: [] },
  },
  entries: [],
  score: null,
  stats: null,
});

export const createBattleJournal = (args: {
  scenario?: ScenarioId;
  hazard?: HazardTerrainChoice;
  player1Units: RosterUnitInput[];
  player2Units: RosterUnitInput[];
  godCards?: Record<PlayerId, GodCardInput[]>;
}): BattleJournal => ({
  version: 1,
  id: `battle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  startedAt: Date.now(),
  scenario: args.scenario ?? 'meetingEngagement',
  hazard: args.hazard ?? 'none',
  players: {
    player1: {
      units: args.player1Units.map(rosterUnit),
      godCards: (args.godCards?.player1 ?? []).map(godCard),
    },
    player2: {
      units: args.player2Units.map(rosterUnit),
      godCards: (args.godCards?.player2 ?? []).map(godCard),
    },
  },
  entries: [],
  score: null,
  stats: null,
});

export const appendBattleJournalEntries = (
  journal: BattleJournal,
  entries: BattleJournalEntry[],
): BattleJournal => ({
  ...journal,
  entries: [...journal.entries, ...entries].slice(-BATTLE_JOURNAL_ENTRY_LIMIT),
});

const storageAvailable = (): boolean => {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
};

const readHistory = (): BattleJournal[] => {
  if (!storageAvailable()) return [];
  try {
    const raw = localStorage.getItem(BATTLE_JOURNAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed.filter(
          item =>
            item &&
            typeof item === 'object' &&
            (item as BattleJournal).version === 1,
        ) as BattleJournal[])
      : [];
  } catch {
    return [];
  }
};

/**
 * Сохраняет завершённую или покинутую партию в историю. Одинаковые id
 * заменяются, поэтому повторный вызов не создаёт дубль.
 */
export const archiveBattleJournal = (journal: BattleJournal): void => {
  if (journal.id === 'battle-empty' || journal.entries.length === 0) return;
  if (!storageAvailable()) return;
  const history = readHistory().filter(item => item.id !== journal.id);
  history.unshift(journal);
  const trimmed = history.slice(0, BATTLE_JOURNAL_HISTORY_LIMIT);
  // Если localStorage переполнен, сохраняем более свежие партии, отбрасывая
  // самые старые, а не теряем текущий лог целиком.
  while (trimmed.length > 0) {
    try {
      localStorage.setItem(
        BATTLE_JOURNAL_HISTORY_KEY,
        JSON.stringify(trimmed),
      );
      return;
    } catch {
      trimmed.pop();
    }
  }
};

export const loadBattleJournalHistory = (): BattleJournal[] => readHistory();

/**
 * Перед стартом новой партии сохраняет журнал из снимка localStorage, даже
 * если игрок не нажал «Продолжить» и снимок не был восстановлен в сторе.
 */
export const archiveStoredBattleJournal = (): void => {
  if (!storageAvailable()) return;
  try {
    const raw = localStorage.getItem('tornscape:save');
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      state?: { battleJournal?: BattleJournal };
    };
    const journal = parsed.state?.battleJournal;
    if (journal && journal.version === 1) archiveBattleJournal(journal);
  } catch {
    // Повреждённый снимок не должен мешать начать новую партию.
  }
};

const downloadText = (text: string, filename: string, mime: string): void => {
  if (typeof document === 'undefined') return;
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

export const battleJournalToJson = (journal: BattleJournal): string =>
  JSON.stringify(journal, null, 2);

export const battleJournalToMarkdown = (journal: BattleJournal): string => {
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
  if (journal.score) {
    lines.push(
      `- Счёт: Игрок 1 — ${journal.score.player1}, Игрок 2 — ${journal.score.player2}, победитель — ${journal.score.winner}`,
    );
  }
  for (const player of ['player1', 'player2'] as PlayerId[]) {
    lines.push('');
    lines.push(`## ${player === 'player1' ? 'Игрок 1' : 'Игрок 2'}`);
    lines.push('');
    lines.push('### Ростер');
    for (const unit of journal.players[player].units) {
      lines.push(
        `- ${unit.name} (${unit.points} очк., ${unit.size})` +
          (unit.isLeader ? ' — Лидер' : '') +
          (unit.equipment.length > 0
            ? `; снаряжение: ${unit.equipment.join(', ')}`
            : ''),
      );
    }
    if (journal.players[player].godCards.length > 0) {
      lines.push('');
      lines.push('### Карты Богов');
      for (const card of journal.players[player].godCards) {
        lines.push(`- ${card.name}`);
      }
    }
  }
  lines.push('');
  lines.push('## Журнал');
  lines.push('');
  for (const entry of journal.entries) {
    lines.push(
      `- [Ход ${entry.turn} · ${entry.phase}]` +
        (entry.step ? ` [${entry.step}]` : '') +
        ` ${entry.text}`,
    );
  }
  return lines.join('\n');
};

export const downloadBattleJournal = (
  journal: BattleJournal,
  format: 'json' | 'md' = 'json',
): void => {
  downloadText(
    format === 'json' ? battleJournalToJson(journal) : battleJournalToMarkdown(journal),
    `${journal.id}.${format}`,
    format === 'json' ? 'application/json' : 'text/markdown',
  );
};

export const downloadBattleJournalHistory = (): void => {
  downloadText(
    JSON.stringify(loadBattleJournalHistory(), null, 2),
    'tornscape-battle-journals.json',
    'application/json',
  );
};
