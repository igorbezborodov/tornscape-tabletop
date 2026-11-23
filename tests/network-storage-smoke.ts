/**
 * SQLite-хранилище комнат: CRUD, перенос старого JSON-файла и превращение
 * сырого токена из legacy-комнаты в SHA-256 при первом сохранении.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import WebSocket from 'ws';
import { RoomStore, migrateLegacyRooms } from '../server/network/roomStore';
import { attachNetworkServer } from '../server/network/ws';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkServerMessage,
} from '../src/network/protocol';

const storePath = path.resolve('tmp', 'network-storage-test.sqlite');
const legacyDir = path.resolve('tmp', 'network-storage-legacy');
const cleanup = () => {
  rmSync(legacyDir, { recursive: true, force: true });
  for (const file of [storePath, `${storePath}-wal`, `${storePath}-shm`]) {
    rmSync(file, { force: true, maxRetries: 10, retryDelay: 100 });
  }
};
cleanup();

const store = new RoomStore(storePath);
store.write('ABCD', JSON.stringify({ roomCode: 'ABCD' }));
if (store.read('ABCD') !== JSON.stringify({ roomCode: 'ABCD' })) {
  throw new Error('SQLite не вернул сохранённое значение');
}
store.write('ABCD', JSON.stringify({ roomCode: 'ABCD', revision: 1 }));
if (!store.has('ABCD') || !store.list().some(item => item.code === 'ABCD')) {
  throw new Error('SQLite не видит сохранённую комнату');
}
store.delete('ABCD');
if (store.has('ABCD')) throw new Error('SQLite не удалил комнату');
store.close();

mkdirSync(legacyDir, { recursive: true });
const legacyRoom = {
  version: 1,
  roomCode: 'LEGX',
  hostSeat: 'player1',
  revision: 0,
  gameStarted: false,
  lobby: {
    hostSeat: 'player1',
    scenario: 'meetingEngagement',
    hazard: 'none',
    formatPoints: 200,
    seats: {
      player1: { ready: false },
      player2: { ready: false },
    },
  },
  state: {},
  tokens: [['legacy-token', 'player1']],
  savedAt: Date.now(),
};
writeFileSync(
  path.join(legacyDir, 'LEGX.json'),
  JSON.stringify(legacyRoom),
  'utf8',
);

const migrationStore = new RoomStore(storePath);
const migrated = migrateLegacyRooms(migrationStore, legacyDir);
if (migrated !== 1 || !migrationStore.has('LEGX')) {
  throw new Error(`Legacy-комната не перенесена: ${migrated}`);
}
if (
  existsSync(path.join(legacyDir, 'LEGX.json')) ||
  !existsSync(path.join(legacyDir, 'LEGX.json.migrated'))
) {
  throw new Error('Legacy-файл не переименован после миграции');
}
if (migrateLegacyRooms(migrationStore, legacyDir) !== 0) {
  throw new Error('Миграция повторно импортировала комнату');
}
migrationStore.close();

const httpServer = createServer((_req, res) => res.end('ok'));
const attached = attachNetworkServer(httpServer, {
  storePath,
  roomCode: 'LEGX',
  urls: () => [],
});
await new Promise<void>(resolve =>
  httpServer.listen(0, '127.0.0.1', resolve),
);
const port = (httpServer.address() as AddressInfo).port;
let socket: WebSocket | null = null;
let closed = false;
const shutdown = async () => {
  if (closed) return;
  closed = true;
  attached.close();
  await new Promise<void>(resolve => httpServer.close(() => resolve()));
};
try {
  if (!attached.room.info().hosted) {
    throw new Error('Legacy-лобби не восстановилось из SQLite');
  }
  // Комната переписывается сразу при загрузке, не после первого resume.
  const early = new RoomStore(storePath);
  const earlyRaw = early.read('LEGX');
  early.close();
  if (!earlyRaw || earlyRaw.includes('legacy-token')) {
    throw new Error('Сырой legacy-токен остался в SQLite до resume');
  }
  socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise<void>((resolve, reject) => {
    socket!.once('open', () => resolve());
    socket!.once('error', reject);
  });
  const joined = new Promise<Extract<NetworkServerMessage, { type: 'joined' }>>(
    (resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Не дождались joined')),
        3000,
      );
      socket!.on('message', raw => {
        const message = JSON.parse(raw.toString()) as NetworkServerMessage;
        if (message.type !== 'joined') return;
        clearTimeout(timer);
        resolve(message);
      });
    },
  );
  socket.send(
    JSON.stringify({
      type: 'resume',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: 'LEGX',
      token: 'legacy-token',
    }),
  );
  const resumed = await joined;
  if (resumed.seat !== 'player1' || resumed.mode !== 'lobby') {
    throw new Error('Старый токен не восстановил лобби');
  }
  socket.close();
  await shutdown();

  const inspect = new RoomStore(storePath);
  const raw = inspect.read('LEGX');
  inspect.close();
  if (!raw) throw new Error('LEGX исчезла из SQLite');
  if (raw.includes('legacy-token')) {
    throw new Error('Legacy-токен остался в базе в открытом виде');
  }
  if (!/"version":2/.test(raw)) {
    throw new Error('Legacy-комната не пересохранена в версии 2');
  }
} finally {
  socket?.close();
  await shutdown();
  cleanup();
}

console.log('network-storage-smoke: ok');
