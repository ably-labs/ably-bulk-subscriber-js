import { publish } from './publish';
import { subscribe } from './subscribe';

const usage = `
Usage: npx ts-node examples/cli/index.ts <command> [options]

Commands:
  publish     Manage a channel group and publish messages to its channels
  subscribe   Subscribe to a channel group and log received messages

Options:
  --channel-group <name>     Channel group name (default: bulkExample)
  --num-channels <n>         Number of active channels (default: 500, publish only)
  --publish-rate <n>         Messages per second per channel (default: 1, publish only)
  --churn-interval <n>       Seconds between channel churn events (default: 5, publish only)

Environment:
  ABLY_KEY                   Ably API key (required)
`.trim();

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--') && i + 1 < argv.length) {
      const key = argv[i].slice(2);
      args[key] = argv[++i];
    }
  }
  return args;
}

async function main() {
  const command = process.argv[2];
  const args = parseArgs(process.argv.slice(3));

  const ablyKey = process.env.ABLY_KEY;
  if (!ablyKey) {
    console.error('Error: ABLY_KEY environment variable is required');
    process.exit(1);
  }

  const channelGroup = args['channel-group'] ?? 'bulkExample';

  switch (command) {
    case 'publish':
      await publish({
        channelGroup,
        numChannels: parseInt(args['num-channels'] ?? '500', 10),
        publishRate: parseFloat(args['publish-rate'] ?? '1'),
        churnInterval: parseFloat(args['churn-interval'] ?? '5'),
        ablyKey,
      });
      break;

    case 'subscribe':
      await subscribe({
        channelGroup,
        ablyKey,
      });
      break;

    default:
      console.log(usage);
      process.exit(command ? 1 : 0);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
