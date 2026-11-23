/**
 * Лобби: каждый игрок собирает свой ростер, сервер скрывает полный ростер
 * соперника и начинает партию только после готовности обоих.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { rmSync } from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { attachNetworkServer } from '../server/network/ws';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkServerMessage,
} from '../src/network/protocol';
import {
  createEmptySelection,
  SPELLS_PER_ROSTER,
  type RosterSelection,
} from '../src/lib/rosterRules';

const persistPath = path.resolve('tmp', 'network-lobby-test.sqlite');
const removeStore = () => {
  rmSync(persistPath, { force: true });
  rmSync(`${persistPath}-wal`, { force: true });
  rmSync(`${persistPath}-shm`, { force: true });
};
removeStore();

const roster = (
  tag: string,
  formatPoints = 200,
  points = 50,
): RosterSelection => {
  const selection = createEmptySelection(formatPoints);
  selection.domainSlug = 'torgvar';
  selection.domainName = 'Торгвар';
  selection.factionSlug = `faction-${tag}`;
  selection.factionName = `Фракция ${tag}`;
  selection.heroSlug = `hero-${tag}`;
  selection.heroName = `Лидер ${tag}`;
  selection.heroPoints = points;
  selection.units = [
    {
      optionId: `unit-option-${tag}`,
      unitId: `unit-${tag}`,
      slug: `unit-${tag}`,
      name: `Отряд ${tag}`,
      points,
      limit: 4,
      weight: 0,
      uniqKey: null,
      imageUrl: null,
      cardImageUrl: null,
      cardBackImageUrl: null,
      requires: [],
      quantity: 1,
      abilities: [],
      keywords: [],
      faith: [],
    },
  ];
  selection.spells = [
    {
      optionId: `spell-option-${tag}`,
      spellId: `spell-${tag}`,
      slug: `spell-${tag}`,
      name: `Карта ${tag}`,
      limit: SPELLS_PER_ROSTER,
      weight: 0,
      domainSlug: 'torgvar',
      imageUrl: null,
      faithCost: 0,
      tags: [],
      conditionText: '',
      effectText: '',
      quantity: SPELLS_PER_ROSTER,
    },
  ];
  return selection;
};

type LobbyMessage = Extract<NetworkServerMessage, { type: 'lobby' }>;

type Client = {
  ws: WebSocket;
  waitFor: <T extends NetworkServerMessage['type']>(
    type: T,
  ) => Promise<Extract<NetworkServerMessage, { type: T }>>;
  waitLobby: (
    predicate: (lobby: LobbyMessage['lobby']) => boolean,
  ) => Promise<LobbyMessage>;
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
    predicate: (lobby: NonNullable<Extract<NetworkServerMessage, { type: 'lobby' }>['lobby']>) => boolean,
  ) => {
    for (let index = 0; index < 10; index += 1) {
      const message = await waitFor('lobby');
      if (predicate(message.lobby)) return message;
    }
    throw new Error('Не дождались нужного состояния лобби');
  };
  return { ws, waitFor, waitLobby };
};

const httpServer = createServer((_req, res) => res.end('ok'));
const attached = attachNetworkServer(httpServer, {
  urls: () => ['http://127.0.0.1:test'],
  storePath: persistPath,
});
await new Promise<void>(resolve =>
  httpServer.listen(0, '127.0.0.1', resolve),
);
const port = (httpServer.address() as AddressInfo).port;

let host: Client | null = null;
let guest: Client | null = null;
try {
  host = await open(port);
  host.ws.send(
    JSON.stringify({
      type: 'createLobby',
      protocol: NETWORK_PROTOCOL_VERSION,
      scenario: 'meetingEngagement',
      hazard: 'none',
      formatPoints: 300,
    }),
  );
  host.ws.send(
    JSON.stringify({
      type: 'lobbyOptions',
      protocol: NETWORK_PROTOCOL_VERSION,
      hazard: 'flame',
      formatPoints: 300,
    }),
  );
  await host.waitLobby(
    lobby => lobby.formatPoints === 300 && lobby.hazard === 'flame',
  );
  const hostJoined = await host.waitFor('joined');
  if (hostJoined.mode !== 'lobby' || !hostJoined.lobby) {
    throw new Error('Хост не попал в лобби');
  }
  if (hostJoined.lobby.seats.player1.ready) {
    throw new Error('Хост не должен быть готов до отправки ростера');
  }

  guest = await open(port);
  guest.ws.send(
    JSON.stringify({
      type: 'join',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: hostJoined.roomCode,
    }),
  );
  const guestJoined = await guest.waitFor('joined');
  if (guestJoined.mode !== 'lobby' || guestJoined.seat !== 'player2') {
    throw new Error('Гость не попал в своё место лобби');
  }

  // Пустой ростер не принимается.
  guest.ws.send(
    JSON.stringify({
      type: 'readyRoster',
      protocol: NETWORK_PROTOCOL_VERSION,
      roster: createEmptySelection(300),
    }),
  );
  const error = await guest.waitFor('error');
  if (error.code !== 'bad-action') {
    throw new Error(`Пустой ростер принят или неверный код: ${error.code}`);
  }

  host.ws.send(
    JSON.stringify({
      type: 'readyRoster',
      protocol: NETWORK_PROTOCOL_VERSION,
      roster: roster('host', 300),
    }),
  );
  const hostLobby = await host.waitLobby(
    lobby => lobby.seats.player1.ready && !lobby.seats.player2.ready,
  );
  if (!hostLobby.lobby.seats.player1.ready) {
    throw new Error('Хост не отмечен готовым');
  }
  if (hostLobby.lobby.seats.player2.ready) {
    throw new Error('Гость отмечен готовым раньше времени');
  }
  if (
    hostLobby.lobby.ownRoster?.heroName !== 'Лидер host' ||
    hostLobby.lobby.ownRoster?.units[0]?.name !== 'Отряд host'
  ) {
    throw new Error('Хост не получил свой полный ростер');
  }
  if (
    JSON.stringify(hostLobby.lobby).includes('Отряд guest') ||
    JSON.stringify(hostLobby.lobby).includes('hero-guest')
  ) {
    throw new Error('Хост увидел полный ростер гостя');
  }

  host.ws.send(
    JSON.stringify({
      type: 'unready',
      protocol: NETWORK_PROTOCOL_VERSION,
    }),
  );
  await host.waitLobby(lobby => !lobby.seats.player1.ready);
  host.ws.send(
    JSON.stringify({
      type: 'readyRoster',
      protocol: NETWORK_PROTOCOL_VERSION,
      roster: roster('host', 300),
    }),
  );
  await host.waitLobby(lobby => lobby.seats.player1.ready);

  guest.ws.send(
    JSON.stringify({
      type: 'readyRoster',
      protocol: NETWORK_PROTOCOL_VERSION,
      roster: roster('guest', 300),
    }),
  );
  const guestLobby = await guest.waitLobby(
    lobby => lobby.seats.player2.ready,
  );
  if (!guestLobby.lobby.seats.player2.ready) {
    throw new Error('Гость не отмечен готовым');
  }

  // После готовности обоих сервер должен начать партию.
  const hostStarted = await host.waitFor('snapshot');
  const guestStarted = await guest.waitFor('snapshot');
  if (!hostStarted.snapshot.state.units || !guestStarted.snapshot.state.units) {
    throw new Error('Снимок после старта пуст');
  }
  const startedNames = (
    hostStarted.snapshot.state.units as Array<{ name?: string }>
  ).map(unit => unit.name);
  for (const name of ['Лидер host', 'Отряд host', 'Лидер guest', 'Отряд guest']) {
    if (!startedNames.includes(name)) {
      throw new Error(`В партию не попал ${name}`);
    }
  }
  if (hostStarted.snapshot.state.setupStage === 'complete') {
    throw new Error('Лобби не должно сразу завершать расстановку');
  }

  // Строгая проверка аргументов команды.
  host.ws.send(
    JSON.stringify({
      type: 'command',
      protocol: NETWORK_PROTOCOL_VERSION,
      seq: 1,
      action: 'setFreeAttackPolicy',
      args: ['player1', 'evil'],
    }),
  );
  const invalid = await host.waitFor('commandResult');
  if (invalid.ok) throw new Error('Неверные аргументы команды приняты');

  if (!attached.room.info().hosted) {
    throw new Error('Комната потеряла hosted после старта');
  }
} finally {
  host?.ws.close();
  guest?.ws.close();
  attached.close();
  await new Promise<void>(resolve => httpServer.close(() => resolve()));
  removeStore();
}

console.log('network-lobby-smoke: ok');
