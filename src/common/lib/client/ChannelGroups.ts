import * as Ably from 'ably';
import { ChannelGroup } from './ChannelGroup';
import { ConnectionPool } from '../transport/ConnectionPool';
import { Logger } from '../util/logger';
import type { ChannelGroupOptions } from '../../types/ChannelGroupOptions';

export class ChannelGroups {
  private _groups: Map<string, ChannelGroup> = new Map();
  private _pool: ConnectionPool;
  private _defaultClient: Ably.Realtime;
  private _logger: Logger;

  constructor(pool: ConnectionPool, defaultClient: Ably.Realtime, logger: Logger) {
    this._pool = pool;
    this._defaultClient = defaultClient;
    this._logger = logger;
  }

  /**
   * Get or create a channel group by name.
   */
  get(name: string, _options?: ChannelGroupOptions): ChannelGroup {
    let group = this._groups.get(name);
    if (!group) {
      group = new ChannelGroup(name, this._pool, this._defaultClient, this._logger);
      this._groups.set(name, group);
    }
    return group;
  }

  /**
   * Release a channel group: dispose and remove it.
   */
  async release(name: string): Promise<void> {
    const group = this._groups.get(name);
    if (group) {
      await group.dispose();
      this._groups.delete(name);
    }
  }

  /**
   * Release all channel groups.
   */
  async releaseAll(): Promise<void> {
    const releases = [...this._groups.keys()].map((name) => this.release(name));
    await Promise.all(releases);
  }
}
