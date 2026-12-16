import type { RemoteCommand } from '../types/game';

type RemoteCommandListener = (command: RemoteCommand) => void;

class RemoteCommandBus {
  private listeners = new Set<RemoteCommandListener>();

  public publish(command: RemoteCommand): void {
    this.listeners.forEach((fn) => fn(command));
  }

  public subscribe(fn: RemoteCommandListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const remoteCommandBus = new RemoteCommandBus();
