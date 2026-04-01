import { BulkSubscriberClient } from "../../src";
import { LiveObjects } from "ably/liveobjects";

interface GroupOptions {
  channelGroup: string;
  ablyKey: string;
}

function createClient(ablyKey: string): BulkSubscriberClient {
  return new BulkSubscriberClient({
    key: ablyKey,
    plugins: { LiveObjects },
  });
}

export async function groupAdd(
  opts: GroupOptions,
  channels: string[],
): Promise<void> {
  const client = createClient(opts.ablyKey);
  await client.connection.once("connected");

  const group = client.channelGroups.get(opts.channelGroup);
  await group.addChannels(...channels);

  console.log(`Added ${channels.length} channel(s) to group "${opts.channelGroup}"`);
  for (const name of channels) {
    console.log(`  + ${name}`);
  }

  await client.close();
}

export async function groupRemove(
  opts: GroupOptions,
  channels: string[],
): Promise<void> {
  const client = createClient(opts.ablyKey);
  await client.connection.once("connected");

  const group = client.channelGroups.get(opts.channelGroup);
  await group.removeChannels(...channels);

  console.log(`Removed ${channels.length} channel(s) from group "${opts.channelGroup}"`);
  for (const name of channels) {
    console.log(`  - ${name}`);
  }

  await client.close();
}

export async function groupList(opts: GroupOptions): Promise<void> {
  const client = createClient(opts.ablyKey);
  await client.connection.once("connected");

  const group = client.channelGroups.get(opts.channelGroup);
  const channelNames = [...await group.channels()].sort();

  if (channelNames.length === 0) {
    console.log(`Group "${opts.channelGroup}" is empty`);
  } else {
    console.log(`Group "${opts.channelGroup}" (${channelNames.length} channels):`);
    for (const name of channelNames) {
      console.log(`  ${name}`);
    }
  }

  await client.close();
}
