import type { WebSocket, WebSocketServer } from 'ws';
import type { ClientRole, RoomPresence, WsIncomingMessage, WsOutgoingMessage } from '../src/types/game.js';

interface RoomEntry {
  code: string;
  tvClients: Set<WebSocket>;
  mobileClients: Set<WebSocket>;
  createdAt: number;
  lastActivityAt: number;
}

interface ClientMeta {
  roomCode: string | null;
  role: ClientRole | null;
  isAlive: boolean;
}

export class RoomManager {
  private rooms = new Map<string, RoomEntry>();
  private clientMeta = new WeakMap<WebSocket, ClientMeta>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(private wss: WebSocketServer) {
    this.wss.on('connection', (ws) => this.handleConnection(ws));

    this.cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const client of this.wss.clients) {
        const meta = this.clientMeta.get(client);
        if (meta && !meta.isAlive) {
          client.terminate();
          continue;
        }
        if (meta) {
          meta.isAlive = false;
        }
        client.ping();
      }
      // Remove empty rooms older than 30 minutes
      for (const [code, room] of this.rooms.entries()) {
        if (
          room.tvClients.size === 0 &&
          room.mobileClients.size === 0 &&
          now - room.lastActivityAt > 30 * 60 * 1000
        ) {
          this.rooms.delete(code);
        }
      }
    }, 15000);
  }

  public dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  private getOrCreateRoom(code: string): RoomEntry {
    let room = this.rooms.get(code);
    if (!room) {
      room = {
        code,
        tvClients: new Set(),
        mobileClients: new Set(),
        createdAt: Date.now(),
        lastActivityAt: Date.now(),
      };
      this.rooms.set(code, room);
    }
    return room;
  }

  private getPresence(room: RoomEntry): RoomPresence {
    return {
      roomCode: room.code,
      tvConnected: room.tvClients.size > 0,
      mobileConnected: room.mobileClients.size > 0,
    };
  }

  private send(ws: WebSocket, message: WsIncomingMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  private broadcastPresence(room: RoomEntry): void {
    const presence = this.getPresence(room);
    const msg: WsIncomingMessage = { type: 'presence', presence };
    for (const tv of room.tvClients) {
      this.send(tv, msg);
    }
    for (const mobile of room.mobileClients) {
      this.send(mobile, msg);
    }
  }

  private leaveCurrentRoom(ws: WebSocket): void {
    const meta = this.clientMeta.get(ws);
    if (!meta || !meta.roomCode || !meta.role) return;

    const room = this.rooms.get(meta.roomCode);
    if (room) {
      if (meta.role === 'tv') {
        room.tvClients.delete(ws);
      } else {
        room.mobileClients.delete(ws);
      }
      room.lastActivityAt = Date.now();
      this.broadcastPresence(room);
    }
    meta.roomCode = null;
    meta.role = null;
  }

  private handleConnection(ws: WebSocket): void {
    this.clientMeta.set(ws, { roomCode: null, role: null, isAlive: true });

    ws.on('pong', () => {
      const meta = this.clientMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('message', (raw) => {
      const incomingMeta = this.clientMeta.get(ws);
      if (incomingMeta) incomingMeta.isAlive = true;

      let data: WsOutgoingMessage;
      try {
        data = JSON.parse(raw.toString()) as WsOutgoingMessage;
      } catch {
        this.send(ws, { type: 'error', message: 'Mensaje JSON inválido' });
        return;
      }

      if (data.type === 'join') {
        this.leaveCurrentRoom(ws);

        const requested = data.roomCode?.trim();
        let code: string;
        if (data.role === 'mobile') {
          if (!requested || !/^\d{4}$/.test(requested)) {
            this.send(ws, { type: 'error', message: 'Introduce un código de sala de 4 dígitos.' });
            return;
          }
          code = requested;
        } else {
          code = requested && /^\d{4}$/.test(requested) ? requested : this.generateRoomCode();
        }

        const room = this.getOrCreateRoom(code);
        if (data.role === 'tv') {
          room.tvClients.add(ws);
        } else {
          room.mobileClients.add(ws);
        }
        room.lastActivityAt = Date.now();

        const meta = this.clientMeta.get(ws);
        if (meta) {
          meta.roomCode = code;
          meta.role = data.role;
        }

        this.send(ws, {
          type: 'joined',
          role: data.role,
          roomCode: code,
          presence: this.getPresence(room),
        });
        this.broadcastPresence(room);
        return;
      }

      if (data.type === 'telemetry') {
        const meta = this.clientMeta.get(ws);
        const code = meta?.roomCode ?? data.roomCode;
        if (!code) return;
        const room = this.rooms.get(code);
        if (!room) return;
        room.lastActivityAt = Date.now();
        const msg: WsIncomingMessage = { type: 'telemetry', payload: data.payload };
        for (const tv of room.tvClients) {
          this.send(tv, msg);
        }
        return;
      }

      if (data.type === 'preview_frame') {
        const meta = this.clientMeta.get(ws);
        const code = meta?.roomCode ?? data.roomCode;
        if (!code || typeof data.dataUrl !== 'string') return;
        const room = this.rooms.get(code);
        if (!room) return;
        room.lastActivityAt = Date.now();
        const msg: WsIncomingMessage = { type: 'preview_frame', dataUrl: data.dataUrl };
        for (const tv of room.tvClients) {
          this.send(tv, msg);
        }
        return;
      }

      if (data.type === 'recalibrate') {
        const meta = this.clientMeta.get(ws);
        const code = meta?.roomCode ?? data.roomCode;
        if (!code) return;
        const room = this.rooms.get(code);
        if (!room) return;
        for (const mobile of room.mobileClients) {
          this.send(mobile, { type: 'recalibrate' });
        }
        return;
      }

      if (data.type === 'game_state') {
        const meta = this.clientMeta.get(ws);
        const code = meta?.roomCode ?? data.roomCode;
        if (!code) return;
        const room = this.rooms.get(code);
        if (!room) return;
        for (const mobile of room.mobileClients) {
          this.send(mobile, { type: 'game_state', payload: data.payload });
        }
        return;
      }

      if (data.type === 'remote_command') {
        const meta = this.clientMeta.get(ws);
        const code = meta?.roomCode ?? data.roomCode;
        if (!code) return;
        const room = this.rooms.get(code);
        if (!room) return;
        room.lastActivityAt = Date.now();
        for (const tv of room.tvClients) {
          this.send(tv, { type: 'remote_command', command: data.command });
        }
      }
    });

    ws.on('close', () => {
      this.leaveCurrentRoom(ws);
    });
  }
}
