/**
 * Комната переживает перезапуск сервера: снимок и токены пишутся в SQLite,
 * затем хост восстанавливает свою сторону и продолжает партию. Сырой токен
 * в базе не хранится — только его SHA-256.
 */
import { createServer } from 'node:http';
import { rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import WebSocket from 'ws';
import { useGameStore } from '../src/store/gameStore';
import { RoomStore } from '../server/network/roomStore';
import { attachNetworkServer } from '../server/network/ws';
import {
  NETWORK_PROTOCOL_VERSION,
  type NetworkServerMessage,
} from '../src/network/protocol';
import { serializeState } from '../src/network/snapshot';
import { applySnapshotPatch } from '../src/network/snapshotPatch';
import type { RosterUnitInput } from '../src/types/game';

const persistPath = path.resolve('tmp', 'network-room-persistence-test.sqlite');
const removeStore = () => {
  rmSync(persistPath, { force: true });
  rmSync(`${persistPath}-wal`, { force: true });
  rmSync(`${persistPath}-shm`, { force: true });
};
removeStore();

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
  godHand: { player1: [], player2: [] },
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
const hostState = serializeState(
  useGameStore.getState() as unknown as Record<string, unknown>,
);

type TestClient = {
  ws: WebSocket;
  waitFor: <T extends NetworkServerMessage['type']>(
    type: T,
  ) => Promise<Extract<NetworkServerMessage, { type: T }>>;
};

const openClient = async (port: number): Promise<TestClient> => {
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
    const queued = inbox.findIndex(item => item.type === type);
    if (queued >= 0) {
      return inbox.splice(queued, 1)[0] as Extract<
        NetworkServerMessage,
        { type: T }
      >;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Не дождались ${type}`)),
        3000,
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

const startServer = async (roomCode?: string) => {
  const httpServer = createServer((_req, res) => res.end('ok'));
  const attached = attachNetworkServer(httpServer, {
    urls: () => ['http://127.0.0.1:test'],
    storePath: persistPath,
    roomCode,
  });
  await new Promise<void>(resolve => {
    httpServer.listen(0, '127.0.0.1', resolve);
  });
  const port = (httpServer.address() as AddressInfo).port;
  return { httpServer, attached, port };
};

let first: Awaited<ReturnType<typeof startServer>> | null = null;
let second: Awaited<ReturnType<typeof startServer>> | null = null;
try {
  first = await startServer();
  const host = await openClient(first.port);
  host.ws.send(
    JSON.stringify({
      type: 'host',
      protocol: NETWORK_PROTOCOL_VERSION,
      state: hostState,
    }),
  );
  const joined = await host.waitFor('joined');
  if (joined.seat !== 'player1') throw new Error('Хост не за player1');
  host.ws.send(
    JSON.stringify({
      type: 'command',
      protocol: NETWORK_PROTOCOL_VERSION,
      seq: 1,
      action: 'setFreeAttackPolicy',
      args: ['player1', 'allow'],
    }),
  );
  const result = await host.waitFor('commandResult');
  if (!result.ok) throw new Error('Команда не применилась');
  if (!joined.snapshot) throw new Error('Нет стартового снимка');
  const delta = await host.waitFor('snapshotDelta');
  if (delta.baseRevision !== joined.snapshot.revision) {
    throw new Error(
      `Дельта опирается на ревизию ${delta.baseRevision}, ожидали ${joined.snapshot.revision}`,
    );
  }
  if (delta.revision <= delta.baseRevision) {
    throw new Error('Дельта не увеличила ревизию');
  }
  const patched = applySnapshotPatch(
    JSON.parse(JSON.stringify(joined.snapshot.state)) as Record<string, unknown>,
    delta.patch,
  );
  if (!patched) throw new Error('Патч дельты не применился');
  const patchedPolicy = (
    patched.freeAttackPolicy as Record<string, string> | undefined
  )?.player1;
  if (patchedPolicy !== 'allow') {
    throw new Error(`Дельта не содержит новую политику: ${patchedPolicy}`);
  }
  // Клиент может потерять базу дельты и попросить полный снимок.
  host.ws.send(
    JSON.stringify({
      type: 'resync',
      protocol: NETWORK_PROTOCOL_VERSION,
    }),
  );
  const resynced = await host.waitFor('snapshot');
  if (resynced.snapshot.revision !== delta.revision) {
    throw new Error(
      `Ресинхронизация вернула ревизию ${resynced.snapshot.revision}, ожидали ${delta.revision}`,
    );
  }
  host.ws.close();
  first.attached.close();
  await new Promise<void>(resolve => first!.httpServer.close(() => resolve()));

  const inspect = new RoomStore(persistPath);
  const raw = inspect.read(joined.roomCode);
  inspect.close();
  if (!raw) throw new Error('Комната не попала в SQLite');
  if (raw.includes(joined.token)) {
    throw new Error('Сырой токен сохранён в базе');
  }
  const stored = JSON.parse(raw) as {
    version?: number;
    tokens?: Array<[string, string]>;
  };
  if (stored.version !== 2) {
    throw new Error(`Неверная версия сохранения: ${stored.version}`);
  }
  const storedToken = stored.tokens?.[0]?.[0];
  if (!storedToken || !/^[0-9a-f]{64}$/.test(storedToken)) {
    throw new Error('В базе нет SHA-256 токена');
  }

  second = await startServer(joined.roomCode);
  if (!second.attached.room.info().hosted) {
    throw new Error('Комната не восстановилась как hosted');
  }
  if (second.attached.room.info().roomCode !== joined.roomCode) {
    throw new Error('Код комнаты изменился после перезапуска');
  }
  const resumed = await openClient(second.port);
  resumed.ws.send(
    JSON.stringify({
      type: 'resume',
      protocol: NETWORK_PROTOCOL_VERSION,
      roomCode: joined.roomCode,
      token: joined.token,
    }),
  );
  const resumedJoined = await resumed.waitFor('joined');
  if (resumedJoined.seat !== 'player1') {
    throw new Error('Хост не восстановил сторону');
  }
  const policy = (
    resumedJoined.snapshot.state.freeAttackPolicy as Record<string, string>
  ).player1;
  if (policy !== 'allow') {
    throw new Error(`Состояние не восстановилось: freeAttackPolicy=${policy}`);
  }
  resumed.ws.close();
} finally {
  first?.attached.close();
  second?.attached.close();
  if (first) {
    await new Promise<void>(resolve => first!.httpServer.close(() => resolve()));
  }
  if (second) {
    await new Promise<void>(resolve =>
      second!.httpServer.close(() => resolve()),
    );
  }
  removeStore();
}

console.log('network-persistence-smoke: ok');
