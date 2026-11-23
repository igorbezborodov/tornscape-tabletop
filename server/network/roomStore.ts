import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

type SqliteStatement = {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
};

type SqliteDatabase = {
  pragma(sql: string): unknown;
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
};

type SqliteConstructor = new (file: string) => SqliteDatabase;

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as SqliteConstructor;

type RoomRow = {
  code: string;
  payload: string;
  created_at: number;
  updated_at: number;
};

export type StoredRoomSummary = {
  code: string;
  createdAt: number;
  updatedAt: number;
};

/**
 * SQLite-хранилище комнат. Файл базы общий для менеджера и процессов
 * комнат; WAL и busy_timeout позволяют им писать без гонок за блокировку.
 * Каждая комната — одна строка с JSON-состоянием, поэтому схема не
 * зависит от полей движка.
 */
export class RoomStore {
  private readonly db: SqliteDatabase;
  private closed = false;

  constructor(filePath: string) {
    mkdirSync(path.dirname(filePath), { recursive: true });
    this.db = new Database(filePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('busy_timeout = 5000');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS network_rooms (
        code TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS network_rooms_updated_at
        ON network_rooms(updated_at);
    `);
  }

  read(code: string): string | null {
    const row = this.db
      .prepare('SELECT payload FROM network_rooms WHERE code = ?')
      .get(code) as Pick<RoomRow, 'payload'> | undefined;
    return typeof row?.payload === 'string' ? row.payload : null;
  }

  has(code: string): boolean {
    const row = this.db
      .prepare('SELECT 1 AS present FROM network_rooms WHERE code = ?')
      .get(code) as { present?: number } | undefined;
    return row?.present === 1;
  }

  write(code: string, payload: string): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO network_rooms (code, payload, created_at, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
      )
      .run(code, payload, now, now);
  }

  codes(): string[] {
    const rows = this.db
      .prepare('SELECT code FROM network_rooms ORDER BY updated_at DESC')
      .all() as Array<Pick<RoomRow, 'code'>>;
    return rows.map(row => row.code);
  }

  list(): StoredRoomSummary[] {
    const rows = this.db
      .prepare(
        'SELECT code, created_at, updated_at FROM network_rooms ORDER BY updated_at DESC',
      )
      .all() as Array<Pick<RoomRow, 'code' | 'created_at' | 'updated_at'>>;
    return rows.map(row => ({
      code: row.code,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  delete(code: string): void {
    this.db.prepare('DELETE FROM network_rooms WHERE code = ?').run(code);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}

/**
 * Переносит комнаты из старого формата `data/network-rooms/<код>.json`.
 * После успешного переноса файл переименовывается в `.json.migrated`,
 * чтобы удалённая из SQLite комната не появилась снова при рестарте.
 * Уже существующие строки SQLite не перезаписываются.
 */
export const migrateLegacyRooms = (
  store: RoomStore,
  roomsDir: string,
): number => {
  if (!existsSync(roomsDir)) return 0;
  let migrated = 0;
  for (const file of readdirSync(roomsDir)) {
    if (!file.endsWith('.json')) continue;
    const source = path.join(roomsDir, file);
    const code = file.slice(0, -'.json'.length).toUpperCase();
    if (!code || store.has(code)) continue;
    try {
      const raw = readFileSync(source, 'utf8');
      const parsed = JSON.parse(raw) as { roomCode?: unknown };
      if (!parsed || typeof parsed !== 'object') continue;
      // Ключ — имя файла: именно его менеджер ищет по коду из запроса.
      store.write(code, raw);
      renameSync(source, `${source}.migrated`);
      migrated += 1;
    } catch (error) {
      console.error(
        `[network] Не удалось перенести комнату ${file}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return migrated;
};
