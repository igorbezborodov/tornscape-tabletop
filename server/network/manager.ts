import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkErrorCode,
  type NetworkRoomInfo,
} from '../../src/network/protocol.js';
import { migrateLegacyRooms, RoomStore } from './roomStore.js';

type RoomRecord = {
  code: string;
  port: number;
  child: ChildProcess;
  sockets: Set<WebSocket>;
  lastActivity: number;
};

type RoomManagerOptions = {
  urls?: () => string[];
  /** Каталог старых JSON-комнат; из него выполняется миграция. */
  roomsDir?: string;
  /** SQLite-файл комнат; по умолчанию рядом с roomsDir. */
  storePath?: string;
  /** Общий пароль комнат; пусто — без пароля. */
  password?: string;
};

const makeRoomCode = (): string => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = Array.from({ length: 4 }, () =>
    Math.floor(Math.random() * 256),
  );
  return bytes.map(byte => alphabet[byte % alphabet.length]).join('');
};

const normalizeRoomCode = (value: unknown): string =>
  typeof value === 'string'
    ? value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
    : '';

/**
 * Менеджер нескольких комнат. Каждая комната — отдельный процесс со своим
 * экземпляром useGameStore; основной сервер проксирует WebSocket на
 * локальный порт процесса. Поэтому комнаты не делят состояние движка.
 */
export class RoomManager {
  private readonly options: RoomManagerOptions;
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();
  private readonly store: RoomStore;
  private wss: WebSocketServer | null = null;
  private idleTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: RoomManagerOptions = {}) {
    this.options = options;
    this.store = new RoomStore(this.storePath);
    const migrated = migrateLegacyRooms(this.store, this.roomsDir);
    if (migrated > 0) {
      console.log(`[network] Перенесено комнат из JSON: ${migrated}.`);
    }
  }

  attach(server: Server): void {
    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      maxPayload: 8 * 1024 * 1024,
      perMessageDeflate: { threshold: 1024 },
    });
    this.idleTimer = setInterval(() => this.closeIdleRooms(), 60_000);
    this.wss.on('connection', (client, request) => {
      this.onConnection(client, request.socket.remoteAddress ?? 'unknown');
    });
  }

  info(): NetworkRoomInfo {
    const active = [...this.rooms.keys()];
    const codes = [...new Set([...active, ...this.savedRooms()])];
    return {
      network: true,
      // Для входа по IP важна именно активная игра хоста, а не старый
      // сохранённый слот, который ещё никто не восстановил.
      hosted: active.length > 0,
      phase: active.length > 0 ? 'lobby' : 'empty',
      roomCode: active[0] ?? codes[0] ?? '',
      seats: { player1: false, player2: false },
      urls: this.options.urls?.() ?? [],
      rooms: codes,
    };
  }

  savedRooms(): string[] {
    return this.store.codes();
  }

  close(): void {
    if (this.idleTimer) clearInterval(this.idleTimer);
    this.idleTimer = null;
    for (const room of this.rooms.values()) {
      for (const client of room.sockets) {
        try {
          client.close(1001, 'Server stopped');
        } catch {
          // Сокет мог уже закрыться.
        }
      }
      room.child.kill('SIGTERM');
    }
    this.rooms.clear();
    this.wss?.close();
    this.store.close();
  }

  private get roomsDir(): string {
    return this.options.roomsDir ?? path.join(process.cwd(), 'data', 'network-rooms');
  }

  private get storePath(): string {
    return this.options.storePath ?? `${this.roomsDir}.sqlite`;
  }

  /** Код единственной партии для входа по IP без кода комнаты. */
  private autoRoomCode(): string {
    const active = [...this.rooms.values()].sort(
      (left, right) => right.lastActivity - left.lastActivity,
    );
    if (active[0]) return active[0].code;
    return this.store.codes()[0] ?? '';
  }

  private errorMessage(
    code: NetworkErrorCode,
    message: string,
  ): string {
    return JSON.stringify({
      type: 'error',
      protocol: NETWORK_PROTOCOL_VERSION,
      code,
      message,
    });
  }

  private onConnection(client: WebSocket, address: string): void {
    let first = true;
    const queued: Array<string | Buffer> = [];
    let forwarded = false;
    let record: RoomRecord | null = null;
    let upstream: WebSocket | null = null;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      client.off('message', onMessage);
      client.off('close', cleanup);
      upstream?.removeAllListeners();
      if (upstream && upstream.readyState <= WebSocket.OPEN) {
        try {
          upstream.close();
        } catch {
          // ignore
        }
      }
      if (record) record.sockets.delete(client);
    };

    const forward = (data: string | Buffer) => {
      if (!upstream || upstream.readyState !== WebSocket.OPEN) {
        queued.push(data);
        return;
      }
      upstream.send(
        Buffer.isBuffer(data) ? data.toString('utf8') : data,
      );
    };

    const onMessage = (raw: Buffer | ArrayBuffer | Buffer[]) => {
      const data = Buffer.isBuffer(raw)
        ? raw
        : Array.isArray(raw)
          ? Buffer.concat(raw)
          : Buffer.from(raw);
      if (!first) {
        if (record) record.lastActivity = Date.now();
        if (!forwarded) queued.push(data);
        else forward(data);
        return;
      }
      first = false;
      const now = Date.now();
      const attempt = this.attempts.get(address);
      if (!attempt || attempt.resetAt <= now) {
        this.attempts.set(address, { count: 1, resetAt: now + 60_000 });
      } else {
        attempt.count += 1;
        if (attempt.count > 30) {
          client.send(
            this.errorMessage(
              'rate-limit',
              'Слишком много попыток подключения. Подождите минуту.',
            ),
          );
          client.close();
          return;
        }
      }
      let parsed: {
        type?: string;
        protocol?: number;
        roomCode?: unknown;
        password?: unknown;
      };
      try {
        parsed = JSON.parse(data.toString()) as typeof parsed;
      } catch {
        client.send(this.errorMessage('bad-message', 'Ожидался JSON.'));
        client.close();
        return;
      }
      if (
        this.options.password &&
        parsed.password !== this.options.password
      ) {
        client.send(
          this.errorMessage(
            'unauthorized',
            'Неверный пароль сетевой комнаты.',
          ),
        );
        client.close();
        return;
      }
      const isCreate =
        parsed.type === 'createLobby' || parsed.type === 'host';
      let code = normalizeRoomCode(parsed.roomCode);
      if (isCreate) {
        if (!code || this.rooms.has(code) || this.store.has(code)) {
          do {
            code = makeRoomCode();
          } while (this.rooms.has(code) || this.store.has(code));
        }
      } else if (!code) {
        // LAN-режим: гость открывает IP хоста и не вводит код. Если на
        // сервере одна активная/сохранённая партия, ведём его прямо туда.
        code = this.autoRoomCode();
        if (!code) {
          client.send(
            this.errorMessage(
              'not-hosted',
              'Хост ещё не создал игру. Откройте адрес хоста и попробуйте снова.',
            ),
          );
          client.close();
          return;
        }
      }
      if (!isCreate && !this.rooms.has(code) && !this.store.has(code)) {
        client.send(
          this.errorMessage(
            'not-hosted',
            'Комната не найдена. Проверьте код.',
          ),
        );
        client.close();
        return;
      }
      void (async () => {
        const room = await this.ensureRoom(code);
        if (!room || closed) {
          client.send(
            this.errorMessage(
              'server-error',
              'Не удалось запустить комнату.',
            ),
          );
          client.close();
          return;
        }
        record = room;
        record.lastActivity = Date.now();
        record.sockets.add(client);
        upstream = new WebSocket(`ws://127.0.0.1:${room.port}/ws`, {
          perMessageDeflate: true,
        });
        const pending = [data, ...queued];
        upstream.once('open', () => {
          if (closed) return;
          forwarded = true;
          // Сначала подписываемся на ответы воркера, потом отправляем
          // createLobby/join: joined может прийти мгновенно и потеряться.
          upstream?.on('message', incoming => {
            if (record) record.lastActivity = Date.now();
            if (client.readyState === WebSocket.OPEN) {
              // Браузер должен получить текстовый JSON-фрейм, а не binary.
              client.send(
                Buffer.isBuffer(incoming)
                  ? incoming.toString('utf8')
                  : incoming,
              );
            }
          });
          upstream?.on('close', cleanup);
          upstream?.on('error', cleanup);
          for (const item of pending) {
            upstream?.send(
              Buffer.isBuffer(item) ? item.toString('utf8') : item,
            );
          }
          queued.length = 0;
        });
        upstream.once('error', () => {
          client.send(
            this.errorMessage(
              'server-error',
              'Комната не отвечает.',
            ),
          );
          cleanup();
          client.close();
        });
      })();
    };

    client.on('message', onMessage);
    client.on('close', cleanup);
  }

  private closeIdleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      if (now - room.lastActivity < 30 * 60_000) continue;
      console.log(`[network] Комната ${code} давно неактивна — сохраняю и останавливаю.`);
      room.child.kill('SIGTERM');
      this.rooms.delete(code);
    }
  }

  private async ensureRoom(code: string): Promise<RoomRecord | null> {
    const existing = this.rooms.get(code);
    if (existing) return existing;
    const storePath = this.storePath;
    const workerPath = path.join(process.cwd(), 'room-worker.mjs');
    const tsxPath = path.join(
      process.cwd(),
      'node_modules',
      'tsx',
      'dist',
      'cli.mjs',
    );
    const sourcePath = path.join(
      process.cwd(),
      'server',
      'network',
      'room-worker.ts',
    );
    const bundled = existsSync(workerPath);
    if (!bundled && !existsSync(tsxPath)) {
      return null;
    }
    const args = bundled
      ? [workerPath, code, storePath]
      : [tsxPath, sourcePath, code, storePath];
    const child = spawn(process.execPath, args, {
      cwd: process.cwd(),
      env: {
        ...process.env,
        // Процесс комнаты не знает LAN-адресов основного сервера;
        // передаём их, чтобы лобби могло показать адрес для оппонента.
        TORNSCAPE_ROOM_URLS: JSON.stringify(this.options.urls?.() ?? []),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const record: RoomRecord = {
      code,
      port: 0,
      child,
      sockets: new Set(),
      lastActivity: Date.now(),
    };
    const port = await new Promise<number>((resolve, reject) => {
      let buffer = '';
      const timer = setTimeout(
        () => reject(new Error('Таймаут запуска комнаты')),
        15_000,
      );
      child.stdout?.on('data', chunk => {
        buffer += chunk.toString();
        const match = /TORNSCAPE_ROOM_PORT=(\d+)/.exec(buffer);
        if (!match) return;
        clearTimeout(timer);
        resolve(Number(match[1]));
      });
      child.stderr?.on('data', chunk => {
        process.stderr.write(`[room ${code}] ${chunk.toString()}`);
      });
      child.once('exit', () => {
        clearTimeout(timer);
        reject(new Error('Процесс комнаты завершился'));
      });
      child.once('error', error => {
        clearTimeout(timer);
        reject(error);
      });
    }).catch(error => {
      child.kill('SIGTERM');
      console.error(
        `[network] Комната ${code} не запустилась:`,
        error instanceof Error ? error.message : error,
      );
      return 0;
    });
    if (!port) return null;
    record.port = port;
    child.once('exit', () => {
      this.rooms.delete(code);
    });
    this.rooms.set(code, record);
    console.log(`[network] Комната ${code} запущена на порту ${port}.`);
    return record;
  }
}

export const attachRoomManager = (
  server: Server,
  options: RoomManagerOptions = {},
): RoomManager => {
  const manager = new RoomManager(options);
  manager.attach(server);
  return manager;
};
