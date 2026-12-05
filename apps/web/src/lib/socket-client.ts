'use client';

import { io, type Socket } from 'socket.io-client';

const DEFAULT_WS_URL = 'http://localhost:4000';

let socketInstance: Socket | null = null;

function resolveWsNamespaceUrl(): string {
  const raw = process.env.NEXT_PUBLIC_WS_URL?.trim() || DEFAULT_WS_URL;
  const trimmed = raw.replace(/\/+$/, '');
  return trimmed.endsWith('/realtime') ? trimmed : `${trimmed}/realtime`;
}

export function getRealtimeSocket(): Socket {
  if (!socketInstance) {
    socketInstance = io(resolveWsNamespaceUrl(), {
      withCredentials: true,
      autoConnect: false,
      transports: ['websocket', 'polling'],
    });
  }

  return socketInstance;
}

export function connectRealtimeSocket(): Socket {
  const socket = getRealtimeSocket();
  if (!socket.connected) {
    socket.connect();
  }
  return socket;
}

export function disconnectRealtimeSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
  }
}
