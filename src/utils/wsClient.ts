import Peer, { type DataConnection } from 'peerjs';
import type {
  ClientRole,
  GameStateSnapshot,
  RoomPresence,
  TelemetryPacket,
  WsIncomingMessage,
  WsOutgoingMessage,
} from '../types/game';

export interface RoomSocketCallbacks {
  onJoined?: (roomCode: string, presence: RoomPresence) => void;
  onPresence?: (presence: RoomPresence) => void;
  onTelemetry?: (packet: TelemetryPacket) => void;
  onPreviewFrame?: (dataUrl: string) => void;
  onRecalibrate?: () => void;
  onGameState?: (snapshot: GameStateSnapshot) => void;
  onError?: (message: string) => void;
  onConnectionChange?: (connected: boolean, transport?: 'ws' | 'p2p') => void;
}

const PEER_PREFIX = 'saltaplay-tv-v1-';

export class RoomWebSocketClient {
  private ws: WebSocket | null = null;
  private peer: Peer | null = null;
  private peerConns: Set<DataConnection> = new Set();
  private mobileConn: DataConnection | null = null;

  private reconnectTimer: number | null = null;
  private wsFallbackTimer: number | null = null;
  private closedManually = false;
  private activeRoomCode: string | undefined;
  private mode: 'ws' | 'p2p' = 'ws';
  private wsEverOpened = false;

  constructor(
    private role: ClientRole,
    roomCode: string | undefined,
    private callbacks: RoomSocketCallbacks,
  ) {
    this.activeRoomCode = roomCode;
    this.connectWebSocket();
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private connectWebSocket(): void {
    if (this.closedManually) return;
    this.mode = 'ws';

    // If WebSocket doesn't open within 2000ms (e.g. Vercel serverless hosting), switch to P2P WebRTC
    if (this.wsFallbackTimer !== null) {
      window.clearTimeout(this.wsFallbackTimer);
    }
    this.wsFallbackTimer = window.setTimeout(() => {
      if (!this.wsEverOpened && !this.closedManually) {
        try {
          this.ws?.close();
        } catch {
          // Ignore
        }
        this.ws = null;
        this.startP2pFallback();
      }
    }, 2000);

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.getWsUrl());
    } catch {
      this.startP2pFallback();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.wsEverOpened = true;
      if (this.wsFallbackTimer !== null) {
        window.clearTimeout(this.wsFallbackTimer);
        this.wsFallbackTimer = null;
      }
      this.callbacks.onConnectionChange?.(true, 'ws');
      const joinMsg: WsOutgoingMessage = {
        type: 'join',
        role: this.role,
        roomCode: this.activeRoomCode,
      };
      ws.send(JSON.stringify(joinMsg));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as WsIncomingMessage;
        this.dispatchIncoming(msg);
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      if (this.mode !== 'ws') return;
      this.callbacks.onConnectionChange?.(false, 'ws');
      if (this.closedManually) return;

      if (!this.wsEverOpened) {
        this.startP2pFallback();
      } else {
        this.reconnectTimer = window.setTimeout(() => this.connectWebSocket(), 1500);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private startP2pFallback(): void {
    if (this.closedManually || this.mode === 'p2p') return;
    this.mode = 'p2p';
    if (this.wsFallbackTimer !== null) {
      window.clearTimeout(this.wsFallbackTimer);
      this.wsFallbackTimer = null;
    }

    if (typeof RTCPeerConnection === 'undefined') {
      this.callbacks.onConnectionChange?.(false, 'ws');
      this.callbacks.onError?.('Este navegador no soporta conexión P2P WebRTC.');
      return;
    }

    if (this.role === 'tv') {
      const code =
        this.activeRoomCode && /^\d{4}$/.test(this.activeRoomCode)
          ? this.activeRoomCode
          : String(Math.floor(1000 + Math.random() * 9000));
      this.activeRoomCode = code;

      let peer: Peer;
      try {
        peer = new Peer(`${PEER_PREFIX}${code}`, {
          debug: 0,
        });
      } catch {
        this.callbacks.onError?.('No se pudo abrir la sala P2P en este navegador.');
        return;
      }
      this.peer = peer;

      peer.on('open', () => {
        if (this.closedManually) return;
        this.callbacks.onConnectionChange?.(true, 'p2p');
        const presence: RoomPresence = {
          roomCode: code,
          tvConnected: true,
          mobileConnected: this.peerConns.size > 0,
        };
        this.callbacks.onJoined?.(code, presence);
      });

      peer.on('connection', (conn) => {
        this.peerConns.add(conn);
        const notifyPresence = () => {
          const presence: RoomPresence = {
            roomCode: code,
            tvConnected: true,
            mobileConnected: this.peerConns.size > 0,
          };
          this.callbacks.onPresence?.(presence);
        };

        conn.on('open', () => {
          notifyPresence();
        });

        conn.on('data', (raw) => {
          try {
            const msg =
              typeof raw === 'string'
                ? (JSON.parse(raw) as WsIncomingMessage | WsOutgoingMessage)
                : (raw as WsIncomingMessage | WsOutgoingMessage);
            if (msg.type === 'telemetry') {
              this.callbacks.onTelemetry?.(msg.payload);
            } else if (msg.type === 'preview_frame') {
              this.callbacks.onPreviewFrame?.(msg.dataUrl);
            }
          } catch {
            // Ignore malformed P2P payloads
          }
        });

        conn.on('close', () => {
          this.peerConns.delete(conn);
          notifyPresence();
        });
      });

      peer.on('error', (err) => {
        if (err.type === 'unavailable-id') {
          // Retry with a fresh 4-digit code if room ID is already taken on PeerServer
          peer.destroy();
          this.activeRoomCode = String(Math.floor(1000 + Math.random() * 9000));
          this.mode = 'ws';
          this.startP2pFallback();
          return;
        }
        this.callbacks.onError?.('Error en conexión P2P. Reintentando...');
      });
    } else {
      // Mobile connects to TV peer
      const code = this.activeRoomCode;
      if (!code || !/^\d{4}$/.test(code)) {
        this.callbacks.onError?.('Introduce un código de sala de 4 dígitos.');
        return;
      }

      let peer: Peer;
      try {
        peer = new Peer({ debug: 0 });
      } catch {
        this.callbacks.onError?.('Este navegador no pudo iniciar la conexión P2P.');
        return;
      }
      this.peer = peer;

      peer.on('open', () => {
        if (this.closedManually) return;
        const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: false });
        this.mobileConn = conn;

        conn.on('open', () => {
          this.callbacks.onConnectionChange?.(true, 'p2p');
          const presence: RoomPresence = {
            roomCode: code,
            tvConnected: true,
            mobileConnected: true,
          };
          this.callbacks.onJoined?.(code, presence);
          this.callbacks.onPresence?.(presence);
        });

        conn.on('data', (raw) => {
          try {
            const msg =
              typeof raw === 'string'
                ? (JSON.parse(raw) as WsIncomingMessage)
                : (raw as WsIncomingMessage);
            this.dispatchIncoming(msg);
          } catch {
            // Ignore malformed P2P payloads
          }
        });

        conn.on('close', () => {
          this.callbacks.onConnectionChange?.(false, 'p2p');
          this.callbacks.onPresence?.({
            roomCode: code,
            tvConnected: false,
            mobileConnected: true,
          });
          if (!this.closedManually) {
            if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
            this.reconnectTimer = window.setTimeout(() => {
              if (!this.closedManually) {
                this.peer?.destroy();
                this.peer = null;
                this.mode = 'ws';
                this.startP2pFallback();
              }
            }, 900);
          }
        });
      });

      peer.on('error', () => {
        this.callbacks.onConnectionChange?.(false, 'p2p');
        if (!this.closedManually) {
          if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = window.setTimeout(() => {
            if (!this.closedManually) {
              this.peer?.destroy();
              this.peer = null;
              this.mode = 'ws';
              this.startP2pFallback();
            }
          }, 1200);
        } else {
          this.callbacks.onError?.(
            `No se encontró la sala ${code}. Comprueba que la pantalla TV esté abierta.`,
          );
        }
      });
    }
  }

  private dispatchIncoming(msg: WsIncomingMessage): void {
    if (msg.type === 'joined') {
      this.activeRoomCode = msg.roomCode;
      this.callbacks.onJoined?.(msg.roomCode, msg.presence);
    } else if (msg.type === 'presence') {
      this.callbacks.onPresence?.(msg.presence);
    } else if (msg.type === 'telemetry') {
      this.callbacks.onTelemetry?.(msg.payload);
    } else if (msg.type === 'preview_frame') {
      this.callbacks.onPreviewFrame?.(msg.dataUrl);
    } else if (msg.type === 'recalibrate') {
      this.callbacks.onRecalibrate?.();
    } else if (msg.type === 'game_state') {
      this.callbacks.onGameState?.(msg.payload);
    } else if (msg.type === 'error') {
      this.callbacks.onError?.(msg.message);
    }
  }

  public sendTelemetry(packet: TelemetryPacket): void {
    if (!this.activeRoomCode) return;

    if (this.mode === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.ws.bufferedAmount <= 4096) {
        const msg: WsOutgoingMessage = {
          type: 'telemetry',
          roomCode: this.activeRoomCode,
          payload: packet,
        };
        this.ws.send(JSON.stringify(msg));
      }
    } else if (this.mobileConn && this.mobileConn.open) {
      const dc = (this.mobileConn as DataConnection & { dataChannel?: RTCDataChannel }).dataChannel;
      if (!dc || dc.bufferedAmount <= 8192) {
        const msg: WsOutgoingMessage = {
          type: 'telemetry',
          roomCode: this.activeRoomCode,
          payload: packet,
        };
        this.mobileConn.send(msg);
      }
    }
  }

  public sendPreviewFrame(dataUrl: string): void {
    if (!this.activeRoomCode) return;

    if (this.mode === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.ws.bufferedAmount < 24_000) {
        const msg: WsOutgoingMessage = {
          type: 'preview_frame',
          roomCode: this.activeRoomCode,
          dataUrl,
        };
        this.ws.send(JSON.stringify(msg));
      }
    } else if (this.mobileConn && this.mobileConn.open) {
      const dc = (this.mobileConn as DataConnection & { dataChannel?: RTCDataChannel }).dataChannel;
      if (!dc || dc.bufferedAmount < 32_768) {
        const msg: WsOutgoingMessage = {
          type: 'preview_frame',
          roomCode: this.activeRoomCode,
          dataUrl,
        };
        this.mobileConn.send(msg);
      }
    }
  }

  public sendRecalibrate(): void {
    if (!this.activeRoomCode) return;
    if (this.mode === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const msg: WsOutgoingMessage = {
          type: 'recalibrate',
          roomCode: this.activeRoomCode,
        };
        this.ws.send(JSON.stringify(msg));
      }
    } else {
      for (const conn of this.peerConns) {
        if (conn.open) conn.send({ type: 'recalibrate' });
      }
    }
  }

  public sendGameState(snapshot: GameStateSnapshot): void {
    if (!this.activeRoomCode) return;
    if (this.mode === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const msg: WsOutgoingMessage = {
          type: 'game_state',
          roomCode: this.activeRoomCode,
          payload: snapshot,
        };
        this.ws.send(JSON.stringify(msg));
      }
    } else {
      for (const conn of this.peerConns) {
        if (conn.open) conn.send({ type: 'game_state', payload: snapshot });
      }
    }
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    if (this.wsFallbackTimer !== null) window.clearTimeout(this.wsFallbackTimer);
    this.ws?.close();
    this.ws = null;
    this.mobileConn?.close();
    this.mobileConn = null;
    for (const conn of this.peerConns) {
      conn.close();
    }
    this.peerConns.clear();
    this.peer?.destroy();
    this.peer = null;
  }
}
