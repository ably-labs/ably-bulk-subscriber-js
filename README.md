# ably-bulk-subscriber

A TypeScript client library for subscribing to large, dynamically managed collections of [Ably](https://ably.com/) channels.

## Overview

When you need to subscribe to a large number of channels whose membership changes over time, managing individual channel subscriptions and connections becomes complex. This library handles that complexity for you.

A **channel group** is a named collection of channels whose membership is defined by a [LiveObjects](https://ably.com/docs/liveobjects) LiveMap on an Ably channel. The keys of the root map are the names of the channels in the group. When keys are added or removed from the map, the library automatically subscribes to or unsubscribes from the corresponding channels.

Behind the scenes, the library maintains a **pool of Ably connections** and distributes channel subscriptions across them, respecting configurable limits on channels per connection and total connections. When channels are removed and connection utilisation drops, the library **rebalances** by consolidating channels onto fewer connections and closing idle ones. Channel reassignment uses Ably's channel serial mechanism so that no messages are lost during the move.

The library also exposes a `channels` map that mirrors the standard ably-js API, so you can subscribe to individual channels through the same connection pool.

## Installation

```bash
npm install @ably/ably-bulk-subscriber
```

## Usage

```typescript
import { BulkSubscriberClient } from 'ably-bulk-subscriber';

const client = new BulkSubscriberClient({
  key: 'your-ably-api-key',
  // Optional pool configuration:
  // maxChannelsPerConnection: 200,
  // maxConnections: 100,
  // rebalanceTriggerOccupancy: 0.4,
  // rebalanceTargetOccupancy: 0.8,
});

// Subscribe to a channel group.
// The group's membership is defined by the root LiveMap on the
// channel named "english-premiership-fixtures".
const group = client.channelGroups.get('english-premiership-fixtures');

await group.subscribe((channelName, message) => {
  console.log(`[${channelName}]`, message.name, message.data);
});

// You can also subscribe to individual channels through the pool.
const channel = client.channels.get('some-channel');
await channel.subscribe((message) => {
  console.log(message.data);
});

// When done:
await client.close();
```

## Example CLI

An example CLI is included that demonstrates the library. All commands require the `ABLY_KEY` environment variable.

The **publisher** creates channels, adds them to a LiveObjects LiveMap, and publishes messages with random payloads. It periodically churns channels in and out, retiring the oldest when the target count is reached. On shutdown it cleans up all map state.

The **subscriber** uses `BulkSubscriberClient` with 20 channels per connection, logs channel additions and removals, and prints message throughput stats every 5 seconds.

The **group management** commands let you add, remove, and list channels in a group using the Ably REST API.

```bash
# Start a publisher with 40 channels, churning one every 5 seconds
ABLY_KEY=your-key npm run example:publish -- \
  --channel-group myGroup --num-channels 40 --churn-interval 5

# In another terminal, subscribe to the same group
ABLY_KEY=your-key npm run example:subscribe -- --channel-group myGroup

# Add channels to a group
ABLY_KEY=your-key npm run example:group-add -- \
  --channel-group myGroup channel-1 channel-2 channel-3

# Remove channels from a group
ABLY_KEY=your-key npm run example:group-remove -- \
  --channel-group myGroup channel-1

# List channels in a group
ABLY_KEY=your-key npm run example:group-list -- --channel-group myGroup
```

## Managing Channel Groups

A channel group's membership is defined by the keys of the root [LiveMap](https://ably.com/docs/liveobjects) on its channel. You can manage this membership using the Ably REST SDK's LiveObjects API.

```typescript
import * as Ably from 'ably';
import { LiveObjects } from 'ably/liveobjects';

const rest = new Ably.Rest({ key: 'your-ably-api-key', plugins: { LiveObjects } });
const channel = rest.channels.get('english-premiership-fixtures');

// Add a channel to the group
await channel.object.publish({
  path: '',
  mapSet: { key: 'arsenal-v-chelsea', value: { string: '{}' } },
});

// Remove a channel from the group
await channel.object.publish({
  path: '',
  mapRemove: { key: 'arsenal-v-chelsea' },
});

// List channels in the group
const result = await channel.object.get();
const rootMap = result.objects[0];
const channelNames = Object.keys(rootMap.map.entries);
console.log('Channels in group:', channelNames);
```

Operations can be batched atomically by passing an array:

```typescript
await channel.object.publish([
  { path: '', mapSet: { key: 'liverpool-v-everton', value: { string: '{}' } } },
  { path: '', mapSet: { key: 'spurs-v-west-ham', value: { string: '{}' } } },
  { path: '', mapRemove: { key: 'arsenal-v-chelsea' } },
]);
```

## Contribute

Read the [CONTRIBUTING.md](./CONTRIBUTING.md) guidelines to contribute to Ably.

---

## Support, feedback, and troubleshooting

For help or technical support, visit Ably's [support page](https://ably.com/support) or [GitHub Issues](https://github.com/ably/ably-bulk-subscriber-js/issues) for community-reported bugs and discussions.
