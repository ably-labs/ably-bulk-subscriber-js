import * as Ably from 'ably';
import { GroupMembershipTracker } from './GroupMembershipTracker';
import { ConnectionPool } from '../transport/ConnectionPool';
import { Logger } from '../util/logger';
import type { GroupMessageListener } from '../../types/listeners';

export class ChannelGroup {
  readonly name: string;
  private _tracker: GroupMembershipTracker;
  private _pool: ConnectionPool;
  private _subscribers: Set<GroupMessageListener> = new Set();
  private _channelListeners: Map<string, Ably.messageCallback<Ably.InboundMessage>> = new Map();
  private _logger: Logger;
  private _started = false;

  constructor(
    name: string,
    pool: ConnectionPool,
    defaultClient: Ably.Realtime,
    logger: Logger,
  ) {
    this.name = name;
    this._pool = pool;
    this._logger = logger;

    this._tracker = new GroupMembershipTracker(
      defaultClient,
      name,
      {
        onAdded: (channelName: string) => this._onChannelAdded(channelName),
        onRemoved: (channelName: string) => this._onChannelRemoved(channelName),
      },
      logger,
    );
  }

  /**
   * Subscribe to all messages across the group's channels.
   * The callback receives the channel name and the message.
   * Starts tracking group membership on first subscription.
   */
  async subscribe(listener: GroupMessageListener): Promise<void> {
    this._subscribers.add(listener);
    await this._ensureStarted();
  }

  /**
   * Unsubscribe a specific listener.
   */
  unsubscribe(listener: GroupMessageListener): void {
    this._subscribers.delete(listener);
  }

  /**
   * Get the current set of channel names in this group.
   * Starts tracking group membership if not already started.
   */
  async channels(): Promise<ReadonlySet<string>> {
    await this._ensureStarted();
    return this._tracker.channelNames;
  }

  private async _ensureStarted(): Promise<void> {
    if (!this._started) {
      this._started = true;
      await this._tracker.start();
    }
  }

  /**
   * Add one or more channels to the group's LiveMap.
   * Requires OBJECT_PUBLISH capability on the group channel.
   */
  async addChannels(...channelNames: string[]): Promise<void> {
    await this._ensureStarted();

    const ops = channelNames.map((name) => ({
      path: '',
      mapSet: { key: name, value: { string: '{}' } },
    }));

    await this._tracker.channel!.object.publish(ops);
    this._logger.info(
      `ChannelGroup[${this.name}]: added ${channelNames.length} channel(s)`,
    );
  }

  /**
   * Remove one or more channels from the group's LiveMap.
   * Requires OBJECT_PUBLISH capability on the group channel.
   */
  async removeChannels(...channelNames: string[]): Promise<void> {
    await this._ensureStarted();

    const ops = channelNames.map((name) => ({
      path: '',
      mapRemove: { key: name },
    }));

    await this._tracker.channel!.object.publish(ops);
    this._logger.info(
      `ChannelGroup[${this.name}]: removed ${channelNames.length} channel(s)`,
    );
  }

  /**
   * Tear down: unsubscribe all channels, stop tracking.
   */
  async dispose(): Promise<void> {
    // Unsubscribe all channels from the pool
    const unsubPromises: Promise<void>[] = [];
    for (const channelName of this._channelListeners.keys()) {
      unsubPromises.push(this._pool.unsubscribeChannel(channelName));
    }
    await Promise.all(unsubPromises);

    this._channelListeners.clear();
    this._subscribers.clear();

    await this._tracker.stop();
    this._started = false;
  }

  // --- Private ---

  private _onChannelAdded(channelName: string): void {
    if (this._channelListeners.has(channelName)) return;

    // Create a per-channel listener that fans out to all subscribers
    const listener: Ably.messageCallback<Ably.InboundMessage> = (msg) => {
      for (const cb of this._subscribers) {
        try {
          cb(channelName, msg);
        } catch (err) {
          this._logger.error(
            `ChannelGroup[${this.name}]: subscriber error on ${channelName}: ${err}`,
          );
        }
      }
    };

    this._channelListeners.set(channelName, listener);

    // Subscribe through the pool (async, fire-and-forget with error logging)
    this._pool.subscribeChannel(channelName, listener).catch((err) => {
      this._logger.error(
        `ChannelGroup[${this.name}]: failed to subscribe to ${channelName}: ${err}`,
      );
    });
  }

  private _onChannelRemoved(channelName: string): void {
    if (!this._channelListeners.has(channelName)) return;

    this._channelListeners.delete(channelName);

    this._pool.unsubscribeChannel(channelName).catch((err) => {
      this._logger.error(
        `ChannelGroup[${this.name}]: failed to unsubscribe from ${channelName}: ${err}`,
      );
    });
  }
}
