import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { attachNetworkServer } from './ws.js';

/**
 * Процесс одной комнаты. Менеджер запускает его на свободном локальном
 * порту, а браузеры подключаются через WS-прокси основного сервера.
 * Отдельный процесс даёт комнате собственный экземпляр useGameStore.
 */
const [roomCode, persistPathArg] = process.argv.slice(2);
if (!roomCode || !persistPathArg) {
  console.error('room-worker: нужны roomCode и persistPath');
  process.exit(2);
}
const persistPath = path.resolve(persistPathArg);
const server = createServer((_req, res) => {
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('room worker');
});
const attached = attachNetworkServer(server, {
  roomCode,
  persistPath,
  urls: () => [],
});
server.listen(0, '127.0.0.1', () => {
  const address = server.address() as AddressInfo;
  console.log(`TORNSCAPE_ROOM_PORT=${address.port}`);
});
const stop = () => {
  attached.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
