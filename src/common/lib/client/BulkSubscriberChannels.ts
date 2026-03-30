import * as Ably from 'ably';
import { ConnectionPool } from '../transport/ConnectionPool';
import { Logger } from '../util/logger';

/**
 * A channels map that mirrors the ably-js Channels API but routes
 * channel subscriptions through the connection pool.
 */
export class BulkSubscriberChannels {
  private _pool: ConnectionPool;
  private _proxies: Map<string, ChannelProxy> = new Map();
  private _logger: Logger;

  constructor(pool: ConnectionPool, logger: Logger) {
    this._pool = pool;
    this._logger = logger;
  }

  /**
   * Get or create a channel proxy. The underlying ably-js channel is managed
   * by the connection pool.
   */
  get(name: string, _options?: Ably.ChannelOptions): ChannelProxy {
    let proxy = this._proxies.get(name);
    if (!proxy) {
      proxy = new ChannelProxy(name, this._pool, this._logger);
      this._proxies.set(name, proxy);
    }
    return proxy;
  }

  /**
   * Release a channel: unsubscribe from pool and remove proxy.
   */
  async release(name: string): Promise<void> {
    const proxy = this._proxies.get(name);
    if (proxy) {
      await proxy.detach();
      this._proxies.delete(name);
    }
  }
}

/**
 * A proxy for a single channel that delegates to the connection pool.
 * Provides attach/detach/subscribe/history in the style of ably-js RealtimeChannel.
 */
export class ChannelProxy {
  readonly name: string;
  private _pool: ConnectionPool;
  private _listeners: Set<Ably.messageCallback<Ably.InboundMessage>> = new Set();
  private _attached = false;
  private _logger: Logger;

  constructor(name: string, pool: ConnectionPool, logger: Logger) {
    this.name = name;
    this._pool = pool;
    this._logger = logger;
  }

  /**
   * Subscribe to messages on this channel. Implicitly attaches through the pool.
   */
  async subscribe(
    listener: Ably.messageCallback<Ably.InboundMessage>,
  ): Promise<void> {
    this._listeners.add(listener);

    if (!this._attached) {
      this._attached = true;

      // Create a fan-out listener for the pool
      const fanout: Ably.messageCallback<Ably.InboundMessage> = (msg) => {
        for (const cb of this._listeners) {
          try {
            cb(msg);
          } catch (err) {
            this._logger.error(`ChannelProxy[${this.name}]: listener error: ${err}`);
          }
        }
      };

      await this._pool.subscribeChannel(this.name, fanout);
    }
  }

  /**
   * Unsubscribe a specific listener. Does not detach the channel.
   */
  unsubscribe(listener: Ably.messageCallback<Ably.InboundMessage>): void {
    this._listeners.delete(listener);
  }

  /**
   * Detach the channel from the pool.
   */
  async detach(): Promise<void> {
    if (this._attached) {
      await this._pool.unsubscribeChannel(this.name);
      this._attached = false;
    }
    this._listeners.clear();
  }

  /**
   * Query message history. Delegates to the underlying ably-js channel
   * on whichever connection it's assigned to.
   */
  async history(
    params?: Ably.RealtimeHistoryParams,
  ): Promise<Ably.PaginatedResult<Ably.InboundMessage>> {
    const connection = this._pool.getConnectionForChannel(this.name);
    if (!connection) {
      throw new Error(`Channel ${this.name} is not attached to any connection`);
    }
    const channel = connection.client.channels.get(this.name);
    return channel.history(params);
  }
}
