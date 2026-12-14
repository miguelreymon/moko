import type { TelemetryPacket } from '../types/game';

type TelemetryListener = (packet: TelemetryPacket) => void;
type PreviewListener = (dataUrl: string | null) => void;

/**
 * Lightweight pub-sub telemetry bus so incoming 30-35Hz camera/WebRTC packets
 * reach games, MiniSkeletonView, and cue sync immediately without triggering
 * full-tree React re-renders every frame.
 */
class TelemetryBus {
  private p1: TelemetryPacket | null = null;
  private p2: TelemetryPacket | null = null;
  private previewFrame: string | null = null;
  private telemetryListeners = new Set<TelemetryListener>();
  private previewListeners = new Set<PreviewListener>();

  public publishTelemetry(packet: TelemetryPacket): void {
    if (packet.playerSlot === 2) {
      this.p2 = packet;
    } else {
      this.p1 = packet;
    }
    this.telemetryListeners.forEach((fn) => fn(packet));
  }

  public publishPreviewFrame(dataUrl: string | null): void {
    this.previewFrame = dataUrl;
    this.previewListeners.forEach((fn) => fn(dataUrl));
  }

  public clear(): void {
    this.p1 = null;
    this.p2 = null;
    this.previewFrame = null;
    this.previewListeners.forEach((fn) => fn(null));
  }

  public getLatest(slot: 1 | 2 = 1): TelemetryPacket | null {
    return slot === 2 ? this.p2 : this.p1;
  }

  public getLatestPreviewFrame(): string | null {
    return this.previewFrame;
  }

  public subscribeTelemetry(fn: TelemetryListener): () => void {
    this.telemetryListeners.add(fn);
    return () => {
      this.telemetryListeners.delete(fn);
    };
  }

  public subscribePreviewFrame(fn: PreviewListener): () => void {
    this.previewListeners.add(fn);
    return () => {
      this.previewListeners.delete(fn);
    };
  }
}

export const liveTelemetryBus = new TelemetryBus();
