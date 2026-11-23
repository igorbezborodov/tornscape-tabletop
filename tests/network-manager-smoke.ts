/**
 * Менеджер нескольких комнат: каждая комната запускается отдельным
 * процессом со своим useGameStore, а основной сервер проксирует WS.
 */
import { createServer } from 'node:http';
import { rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import WebSocket from 'ws';
import { attachRoomManager } from '../server/network/manager';
import { RoomStore } from '../server/network/roomStore';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkServerMessage,
} from '../src/network/protocol';

const roomsDir = path.resolve('tmp', 'network-manager-rooms');
const storePath = `${roomsDir}.sqlite`;
const removeStore = () => {
  rmSync(roomsDir, { recursive: true, force: true });
  for (const file of [storePath, `${storePath}-wal`, `${storePath}-shm`]) {
    rmSync(file, { force: true, maxRetries: 10, retryDelay: 100 });
  }
};
removeStore();

type Client = {
  ws: WebSocket;
  waitFor: <T extends NetworkServerMessage['type']>(
    type: T,
  ) => Promise<Extract<NetworkServerMessage, { type: T }>>;
};

const open = async (port: number): Promise<Client> => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const inbox: NetworkServerMessage[] = [];
  const waiters: Array<{
    type: string;
    resolve: (message: NetworkServerMessage) => void;
  }> = [];
  ws.on('message', raw => {
    const message = JSON.parse(raw.toString()) as NetworkServerMessage;
    const index = waiters.findIndex(item => item.type === message.type);
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1);
      waiter!.resolve(message);
      return;
    }
    inbox.push(message);
  });
  const waitFor = async <T extends NetworkServerMessage['type']>(
    type: T,
  ): Promise<Extract<NetworkServerMessage, { type: T }>> => {
    const index = inbox.findIndex(item => item.type === type);
    if (index >= 0) {
      return inbox.splice(index, 1)[0] as Extract<
        NetworkServerMessage,
        { type: T }
      >;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Не дождались ${type}`)),
        15_000,
      );
      waiters.push({
        type,
        resolve: message => {
          clearTimeout(timer);
          resolve(message as Extract<NetworkServerMessage, { type: T }>);
        },
      });
    });
  };
  return { ws, waitFor };
};

const httpServer = createServer((_req, res) => res.end('ok'));
const manager = attachRoomManager(httpServer, {
  urls: () => ['http://127.0.0.1:test'],
  roomsDir,
  password: 'secret',
});
await new Promise<void>(resolve =>
  httpServer.listen(0, '127.0.0.1', resolve),
);
const port = (httpServer.address() as AddressInfo).port;
let bad: Client | null = null;
let a: Client | null = null;
let auto: Client | null = null;
let b: Client | null = null;
let c: Client | null = null;
try {
  bad = await open(port);
  bad.ws.send(
    JSON.stringify({
      type: 'createLobby',
      protocol: NETWORK_PROTOCOL_VERSION,
      scenario: 'meetingEngagement',
      hazard: 'none',
      formatPoints: 200,
    }),
  );
  const denied = await bad.waitFor('error');
  if (denied.code !== 'unauthorized') {
    throw new Error(`Комната без пароля не отклонена: ${denied.code}`);
  }
  bad.ws.close();
  a = await open(port);
  a.ws.send(
    JSON.stringify({
      type: 'createLobby',
      protocol: NETWORK_PROTOCOL_VERSION,
      scenario: 'meetingEngagement',
      hazard: 'none',
      formatPoints: 200,
      password: 'secret',
    }),
  );
  const first = await a.waitFor('joined');
  if (first.mode !== 'lobby' || !first.lobby) {
    throw new Error('Первая комната не создалась');
  }

  // Гость без кода комнаты: когда партия одна, менеджер ведёт в неё.
  auto = await open(port);
  auto.ws.send(
    JSON.stringify({
      type: 'join',
      protocol: NETWORK_PROTOCOL_VERSION,
      password: 'secret',
    }),
  );
  const autoJoined = await auto.waitFor('joined');
  if (
    autoJoined.roomCode !== first.roomCode ||
    autoJoined.seat !== 'player2'
  ) {
    throw new Error(
      `Вход без кода попал не туда: ${autoJoined.roomCode}/${autoJoined.seat}`,
    );
  }
  auto.ws.close();
  await new Promise(resolve => setTimeout(resolve, 200));

  b = await open(port);
  b.ws.send(
    JSON.stringify({
      type: 'createLobby',
      protocol: NETWORK_PROTOCOL_VERSION,
      scenario: 'meetingEngagement',
      hazard: 'none',
      formatPoints: 200,
      password: 'secret',
    }),
  );
  const second = await b.waitFor('joined');
  if (second.mode !== 'lobby' || !second.lobby) {
    throw new Error('Вторая комната не создалась');
  }
  if (first.roomCode === second.roomCode) {
    throw new Error('Две комнаты получили один код');
  }

  c = await open(port);
  c.ws.send(
    JSON.stringify({
      type: 'join',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: first.roomCode,
      password: 'secret',
    }),
  );
  const joined = await c.waitFor('joined');
  if (joined.seat !== 'player2' || joined.roomCode !== first.roomCode) {
    throw new Error('Гость попал не в ту комнату');
  }
  await c.waitFor('lobby');

  if (!manager.info().hosted) {
    throw new Error('Менеджер не видит активные комнаты');
  }
  const saved = manager.savedRooms();
  if (!saved.includes(first.roomCode) || !saved.includes(second.roomCode)) {
    throw new Error(`Сохранённые комнаты не найдены: ${saved.join(', ')}`);
  }
  const listed = manager.info().rooms ?? [];
  if (!listed.includes(first.roomCode) || !listed.includes(second.roomCode)) {
    throw new Error(`Список комнат не совпадает: ${listed.join(', ')}`);
  }
  const inspect = new RoomStore(storePath);
  const storedCodes = inspect.codes();
  inspect.close();
  if (
    !storedCodes.includes(first.roomCode) ||
    !storedCodes.includes(second.roomCode)
  ) {
    throw new Error(`SQLite не содержит комнаты: ${storedCodes.join(', ')}`);
  }
  console.log(
    `network-manager-smoke: комнаты ${first.roomCode} и ${second.roomCode}`,
  );
} finally {
  bad?.ws.close();
  a?.ws.close();
  auto?.ws.close();
  b?.ws.close();
  c?.ws.close();
  manager.close();
  await new Promise<void>(resolve => httpServer.close(() => resolve()));
  await new Promise(resolve => setTimeout(resolve, 300));
  removeStore();
}
