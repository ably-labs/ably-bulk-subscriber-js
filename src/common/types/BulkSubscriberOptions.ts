import type * as Ably from 'ably';

export interface PoolOptions {
  maxChannelsPerConnection?: number;
  maxConnections?: number;
  rebalanceTriggerOccupancy?: number;
  rebalanceTargetOccupancy?: number;
}

export interface BulkSubscriberOptions extends Ably.ClientOptions, PoolOptions {}
