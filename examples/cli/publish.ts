import * as Ably from "ably";
import { LiveObjects } from "ably/liveobjects";

interface PublishOptions {
  channelGroup: string;
  numChannels: number;
  publishRate: number;
  churnInterval: number;
  ablyKey: string;
}

export async function publish(opts: PublishOptions): Promise<void> {
  const { channelGroup, numChannels, publishRate, churnInterval, ablyKey } =
    opts;

  // Realtime client for LiveObjects (managing the group map)
  const realtime = new Ably.Realtime({
    key: ablyKey,
    plugins: { LiveObjects },
  });

  // REST client for publishing messages
  const rest = new Ably.Rest({ key: ablyKey });

  await realtime.connection.once("connected");
  console.log("Connected to Ably");

  // Get the group channel and its root LiveMap
  const groupChannel = realtime.channels.get(channelGroup, {
    modes: ["OBJECT_PUBLISH", "OBJECT_SUBSCRIBE"],
  } as any);

  const root = await groupChannel.object.get();
  console.log(`Managing channel group "${channelGroup}"`);
  console.log(
    `Target channels: ${numChannels}, publish rate: ${publishRate}/s per channel, churn interval: ${churnInterval}s`,
  );

  // Track active channels in order of creation
  const activeChannels: string[] = [];
  let nextIdx = 0;

  // --- Channel churn ---

  const churnIntervalMs = churnInterval * 1000;

  const churnTimer = setInterval(async () => {
    const channelName = `${channelGroup}-${nextIdx++}`;

    // If at capacity, retire the oldest channel
    if (activeChannels.length >= numChannels) {
      const retired = activeChannels.shift()!;
      try {
        await root.remove(retired);
        console.log(`Retired channel: ${retired}`);
      } catch (err) {
        console.error(`Error retiring channel ${retired}:`, err);
      }
    }

    // Add the new channel to the group map
    try {
      await root.set(channelName, "{}");
      activeChannels.push(channelName);
      console.log(
        `Created channel: ${channelName} (active: ${activeChannels.length})`,
      );
    } catch (err) {
      console.error(`Error creating channel ${channelName}:`, err);
    }
  }, churnIntervalMs);

  // --- Message publishing ---

  let publishCount = 0;
  const publishIntervalMs = 1000 / publishRate;

  const publishTimer = setInterval(async () => {
    for (const channelName of activeChannels) {
      const payload = randomPayload(64);
      try {
        const channel = rest.channels.get(channelName);
        await channel.publish("message", payload);
        publishCount++;
      } catch (err) {
        console.error(`Error publishing to ${channelName}:`, err);
      }
    }
  }, publishIntervalMs);

  // --- Periodic stats logging ---

  const statsIntervalSecs = 5;
  const statsTimer = setInterval(() => {
    const rate = (publishCount / statsIntervalSecs).toFixed(1);
    console.log(
      `[stats] ${publishCount} msgs published in ${statsIntervalSecs}s (${rate} msg/s) across ${activeChannels.length} channels`,
    );
    publishCount = 0;
  }, statsIntervalSecs * 1000);

  // --- Graceful shutdown on Ctrl-C ---

  const shutdown = async () => {
    console.log("\nShutting down...");
    clearInterval(churnTimer);
    clearInterval(publishTimer);
    clearInterval(statsTimer);

    // Remove all channels from the group map (including any leaked from prior runs)
    const removes = [...root.keys()].map((key) =>
      root.remove(key as string).catch((err: unknown) => {
        console.error(`Error cleaning up channel ${key}:`, err);
      }),
    );
    await Promise.all(removes);
    activeChannels.length = 0;

    realtime.close();
    console.log("Done");
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

function randomPayload(bytes: number): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < bytes; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}
