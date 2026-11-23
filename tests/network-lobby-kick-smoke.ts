/**
 * Лобби: имена игроков и исключение гостя хостом. После кика токен гостя
 * отзывается, а его место может занять новый игрок.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { attachNetworkServer } from '../server/network/ws';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkServerMessage,
} from '../src/network/protocol';

type Client = {
  ws: WebSocket;
  waitFor: <T extends NetworkServerMessage['type']>(
    type: T,
  ) => Promise<Extract<NetworkServerMessage, { type: T }>>;
  waitLobby: (
    predicate: (
      lobby: NonNullable<
        Extract<NetworkServerMessage, { type: 'lobby' }>['lobby']
      >,
    ) => boolean,
  ) => Promise<Extract<NetworkServerMessage, { type: 'lobby' }>>;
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
        4000,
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
  const waitLobby = async (
    predicate: (
      lobby: NonNullable<
        Extract<NetworkServerMessage, { type: 'lobby' }>['lobby']
      >,
    ) => boolean,
  ) => {
    for (let index = 0; index < 10; index += 1) {
      const message = await waitFor('lobby');
      if (predicate(message.lobby)) return message;
    }
    throw new Error('Не дождались нужного лобби');
  };
  return { ws, waitFor, waitLobby };
};

const httpServer = createServer((_req, res) => res.end('ok'));
const attached = attachNetworkServer(httpServer, {
  urls: () => ['http://127.0.0.1:test'],
});
await new Promise<void>(resolve =>
  httpServer.listen(0, '127.0.0.1', resolve),
);
const port = (httpServer.address() as AddressInfo).port;

let host: Client | null = null;
let guest: Client | null = null;
let newcomer: Client | null = null;
try {
  host = await open(port);
  host.ws.send(
    JSON.stringify({
      type: 'createLobby',
      protocol: NETWORK_PROTOCOL_VERSION,
      scenario: 'meetingEngagement',
      hazard: 'none',
      formatPoints: 200,
      name: 'Хост',
    }),
  );
  const hostJoined = await host.waitFor('joined');
  if (hostJoined.lobby?.seats.player1.name !== 'Хост') {
    throw new Error('Имя хоста не сохранилось');
  }

  guest = await open(port);
  guest.ws.send(
    JSON.stringify({
      type: 'join',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: hostJoined.roomCode,
      name: 'Гость',
    }),
  );
  const guestJoined = await guest.waitFor('joined');
  const withGuest = await host.waitLobby(
    lobby => lobby.seats.player2.name === 'Гость',
  );
  if (!withGuest.lobby.seats.player2.connected) {
    throw new Error('Гость не отмечен подключённым');
  }

  const guestClosed = new Promise<void>(resolve => {
    guest!.ws.once('close', () => resolve());
  });
  host.ws.send(
    JSON.stringify({
      type: 'kick',
      protocol: NETWORK_PROTOCOL_VERSION,
      seat: 'player2',
    }),
  );
  await guestClosed;
  const afterKick = await host.waitLobby(
    lobby => !lobby.seats.player2.connected,
  );
  if (afterKick.lobby.seats.player2.ready) {
    throw new Error('После кика место гостя осталось готовым');
  }

  const oldToken = guestJoined.token;
  guest = await open(port);
  guest.ws.send(
    JSON.stringify({
      type: 'resume',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: hostJoined.roomCode,
      token: oldToken,
    }),
  );
  const rejected = await guest.waitFor('error');
  if (rejected.code !== 'bad-token') {
    throw new Error(`Старый токен не отозван: ${rejected.code}`);
  }
  guest.ws.close();

  newcomer = await open(port);
  newcomer.ws.send(
    JSON.stringify({
      type: 'join',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: hostJoined.roomCode,
      name: 'Новый гость',
    }),
  );
  const newcomerJoined = await newcomer.waitFor('joined');
  if (newcomerJoined.seat !== 'player2') {
    throw new Error('Новый игрок не занял место гостя');
  }
  await host.waitLobby(lobby => lobby.seats.player2.name === 'Новый гость');
  console.log('network-lobby-kick-smoke: ok');
} finally {
  host?.ws.close();
  guest?.ws.close();
  newcomer?.ws.close();
  attached.close();
  await new Promise<void>(resolve => httpServer.close(() => resolve()));
}
