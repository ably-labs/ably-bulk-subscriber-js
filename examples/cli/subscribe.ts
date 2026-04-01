import { BulkSubscriberClient } from "../../src";
import { LiveObjects } from "ably/liveobjects";

interface SubscribeOptions {
  channelGroup: string;
  ablyKey: string;
}

export async function subscribe(opts: SubscribeOptions): Promise<void> {
  const { channelGroup, ablyKey } = opts;

  const client = new BulkSubscriberClient({
    key: ablyKey,
    plugins: { LiveObjects },
    maxChannelsPerConnection: 20,
  });

  await client.connection.once("connected");
  console.log("Connected to Ably");

  const group = client.channelGroups.get(channelGroup);

  // Stats tracking
  let messageCount = 0;
  const channelsWithMessages = new Set<string>();

  await group.subscribe((channelName, message) => {
    messageCount++;
    channelsWithMessages.add(channelName);
  });

  console.log(
    `Subscribed to channel group "${channelGroup}" (max 20 channels/connection)`,
  );

  // Log channel add/remove events
  // We observe these by polling the group's channel set
  let lastChannels = new Set<string>();

  const membershipTimer = setInterval(async () => {
    const current = await group.channels();

    for (const ch of current) {
      if (!lastChannels.has(ch)) {
        console.log(`Channel added: ${ch}`);
      }
    }

    for (const ch of lastChannels) {
      if (!current.has(ch)) {
        console.log(`Channel removed: ${ch}`);
      }
    }

    lastChannels = new Set(current);
  }, 500);

  // Periodic stats logging
  const statsTimer = setInterval(() => {
    console.log(
      `[stats] ${messageCount} messages received across ${channelsWithMessages.size} channels in last 5s`,
    );
    messageCount = 0;
    channelsWithMessages.clear();
  }, 5000);

  // Graceful shutdown on Ctrl-C
  const shutdown = async () => {
    console.log("\nShutting down...");
    clearInterval(membershipTimer);
    clearInterval(statsTimer);
    await client.close();
    console.log("Done");
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
