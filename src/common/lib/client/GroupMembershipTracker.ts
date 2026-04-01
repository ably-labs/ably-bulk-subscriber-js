import * as Ably from 'ably';
import type { Subscription } from 'ably';
import type { LiveMapPathObject } from 'ably/liveobjects';
import { Logger } from '../util/logger';

export interface GroupMembershipListeners {
  onAdded: (channelName: string) => void;
  onRemoved: (channelName: string) => void;
}

export class GroupMembershipTracker {
  private _groupName: string;
  private _defaultClient: Ably.Realtime;
  private _listeners: GroupMembershipListeners;
  private _currentKeys: Set<string> = new Set();
  private _channel: Ably.RealtimeChannel | null = null;
  private _root: LiveMapPathObject | null = null;
  private _subscription: Subscription | null = null;
  private _logger: Logger;

  constructor(
    defaultClient: Ably.Realtime,
    groupName: string,
    listeners: GroupMembershipListeners,
    logger: Logger,
  ) {
    this._defaultClient = defaultClient;
    this._groupName = groupName;
    this._listeners = listeners;
    this._logger = logger;
  }

  get channelNames(): ReadonlySet<string> {
    return this._currentKeys;
  }

  get channel(): Ably.RealtimeChannel | null {
    return this._channel;
  }

  /**
   * Start tracking group membership. Gets the root LiveMap, reads initial keys,
   * and subscribes to changes.
   */
  async start(): Promise<void> {
    this._channel = this._defaultClient.channels.get(this._groupName, {
      modes: ['OBJECT_SUBSCRIBE', 'OBJECT_PUBLISH'],
    } as any);

    // Get the root PathObject (a LiveMap whose keys are channel names)
    this._root = await this._channel.object.get();

    // Read initial keys
    for (const key of this._root.keys()) {
      const channelName = key as string;
      this._currentKeys.add(channelName);
      this._listeners.onAdded(channelName);
    }

    this._logger.info(
      `GroupMembershipTracker[${this._groupName}]: initial keys: ${this._currentKeys.size}`,
    );

    // Subscribe to changes at depth 1 (only root-level map mutations)
    this._subscription = this._root.subscribe(
      () => {
        this._syncKeys();
      },
      { depth: 1 },
    );
  }

  /**
   * Stop tracking. Unsubscribe from LiveObjects and detach the channel.
   */
  async stop(): Promise<void> {
    if (this._subscription) {
      this._subscription.unsubscribe();
      this._subscription = null;
    }

    if (this._channel) {
      await this._channel.detach();
      this._defaultClient.channels.release(this._groupName);
      this._channel = null;
    }

    this._root = null;
    this._currentKeys.clear();
    this._logger.info(`GroupMembershipTracker[${this._groupName}]: stopped`);
  }

  /**
   * Re-read the root map keys and diff against the tracked set.
   */
  private _syncKeys(): void {
    if (!this._root) return;

    const latestKeys = new Set<string>();
    for (const key of this._root.keys()) {
      latestKeys.add(key as string);
    }

    // Detect additions
    for (const key of latestKeys) {
      if (!this._currentKeys.has(key)) {
        this._currentKeys.add(key);
        this._logger.debug(`GroupMembershipTracker[${this._groupName}]: added ${key}`);
        this._listeners.onAdded(key);
      }
    }

    // Detect removals
    for (const key of this._currentKeys) {
      if (!latestKeys.has(key)) {
        this._currentKeys.delete(key);
        this._logger.debug(`GroupMembershipTracker[${this._groupName}]: removed ${key}`);
        this._listeners.onRemoved(key);
      }
    }
  }
}
