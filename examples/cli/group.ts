import * as Ably from "ably";
import { LiveObjects } from "ably/liveobjects";

interface GroupOptions {
  channelGroup: string;
  ablyKey: string;
}

export async function groupAdd(
  opts: GroupOptions,
  channels: string[],
): Promise<void> {
  const rest = new Ably.Rest({ key: opts.ablyKey, plugins: { LiveObjects } });
  const channel = rest.channels.get(opts.channelGroup);

  const ops = channels.map((name) => ({
    path: "",
    mapSet: { key: name, value: { string: "{}" } },
  }));

  await channel.object.publish(ops);
  console.log(`Added ${channels.length} channel(s) to group "${opts.channelGroup}"`);
  for (const name of channels) {
    console.log(`  + ${name}`);
  }
}

export async function groupRemove(
  opts: GroupOptions,
  channels: string[],
): Promise<void> {
  const rest = new Ably.Rest({ key: opts.ablyKey, plugins: { LiveObjects } });
  const channel = rest.channels.get(opts.channelGroup);

  const ops = channels.map((name) => ({
    path: "",
    mapRemove: { key: name },
  }));

  await channel.object.publish(ops);
  console.log(`Removed ${channels.length} channel(s) from group "${opts.channelGroup}"`);
  for (const name of channels) {
    console.log(`  - ${name}`);
  }
}

export async function groupList(opts: GroupOptions): Promise<void> {
  const rest = new Ably.Rest({ key: opts.ablyKey, plugins: { LiveObjects } });
  const channel = rest.channels.get(opts.channelGroup);

  const result = await channel.object.get();

  if (result === null || typeof result !== "object" || result instanceof ArrayBuffer || Buffer.isBuffer(result) || Object.keys(result).length === 0) {
    console.log(`Group "${opts.channelGroup}" is empty`);
    return;
  }

  const channelNames = Object.keys(result).sort();
  console.log(`Group "${opts.channelGroup}" (${channelNames.length} channels):`);
  for (const name of channelNames) {
    console.log(`  ${name}`);
  }
}
