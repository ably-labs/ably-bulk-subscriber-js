import * as Ably from 'ably';
import { ConnectionPool, resolvePoolConfig } from '../transport/ConnectionPool';
import { BulkSubscriberChannels } from './BulkSubscriberChannels';
import { ChannelGroups } from './ChannelGroups';
import { Logger } from '../util/logger';
import type { BulkSubscriberOptions } from '../../types/BulkSubscriberOptions';

export class BulkSubscriberClient {
  readonly channels: BulkSubscriberChannels;
  readonly channelGroups: ChannelGroups;
  private _defaultClient: Ably.Realtime;
  private _pool: ConnectionPool;
  private _logger: Logger;

  constructor(options: BulkSubscriberOptions) {
    this._logger = new Logger(options.logLevel ?? 0, options.logHandler);

    // Create the default ably-js Realtime client
    this._defaultClient = new Ably.Realtime(options);

    // Build pool config from options
    const poolConfig = resolvePoolConfig(options);

    // Strip pool-specific options for connections created by the pool
    const { maxChannelsPerConnection, maxConnections, rebalanceTriggerOccupancy, rebalanceTargetOccupancy, ...clientOptions } = options;

    // Create connection pool with the default client
    this._pool = new ConnectionPool(
      this._defaultClient,
      clientOptions,
      poolConfig,
      this._logger,
    );

    // Create public API surfaces
    this.channels = new BulkSubscriberChannels(this._pool, this._logger);
    this.channelGroups = new ChannelGroups(this._pool, this._defaultClient, this._logger);
  }

  /**
   * The connection of the default ably-js client.
   */
  get connection(): Ably.Connection {
    return this._defaultClient.connection;
  }

  /**
   * The number of connections currently in the pool.
   */
  get connectionCount(): number {
    return this._pool.connectionCount;
  }

  /**
   * The total number of channels subscribed across all connections.
   */
  get totalChannels(): number {
    return this._pool.totalChannels;
  }

  /**
   * Close the bulk subscriber client. Releases all channel groups,
   * closes all pool connections, and closes the default client.
   */
  async close(): Promise<void> {
    await this.channelGroups.releaseAll();
    await this._pool.closeAll();
    this._defaultClient.close();
  }
}
