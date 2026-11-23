/**
 * Сетевой каркас: хост загружает готовую партию, гость получает снимок,
 * приватные руки скрыты, команды принимаются только в своё окно.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { useGameStore } from '../src/store/gameStore';
import { attachNetworkServer } from '../server/network/ws';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkServerMessage,
} from '../src/network/protocol';
import { serializeState } from '../src/network/snapshot';
import { applySnapshotPatch } from '../src/network/snapshotPatch';
import type {
  GodCardInput,
  RosterUnitInput,
} from '../src/types/game';

const unit = (id: string, player: 'player1' | 'player2'): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 8,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 0, agility: 0 },
  attackTiles: [],
  points: 50,
});

const card = (slug: string, name: string): GodCardInput => ({
  slug,
  name,
  faithCost: 0,
  domains: ['torgvar'],
  tags: [],
  conditionText: '',
  effectText: '',
  imageUrl: null,
});

useGameStore.getState().startGameWithRosters(
  [unit('p1-unit', 'player1')],
  [unit('p2-unit', 'player2')],
  { scenario: 'meetingEngagement', hazard: 'none' },
);
const base = useGameStore.getState();
const p1 = base.units.find(item => item.player === 'player1')!;
const p2 = base.units.find(item => item.player === 'player2')!;
const plain = base.grid.filter(hex => !base.terrain.has(`${hex.q},${hex.r}`));
useGameStore.setState({
  ...base,
  units: [
    { ...p1, deployed: true, reserve: false, position: plain[0]! },
    { ...p2, deployed: true, reserve: false, position: plain[1]! },
  ],
  setupStage: 'complete',
  phase: 'activation',
  turn: 1,
  currentPlayer: 'player1',
  activeUnitId: null,
  activation: null,
  matchFinished: false,
  godHand: {
    player1: [card('healing', 'Исцеление')],
    player2: [card('lightning', 'Молния')],
  },
  godDeck: { player1: [], player2: [] },
  godDiscard: { player1: [], player2: [] },
  godStack: [],
  godPriority: null,
  pendingGodCard: null,
  pendingGodCardPlayer: null,
  resolvingGodCardPlayer: null,
  selectionStack: [],
  pendingStep11: null,
  pendingAttack: null,
  pendingAttackStage: null,
  logs: [],
});
const snapshot = serializeState(
  useGameStore.getState() as unknown as Record<string, unknown>,
);

const httpServer = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('network-test');
});
const attached = attachNetworkServer(httpServer, {
  urls: () => ['http://127.0.0.1:test'],
});
await new Promise<void>(resolve => {
  httpServer.listen(0, '127.0.0.1', resolve);
});
const port = (httpServer.address() as AddressInfo).port;

class TestClient {
  readonly ws: WebSocket;
  private readonly inbox: NetworkServerMessage[] = [];
  private readonly waiters: Array<{
    type: NetworkServerMessage['type'];
    resolve: (message: NetworkServerMessage) => void;
  }> = [];

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', raw => {
      const message = JSON.parse(raw.toString()) as NetworkServerMessage;
      const index = this.waiters.findIndex(item => item.type === message.type);
      if (index >= 0) {
        const [waiter] = this.waiters.splice(index, 1);
        waiter!.resolve(message);
        return;
      }
      this.inbox.push(message);
    });
  }

  send(message: unknown): void {
    this.ws.send(JSON.stringify(message));
  }

  async waitFor<T extends NetworkServerMessage['type']>(
    type: T,
    timeout = 3000,
  ): Promise<Extract<NetworkServerMessage, { type: T }>> {
    const queued = this.inbox.findIndex(message => message.type === type);
    if (queued >= 0) {
      const [message] = this.inbox.splice(queued, 1);
      return message as Extract<NetworkServerMessage, { type: T }>;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Не дождались сообщения ${type}`));
      }, timeout);
      this.waiters.push({
        type,
        resolve: message => {
          clearTimeout(timer);
          resolve(message as Extract<NetworkServerMessage, { type: T }>);
        },
      });
    });
  }

  close(): void {
    this.ws.close();
  }
}

const openClient = async (): Promise<TestClient> => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return new TestClient(ws);
};

try {
  const host = await openClient();
  host.send({
    type: 'host',
    protocol: NETWORK_PROTOCOL_VERSION,
    state: snapshot,
  });
  const hostJoined = await host.waitFor('joined');
  if (hostJoined.seat !== 'player1') {
    throw new Error(`Хост получил сторону ${hostJoined.seat}`);
  }
  if (!hostJoined.roomCode || hostJoined.roomCode.length < 4) {
    throw new Error('Комната не выдала код');
  }
  if (
    (hostJoined.snapshot.state.godHand as Record<string, unknown[]>)
      .player2.length !== 0
  ) {
    throw new Error('Хост увидел руку противника');
  }
  if (
    (hostJoined.snapshot.state.godHand as Record<string, unknown[]>)
      .player1.length !== 1
  ) {
    throw new Error('Хост потерял свою руку');
  }

  const guest = await openClient();
  guest.send({
    type: 'join',
    protocol: NETWORK_PROTOCOL_VERSION,
    roomCode: hostJoined.roomCode,
  });
  const guestJoined = await guest.waitFor('joined');
  if (guestJoined.seat !== 'player2') {
    throw new Error(`Гость получил сторону ${guestJoined.seat}`);
  }
  if (
    (guestJoined.snapshot.state.godHand as Record<string, unknown[]>)
      .player1.length !== 0
  ) {
    throw new Error('Гость увидел руку противника');
  }
  if (
    (guestJoined.snapshot.state.godHand as Record<string, unknown[]>)
      .player2.length !== 1
  ) {
    throw new Error('Гость потерял свою руку');
  }

  // Настройка своей стороны разрешена и меняет авторитетное состояние.
  guest.send({
    type: 'command',
    protocol: NETWORK_PROTOCOL_VERSION,
    seq: 1,
    action: 'setFreeAttackPolicy',
    args: ['player2', 'allow'],
  });
  const guestResult = await guest.waitFor('commandResult');
  if (!guestResult.ok) {
    throw new Error(`Настройка гостя отклонена: ${guestResult.error ?? ''}`);
  }
  const guestDelta = await guest.waitFor('snapshotDelta');
  if (guestDelta.baseRevision !== guestJoined.snapshot.revision) {
    throw new Error(
      `Дельта гостя опирается на ${guestDelta.baseRevision}, ожидали ${guestJoined.snapshot.revision}`,
    );
  }
  const guestState = applySnapshotPatch(
    JSON.parse(JSON.stringify(guestJoined.snapshot.state)) as Record<string, unknown>,
    guestDelta.patch,
  );
  if (!guestState) throw new Error('Дельта гостя не применилась');
  if (
    (guestState.freeAttackPolicy as Record<string, string>).player2 !== 'allow'
  ) {
    throw new Error('Дельта не отразила настройку гостя');
  }

  // Гость не может завершить Активацию в окне хоста.
  guest.send({
    type: 'command',
    protocol: NETWORK_PROTOCOL_VERSION,
    seq: 2,
    action: 'finishActivation',
    args: [],
  });
  const rejected = await guest.waitFor('commandResult');
  if (rejected.ok) {
    throw new Error('Чужая команда завершения Активации не отклонена');
  }

  const info = attached.room.info();
  if (!info.hosted || info.roomCode !== hostJoined.roomCode) {
    throw new Error('Информация комнаты не совпадает');
  }
  if (info.seats.player1 !== true || info.seats.player2 !== true) {
    throw new Error('Комната не видит обоих игроков');
  }

  guest.close();
  host.close();
} finally {
  attached.close();
  await new Promise<void>(resolve => httpServer.close(() => resolve()));
}

console.log('network-room-smoke: ok');
