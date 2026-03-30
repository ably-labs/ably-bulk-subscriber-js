import * as Ably from 'ably';
import { Logger } from '../util/logger';

export interface RecoveryContext {
  connectionKey: string;
  msgSerial: number;
  channelSerials: Record<string, string>;
}

export class ManagedConnection {
  readonly client: Ably.Realtime;
  readonly isDefault: boolean;
  private _channels: Map<string, Ably.RealtimeChannel> = new Map();
  private _listeners: Map<string, Ably.messageCallback<Ably.InboundMessage>> = new Map();
  private _maxChannelsPerConnection: number;
  private _logger: Logger;

  constructor(
    client: Ably.Realtime,
    isDefault: boolean,
    maxChannelsPerConnection: number,
    logger: Logger,
  ) {
    this.client = client;
    this.isDefault = isDefault;
    this._maxChannelsPerConnection = maxChannelsPerConnection;
    this._logger = logger;
  }

  get channelCount(): number {
    return this._channels.size;
  }

  get occupancy(): number {
    return this._channels.size / this._maxChannelsPerConnection;
  }

  get hasCapacity(): boolean {
    return this._channels.size < this._maxChannelsPerConnection;
  }

  get channelNames(): IterableIterator<string> {
    return this._channels.keys();
  }

  hasChannel(name: string): boolean {
    return this._channels.has(name);
  }

  /**
   * Get the channel serial for a given channel from the connection's recovery key.
   * Returns undefined if the recovery key is not available or the channel is not tracked.
   */
  getChannelSerial(name: string): string | undefined {
    const recoveryKey = this.client.connection.createRecoveryKey();
    if (!recoveryKey) return undefined;

    try {
      const context: RecoveryContext = JSON.parse(recoveryKey);
      return context.channelSerials[name];
    } catch {
      this._logger.warn(`Failed to parse recovery key for channel ${name}`);
      return undefined;
    }
  }

  /**
   * Attach a channel on this connection. Optionally provide a channelSerial
   * for seamless resumption from a previous subscription.
   */
  async attachChannel(
    name: string,
    listener: Ably.messageCallback<Ably.InboundMessage>,
    channelSerial?: string,
  ): Promise<Ably.RealtimeChannel> {
    let channel = this._channels.get(name);
    if (channel) {
      this._logger.warn(`Channel ${name} already attached on this connection`);
      return channel;
    }

    channel = this.client.channels.get(name);

    // Set channel serial for resumption if provided.
    // This is an internal property on ably-js RealtimeChannel that gets
    // included in the ATTACH protocol message for resume.
    if (channelSerial) {
      (channel as any).properties.channelSerial = channelSerial;
    }

    await channel.subscribe(listener);
    this._channels.set(name, channel);
    this._listeners.set(name, listener);

    this._logger.debug(`Attached channel ${name} (serial: ${channelSerial ?? 'none'})`);
    return channel;
  }

  /**
   * Detach a channel and release it from this connection.
   * Returns the channel serial before detaching, for use in reassignment.
   */
  async detachChannel(name: string): Promise<string | undefined> {
    const channel = this._channels.get(name);
    if (!channel) {
      this._logger.warn(`Channel ${name} not found on this connection`);
      return undefined;
    }

    const serial = this.getChannelSerial(name);

    const listener = this._listeners.get(name);
    if (listener) {
      channel.unsubscribe(listener);
    }

    await channel.detach();
    this.client.channels.release(name);
    this._channels.delete(name);
    this._listeners.delete(name);

    this._logger.debug(`Detached channel ${name} (serial: ${serial ?? 'none'})`);
    return serial;
  }

  /**
   * Get the listener registered for a channel, for re-registration after reassignment.
   */
  getListener(name: string): Ably.messageCallback<Ably.InboundMessage> | undefined {
    return this._listeners.get(name);
  }

  /**
   * Close the underlying ably-js client. Should only be called for non-default connections
   * after all channels have been removed.
   */
  close(): void {
    if (this.isDefault) {
      this._logger.warn('Attempted to close the default connection; ignoring');
      return;
    }
    this.client.close();
    this._logger.info('Closed non-default connection');
  }
}
