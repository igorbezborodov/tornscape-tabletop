import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import { NetworkRoom } from './room.js';

export type AttachedNetworkServer = {
  room: NetworkRoom;
  wss: WebSocketServer;
  close: () => void;
};

/**
 * Подключает сетевую комнату к тому же HTTP-серверу, который раздаёт
 * интерфейс и API. Один сервер — одна партия.
 */
export const attachNetworkServer = (
  server: Server,
  options: {
    urls?: () => string[];
    persistPath?: string;
    roomCode?: string;
  } = {},
): AttachedNetworkServer => {
  const room = new NetworkRoom(options);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 8 * 1024 * 1024,
    perMessageDeflate: { threshold: 1024 },
  });
  wss.on('connection', socket => {
    room.attach(socket);
  });
  return {
    room,
    wss,
    close: () => {
      room.close();
      wss.close();
    },
  };
};
