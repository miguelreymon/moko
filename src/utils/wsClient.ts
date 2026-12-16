import Peer, { type DataConnection } from 'peerjs';
import type {
  ClientRole,
  GameStateSnapshot,
  RemoteCommand,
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
  onRemoteCommand?: (command: RemoteCommand) => void;
  onError?: (message: string) => void;
  onConnectionChange?: (connected: boolean, transport?: 'ws' | 'p2p') => void;
}

const PEER_PREFIX = 'saltaplay-tv-v1-';

const PEER_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

let cachedWsAvailability: boolean | null = null;
let wsProbePromise: Promise<boolean | null> | null = null;

async function probeWsAvailability(): Promise<boolean | null> {
  if (cachedWsAvailability !== null) return cachedWsAvailability;
  if (wsProbePromise) return wsProbePromise;

  wsProbePromise = (async () => {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? window.setTimeout(() => controller.abort(), 1800) : null;
      const res = await fetch('/api/network-info', {
        signal: controller?.signal,
        cache: 'no-store',
      });
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      if (res.ok) {
        const data = (await res.json()) as { wsAvailable?: boolean };
        if (typeof data.wsAvailable === 'boolean') {
          cachedWsAvailability = data.wsAvailable;
          return cachedWsAvailability;
        }
      }
    } catch {
      // Ignore network probe error and allow WS attempt with safe fallback timeout
    }
    return null;
  })().finally(() => {
    wsProbePromise = null;
  });

  return wsProbePromise;
}

export class RoomWebSocketClient {
  private ws: WebSocket | null = null;
  private peer: Peer | null = null;
  private peerConns: Set<DataConnection> = new Set();
  private mobileConn: DataConnection | null = null;

  private reconnectTimer: number | null = null;
  private wsFallbackTimer: number | null = null;
  private connOpenTimer: number | null = null;
  private closedManually = false;
  private activeRoomCode: string | undefined;
  private readonly hasExplicitRoomCode: boolean;
  private mode: 'ws' | 'p2p' = 'ws';
  private wsEverOpened = false;
  private wsConfirmedByServer = false;
  private tvIdRetryCount = 0;

  constructor(
    private role: ClientRole,
    roomCode: string | undefined,
    private callbacks: RoomSocketCallbacks,
  ) {
    this.activeRoomCode = roomCode;
    this.hasExplicitRoomCode = Boolean(roomCode && /^\d{4}$/.test(roomCode));
    void this.initTransport();
  }

  private async initTransport(): Promise<void> {
    const wsAvail = await probeWsAvailability();
    if (this.closedManually) return;

    if (wsAvail === false) {
      this.startP2pFallback();
      return;
    }

    if (wsAvail === true) {
      this.wsConfirmedByServer = true;
    }

    this.connectWebSocket();
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.wsFallbackTimer !== null) {
      window.clearTimeout(this.wsFallbackTimer);
      this.wsFallbackTimer = null;
    }
    if (this.connOpenTimer !== null) {
      window.clearTimeout(this.connOpenTimer);
      this.connOpenTimer = null;
    }
  }

  private connectWebSocket(): void {
    if (this.closedManually) return;
    this.mode = 'ws';

    // Only auto-fallback to P2P when server didn't confirm WS support,
    // and use a generous window so slow Smart TVs or mobile WASM downloads never split-brain.
    if (this.wsFallbackTimer !== null) {
      window.clearTimeout(this.wsFallbackTimer);
      this.wsFallbackTimer = null;
    }
    if (!this.wsConfirmedByServer) {
      this.wsFallbackTimer = window.setTimeout(() => {
        if (!this.wsEverOpened && !this.closedManually && !this.wsConfirmedByServer) {
          try {
            this.ws?.close();
          } catch {
            // Ignore
          }
          this.ws = null;
          this.startP2pFallback();
        }
      }, 4500);
    }

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.getWsUrl());
    } catch {
      if (!this.wsConfirmedByServer) {
        this.startP2pFallback();
      } else {
        this.reconnectTimer = window.setTimeout(() => this.connectWebSocket(), 1500);
      }
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.closedManually || this.mode !== 'ws') {
        ws.close();
        return;
      }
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

      if (!this.wsEverOpened && !this.wsConfirmedByServer) {
        this.startP2pFallback();
      } else {
        this.reconnectTimer = window.setTimeout(() => this.connectWebSocket(), 1200);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private hasOpenPeerConn(): boolean {
    for (const c of this.peerConns) {
      if (c.open) return true;
    }
    return false;
  }

  private pruneClosedPeerConns(): void {
    for (const c of Array.from(this.peerConns)) {
      const closed = (c as DataConnection & { _closed?: boolean })._closed;
      if (closed) {
        this.peerConns.delete(c);
      }
    }
  }

  private scheduleMobileP2pRetry(delayMs: number): void {
    if (this.closedManually) return;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    if (this.connOpenTimer !== null) {
      window.clearTimeout(this.connOpenTimer);
      this.connOpenTimer = null;
    }
    this.reconnectTimer = window.setTimeout(() => {
      if (this.closedManually) return;
      try {
        this.mobileConn?.close();
      } catch {
        // Ignore
      }
      this.mobileConn = null;
      try {
        this.peer?.destroy();
      } catch {
        // Ignore
      }
      this.peer = null;
      this.mode = 'ws';
      this.startP2pFallback();
    }, delayMs);
  }

  private startP2pFallback(): void {
    if (this.closedManually || this.mode === 'p2p') return;
    this.mode = 'p2p';
    this.clearTimers();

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
          config: PEER_ICE_CONFIG,
        });
      } catch {
        this.callbacks.onError?.('No se pudo abrir la sala P2P en este navegador.');
        return;
      }
      this.peer = peer;

      const emitTvPresence = (forceMobileConnected?: boolean) => {
        this.pruneClosedPeerConns();
        const mobileConnected = forceMobileConnected ?? (this.hasOpenPeerConn() || this.peerConns.size > 0);
        const presence: RoomPresence = {
          roomCode: code,
          tvConnected: true,
          mobileConnected,
        };
        this.callbacks.onPresence?.(presence);
        for (const c of this.peerConns) {
          if (c.open) {
            try {
              c.send({ type: 'presence', presence });
            } catch {
              // Ignore
            }
          }
        }
      };

      peer.on('open', () => {
        if (this.closedManually) return;
        this.tvIdRetryCount = 0;
        this.callbacks.onConnectionChange?.(true, 'p2p');
        const presence: RoomPresence = {
          roomCode: code,
          tvConnected: true,
          mobileConnected: this.hasOpenPeerConn(),
        };
        this.callbacks.onJoined?.(code, presence);
      });

      peer.on('connection', (conn) => {
        this.peerConns.add(conn);

        const markOpen = () => {
          emitTvPresence(true);
        };

        if (conn.open) {
          markOpen();
        }
        conn.on('open', markOpen);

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
            } else if (msg.type === 'remote_command') {
              this.callbacks.onRemoteCommand?.(msg.command);
            }
          } catch {
            // Ignore malformed P2P payloads
          }
        });

        conn.on('close', () => {
          this.peerConns.delete(conn);
          emitTvPresence();
        });

        conn.on('error', () => {
          this.peerConns.delete(conn);
          emitTvPresence();
        });
      });

      peer.on('disconnected', () => {
        if (!this.closedManually && !peer.destroyed) {
          try {
            peer.reconnect();
          } catch {
            // Ignore
          }
        }
      });

      peer.on('error', (err) => {
        if (err.type === 'unavailable-id') {
          try {
            peer.destroy();
          } catch {
            // Ignore
          }
          this.peer = null;
          // When TV reloaded with an explicit paired roomCode, preserve it while PeerServer drops the old socket!
          if (this.hasExplicitRoomCode && this.tvIdRetryCount < 6) {
            this.tvIdRetryCount += 1;
            this.reconnectTimer = window.setTimeout(() => {
              if (!this.closedManually) {
                this.mode = 'ws';
                this.startP2pFallback();
              }
            }, 900);
            return;
          }
          this.tvIdRetryCount = 0;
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
        peer = new Peer({
          debug: 0,
          config: PEER_ICE_CONFIG,
        });
      } catch {
        this.callbacks.onError?.('Este navegador no pudo iniciar la conexión P2P.');
        return;
      }
      this.peer = peer;

      peer.on('open', () => {
        if (this.closedManually) return;
        const conn = peer.connect(`${PEER_PREFIX}${code}`, {
          reliable: true,
          serialization: 'json',
        });
        this.mobileConn = conn;

        // Retry automatically if ICE/WebRTC handshake stalls while TV is reloading
        if (this.connOpenTimer !== null) window.clearTimeout(this.connOpenTimer);
        this.connOpenTimer = window.setTimeout(() => {
          if (!this.closedManually && !conn.open) {
            this.scheduleMobileP2pRetry(600);
          }
        }, 4500);

        conn.on('open', () => {
          if (this.connOpenTimer !== null) {
            window.clearTimeout(this.connOpenTimer);
            this.connOpenTimer = null;
          }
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
          this.scheduleMobileP2pRetry(900);
        });

        conn.on('error', () => {
          this.callbacks.onConnectionChange?.(false, 'p2p');
          this.scheduleMobileP2pRetry(1000);
        });
      });

      peer.on('disconnected', () => {
        if (!this.closedManually && !peer.destroyed) {
          try {
            peer.reconnect();
          } catch {
            // Ignore
          }
        }
      });

      peer.on('error', () => {
        this.callbacks.onConnectionChange?.(false, 'p2p');
        if (!this.closedManually) {
          this.scheduleMobileP2pRetry(1100);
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
    } else if (msg.type === 'remote_command') {
      this.callbacks.onRemoteCommand?.(msg.command);
    } else if (msg.type === 'error') {
      this.callbacks.onError?.(msg.message);
    }
  }

  public sendTelemetry(packet: TelemetryPacket): void {
    if (!this.activeRoomCode) return;

    if (this.mode === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.ws.bufferedAmount <= 32_768) {
        const msg: WsOutgoingMessage = {
          type: 'telemetry',
          roomCode: this.activeRoomCode,
          payload: packet,
        };
        this.ws.send(JSON.stringify(msg));
      }
    } else if (this.mobileConn && this.mobileConn.open) {
      const dc = (this.mobileConn as DataConnection & { dataChannel?: RTCDataChannel }).dataChannel;
      if (!dc || dc.bufferedAmount <= 32_768) {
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
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.ws.bufferedAmount < 65_536) {
        const msg: WsOutgoingMessage = {
          type: 'preview_frame',
          roomCode: this.activeRoomCode,
          dataUrl,
        };
        this.ws.send(JSON.stringify(msg));
      }
    } else if (this.mobileConn && this.mobileConn.open) {
      const dc = (this.mobileConn as DataConnection & { dataChannel?: RTCDataChannel }).dataChannel;
      if (!dc || dc.bufferedAmount < 65_536) {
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

  public sendRemoteCommand(command: RemoteCommand): void {
    if (!this.activeRoomCode) return;
    if (this.mode === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const msg: WsOutgoingMessage = {
          type: 'remote_command',
          roomCode: this.activeRoomCode,
          command,
        };
        this.ws.send(JSON.stringify(msg));
      }
    } else if (this.mobileConn && this.mobileConn.open) {
      const msg: WsOutgoingMessage = {
        type: 'remote_command',
        roomCode: this.activeRoomCode,
        command,
      };
      this.mobileConn.send(msg);
    }
  }

  public disconnect(): void {
    this.closedManually = true;
    this.clearTimers();
    this.ws?.close();
    this.ws = null;
    this.mobileConn?.close();
    this.mobileConn = null;
    for (const conn of this.peerConns) {
      conn.close();
    }
    this.peerConns.clear();
    try {
      this.peer?.disconnect();
    } catch {
      // Ignore
    }
    this.peer?.destroy();
    this.peer = null;
  }
}
