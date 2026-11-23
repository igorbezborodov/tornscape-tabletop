/**
 * Полный сетевой матч через WebSocket: лобби → два ростера → старт →
 * команды подготовки → активации → бой → конец партии. Команды выбирает
 * эвристическая политика и отправляет их как AgentCommand, сервер проверяет
 * их по legalCommandsFor.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { rmSync } from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import { legalCommandsFor } from '../src/agent/legal';
import { observationFor } from '../src/agent/observation';
import { createHeuristicPolicy } from '../src/agent/policy/heuristic';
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
import type { AgentCommand } from '../src/agent/types';

const persistPath = path.resolve('tmp', 'network-match-test.sqlite');
const removeStore = () => {
  rmSync(persistPath, { force: true });
  rmSync(`${persistPath}-wal`, { force: true });
  rmSync(`${persistPath}-shm`, { force: true });
};
removeStore();

const roster = (tag: string): RosterSelection => {
  const selection = createEmptySelection(200);
  selection.domainSlug = 'torgvar';
  selection.domainName = 'Торгвар';
  selection.factionSlug = `faction-${tag}`;
  selection.factionName = `Фракция ${tag}`;
  selection.heroSlug = `hero-${tag}`;
  selection.heroName = `Лидер ${tag}`;
  selection.heroPoints = 80;
  selection.units = [
    {
      optionId: `unit-option-${tag}`,
      unitId: `unit-${tag}`,
      slug: `unit-${tag}`,
      name: `Отряд ${tag}`,
      points: 80,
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

class Client {
  readonly ws: WebSocket;
  private readonly inbox: NetworkServerMessage[] = [];
  private readonly waiters: Array<{
    type: string;
    resolve: (message: NetworkServerMessage) => void;
  }> = [];

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', raw => {
      const message = JSON.parse(raw.toString()) as NetworkServerMessage;
      if (message.type === 'snapshot') {
        // Снимки не нужны драйверу: состояние читается из серверного стора.
        const index = this.waiters.findIndex(item => item.type === 'snapshot');
        if (index >= 0) {
          const [waiter] = this.waiters.splice(index, 1);
          waiter!.resolve(message);
        }
        return;
      }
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
    timeout = 5000,
  ): Promise<Extract<NetworkServerMessage, { type: T }>> {
    const index = this.inbox.findIndex(item => item.type === type);
    if (index >= 0) {
      return this.inbox.splice(index, 1)[0] as Extract<
        NetworkServerMessage,
        { type: T }
      >;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Не дождались ${type}`)),
        timeout,
      );
      this.waiters.push({
        type,
        resolve: message => {
          clearTimeout(timer);
          resolve(message as Extract<NetworkServerMessage, { type: T }>);
        },
      });
    });
  }

  async waitLobby(
    predicate: (lobby: LobbyMessage['lobby']) => boolean,
  ): Promise<LobbyMessage> {
    for (let index = 0; index < 20; index += 1) {
      const message = await this.waitFor('lobby');
      if (predicate(message.lobby)) return message;
    }
    throw new Error('Не дождались нужного лобби');
  }
}

const open = async (port: number): Promise<Client> => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return new Client(ws);
};

const sameCommand = (left: AgentCommand, right: AgentCommand): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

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
  host.send({
    type: 'createLobby',
    protocol: NETWORK_PROTOCOL_VERSION,
    scenario: 'meetingEngagement',
    hazard: 'none',
    formatPoints: 200,
  });
  const hostJoined = await host.waitFor('joined');
  if (!hostJoined.lobby) throw new Error('Нет лобби у хоста');

  guest = await open(port);
  guest.send({
    type: 'join',
    protocol: NETWORK_PROTOCOL_VERSION,
    roomCode: hostJoined.roomCode,
  });
  await guest.waitFor('joined');

  host.send({
    type: 'readyRoster',
    protocol: NETWORK_PROTOCOL_VERSION,
    roster: roster('host'),
  });
  await host.waitLobby(lobby => lobby.seats.player1.ready);
  guest.send({
    type: 'readyRoster',
    protocol: NETWORK_PROTOCOL_VERSION,
    roster: roster('guest'),
  });
  await host.waitLobby(lobby => lobby.started);

  const policies = {
    player1: createHeuristicPolicy(11, undefined, 'normal', 'balanced'),
    player2: createHeuristicPolicy(22, undefined, 'normal', 'balanced'),
  } as const;
  const seats = { player1: host, player2: guest };
  const counters = { player1: 0, player2: 0 };
  let steps = 0;
  let maxTurn = 0;

  const triedByPrompt = new Map<string, Set<string>>();
  while (steps < 3000) {
    const state = useGameStore.getState();
    maxTurn = Math.max(maxTurn, state.turn);
    if (state.matchFinished) break;
    const prompt = promptFor(state);
    if (!prompt) {
      throw new Error(
        `Нет окна ввода: ход ${state.turn}, фаза ${state.phase}, setup ${state.setupStage}, matchFinished=${state.matchFinished}`,
      );
    }
    const tried = triedByPrompt.get(prompt.id) ?? new Set<string>();
    triedByPrompt.set(prompt.id, tried);
    const commands = legalCommandsFor(state, prompt.player).filter(
      command => !tried.has(JSON.stringify(command)),
    );
    if (commands.length === 0) {
      throw new Error(
        `Нет новых законных команд: ${prompt.kind} (${prompt.player}), ход ${state.turn}, фаза ${state.phase}\n` +
          `Промпт: ${JSON.stringify(prompt)}`,
      );
    }
    const policy = policies[prompt.player];
    const decision = policy({
      state,
      observation: observationFor(state, prompt.player),
      prompt,
      commands,
    });
    const command = decision?.command ?? commands[0]!;
    if (!commands.some(candidate => sameCommand(candidate, command))) {
      throw new Error('Политика выбрала команду вне легального списка');
    }
    const client = seats[prompt.player];
    counters[prompt.player] += 1;
    client.send({
      type: 'agentCommand',
      protocol: NETWORK_PROTOCOL_VERSION,
      seq: counters[prompt.player],
      command,
    });
    const result = await client.waitFor('commandResult');
    steps += 1;
    if (result.ok) continue;
    // Некоторые действия (например, Шаг с провокацией Свободных Атак)
    // меняют состояние, но возвращают false. Если окно уже другое —
    // продолжаем; если то же — пробуем другой легальный вариант.
    const after = useGameStore.getState();
    if (after.matchFinished) break;
    const afterPrompt = promptFor(after);
    if (afterPrompt?.id !== prompt.id) continue;
    tried.add(JSON.stringify(command));
    if (tried.size >= legalCommandsFor(state, prompt.player).length) {
      throw new Error(
        `Все команды окна отклонены: ${result.error ?? ''}\n` +
          `Окно: ${prompt.kind} (${prompt.player}), ход ${state.turn}, фаза ${state.phase}\n` +
          `Промпт: ${JSON.stringify(prompt)}`,
      );
    }
  }

  const finalState = useGameStore.getState();
  if (!finalState.matchFinished) {
    throw new Error(
      `Партия не завершилась за ${steps} шагов (ход ${maxTurn}, фаза ${finalState.phase})`,
    );
  }
  console.log(
    `network-match-smoke: ходов ${steps}, финальный ход ${finalState.turn}, ПО ${JSON.stringify(finalState.score)}`,
  );
} finally {
  host?.ws.close();
  guest?.ws.close();
  attached.close();
  await new Promise<void>(resolve => httpServer.close(() => resolve()));
  removeStore();
}
