import * as Ably from 'ably';
import { ManagedConnection } from './ManagedConnection';
import { Logger } from '../util/logger';
import {
  MAX_CHANNELS_PER_CONNECTION,
  MAX_CONNECTIONS,
  REBALANCE_TRIGGER_OCCUPANCY,
  REBALANCE_TARGET_OCCUPANCY,
} from '../../constants/defaults';
import type { PoolOptions } from '../../types/BulkSubscriberOptions';

export interface PoolConfig {
  maxChannelsPerConnection: number;
  maxConnections: number;
  rebalanceTriggerOccupancy: number;
  rebalanceTargetOccupancy: number;
}

export function resolvePoolConfig(options: PoolOptions): PoolConfig {
  return {
    maxChannelsPerConnection: options.maxChannelsPerConnection ?? MAX_CHANNELS_PER_CONNECTION,
    maxConnections: options.maxConnections ?? MAX_CONNECTIONS,
    rebalanceTriggerOccupancy: options.rebalanceTriggerOccupancy ?? REBALANCE_TRIGGER_OCCUPANCY,
    rebalanceTargetOccupancy: options.rebalanceTargetOccupancy ?? REBALANCE_TARGET_OCCUPANCY,
  };
}

export class ConnectionPool {
  private _connections: ManagedConnection[] = [];
  private _defaultConnection: ManagedConnection;
  private _channelToConnection: Map<string, ManagedConnection> = new Map();
  private _config: PoolConfig;
  private _clientOptions: Ably.ClientOptions;
  private _rebalanceInProgress = false;
  private _rebalancePending = false;
  private _logger: Logger;

  constructor(
    defaultClient: Ably.Realtime,
    clientOptions: Ably.ClientOptions,
    config: PoolConfig,
    logger: Logger,
  ) {
    this._config = config;
    this._clientOptions = clientOptions;
    this._logger = logger;

    this._defaultConnection = new ManagedConnection(
      defaultClient,
      true,
      config.maxChannelsPerConnection,
      logger,
    );
    this._connections.push(this._defaultConnection);
  }

  get totalChannels(): number {
    return this._channelToConnection.size;
  }

  get connectionCount(): number {
    return this._connections.length;
  }

  /**
   * Subscribe a channel: find a connection with capacity, attach the channel,
   * and register the message listener.
   */
  async subscribeChannel(
    name: string,
    listener: Ably.messageCallback<Ably.InboundMessage>,
  ): Promise<void> {
    if (this._channelToConnection.has(name)) {
      this._logger.warn(`Channel ${name} is already subscribed`);
      return;
    }

    const connection = this._findConnectionWithCapacity();
    if (!connection) {
      throw new Error(
        `Cannot subscribe to channel ${name}: all ${this._config.maxConnections} connections are at capacity`,
      );
    }

    await connection.attachChannel(name, listener);
    this._channelToConnection.set(name, connection);
    this._logger.info(
      `Subscribed channel ${name} on connection ${this._connections.indexOf(connection)} ` +
      `(${connection.channelCount}/${this._config.maxChannelsPerConnection})`,
    );
  }

  /**
   * Unsubscribe and detach a channel. Triggers rebalance check if occupancy
   * drops below the trigger threshold.
   */
  async unsubscribeChannel(name: string): Promise<void> {
    const connection = this._channelToConnection.get(name);
    if (!connection) {
      this._logger.warn(`Channel ${name} is not subscribed`);
      return;
    }

    await connection.detachChannel(name);
    this._channelToConnection.delete(name);

    this._logger.info(
      `Unsubscribed channel ${name} (connection now at ${connection.channelCount}/${this._config.maxChannelsPerConnection})`,
    );

    this._checkRebalanceTrigger();
  }

  /**
   * Get the connection a channel is currently assigned to.
   */
  getConnectionForChannel(name: string): ManagedConnection | undefined {
    return this._channelToConnection.get(name);
  }

  /**
   * Rebalance: consolidate channels from low-occupancy connections onto
   * higher-occupancy connections, then close empty non-default connections.
   */
  async rebalance(): Promise<void> {
    if (this._rebalanceInProgress) {
      this._rebalancePending = true;
      return;
    }

    this._rebalanceInProgress = true;
    this._rebalancePending = false;
    this._logger.info('Starting rebalance');

    try {
      await this._doRebalance();
    } finally {
      this._rebalanceInProgress = false;
    }

    // Re-trigger if occupancy changed during rebalance
    if (this._rebalancePending) {
      this._rebalancePending = false;
      await this.rebalance();
    }
  }

  /**
   * Shut down all connections. Detaches all channels first.
   */
  async closeAll(): Promise<void> {
    // Detach all channels
    const detachPromises: Promise<void>[] = [];
    for (const name of this._channelToConnection.keys()) {
      detachPromises.push(this.unsubscribeChannel(name));
    }
    await Promise.all(detachPromises);

    // Close non-default connections
    for (const conn of this._connections) {
      if (!conn.isDefault) {
        conn.close();
      }
    }
    this._connections = [this._defaultConnection];
  }

  // --- Private ---

  /**
   * Find the best connection to assign a new channel to.
   * Prefers the highest-occupancy connection that still has capacity,
   * to pack channels densely and minimize connection count.
   * Creates a new connection if all are full.
   */
  private _findConnectionWithCapacity(): ManagedConnection | null {
    // Sort by occupancy descending; pick the first with capacity
    const sorted = [...this._connections].sort((a, b) => b.occupancy - a.occupancy);
    for (const conn of sorted) {
      if (conn.hasCapacity) {
        return conn;
      }
    }

    // All full -- try to create a new connection
    if (this._connections.length >= this._config.maxConnections) {
      return null;
    }

    return this._createConnection();
  }

  private _createConnection(): ManagedConnection {
    const client = new Ably.Realtime(this._clientOptions);
    const conn = new ManagedConnection(
      client,
      false,
      this._config.maxChannelsPerConnection,
      this._logger,
    );
    this._connections.push(conn);
    this._logger.info(`Created new connection (total: ${this._connections.length})`);
    return conn;
  }

  /**
   * Check if any non-default connection's occupancy is below the trigger threshold.
   * If so, start a rebalance.
   */
  private _checkRebalanceTrigger(): void {
    const shouldRebalance = this._connections.some(
      (conn) =>
        !conn.isDefault &&
        conn.channelCount > 0 &&
        conn.occupancy < this._config.rebalanceTriggerOccupancy,
    );

    if (shouldRebalance) {
      // Fire and forget -- rebalance is async
      this.rebalance().catch((err) => {
        this._logger.error(`Rebalance failed: ${err}`);
      });
    }
  }

  /**
   * Core rebalance logic:
   * 1. Sort connections by occupancy ascending
   * 2. From the lowest-occupancy non-default connection, reassign channels
   *    to the highest-occupancy connection with spare capacity
   * 3. Close empty non-default connections
   */
  private async _doRebalance(): Promise<void> {
    // Build a list of channels to reassign, starting from lowest-occupancy source connections
    const sources = this._connections
      .filter((c) => !c.isDefault && c.channelCount > 0)
      .sort((a, b) => a.occupancy - b.occupancy);

    for (const source of sources) {
      const channelNames = [...source.channelNames];
      for (const channelName of channelNames) {
        const target = this._findRebalanceTarget(source);
        if (!target) {
          // No target with capacity -- can't move this channel
          this._logger.debug(`No rebalance target for channel ${channelName}`);
          break;
        }

        await this._reassignChannel(channelName, source, target);
      }
    }

    // Close empty non-default connections
    this._connections = this._connections.filter((conn) => {
      if (!conn.isDefault && conn.channelCount === 0) {
        conn.close();
        this._logger.info('Removed empty non-default connection');
        return false;
      }
      return true;
    });

    this._logger.info(
      `Rebalance complete: ${this._connections.length} connections, ${this.totalChannels} channels`,
    );
  }

  /**
   * Find the best target for rebalance: the highest-occupancy connection with spare capacity,
   * excluding the source. Target's post-reassignment occupancy should not exceed the target threshold.
   */
  private _findRebalanceTarget(exclude: ManagedConnection): ManagedConnection | null {
    const maxChannelsAfterRebalance = Math.floor(
      this._config.maxChannelsPerConnection * this._config.rebalanceTargetOccupancy,
    );

    const candidates = this._connections
      .filter((c) => c !== exclude && c.channelCount < maxChannelsAfterRebalance)
      .sort((a, b) => b.occupancy - a.occupancy);

    return candidates[0] ?? null;
  }

  /**
   * Reassign a single channel from source to target connection.
   * Reads the channel serial from source, detaches, then attaches on target
   * with the serial for seamless resumption.
   */
  private async _reassignChannel(
    channelName: string,
    source: ManagedConnection,
    target: ManagedConnection,
  ): Promise<void> {
    const listener = source.getListener(channelName);
    if (!listener) {
      this._logger.warn(`No listener found for channel ${channelName} during reassignment`);
      return;
    }

    // Get serial before detaching
    const serial = source.getChannelSerial(channelName);

    // Detach from source
    await source.detachChannel(channelName);

    // Attach on target with serial for continuity
    await target.attachChannel(channelName, listener, serial);

    // Update the mapping
    this._channelToConnection.set(channelName, target);

    this._logger.debug(
      `Reassigned channel ${channelName} (serial: ${serial ?? 'none'})`,
    );
  }
}
