import { publish } from './publish';
import { subscribe } from './subscribe';
import { groupAdd, groupRemove, groupList } from './group';

const usage = `
Usage: npx ts-node examples/cli/index.ts <command> [options]

Commands:
  publish     Manage a channel group and publish messages to its channels
  subscribe   Subscribe to a channel group and log received messages
  group-add   Add channels to a group
  group-remove Remove channels from a group
  group-list  List channels in a group

Options:
  --channel-group <name>     Channel group name (default: bulkExample)
  --num-channels <n>         Number of active channels (default: 500, publish only)
  --publish-rate <n>         Messages per second per channel (default: 1, publish only)
  --churn-interval <n>       Seconds between channel churn events (default: 5, publish only)

  group-add / group-remove take channel names as positional arguments after the options.

Environment:
  ABLY_KEY                   Ably API key (required)
`.trim();

function parseArgs(argv: string[]): { named: Record<string, string>; positional: string[] } {
  const named: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--') && i + 1 < argv.length) {
      const key = argv[i].slice(2);
      named[key] = argv[++i];
    } else {
      positional.push(argv[i]);
    }
  }
  return { named, positional };
}

async function main() {
  const command = process.argv[2];
  const { named: args, positional } = parseArgs(process.argv.slice(3));

  const ablyKey = process.env.ABLY_KEY;
  if (!ablyKey) {
    console.error('Error: ABLY_KEY environment variable is required');
    process.exit(1);
  }

  const channelGroup = args['channel-group'] ?? 'bulkExample';
  const groupOpts = { channelGroup, ablyKey };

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

    case 'group-add':
      if (positional.length === 0) {
        console.error('Error: group-add requires at least one channel name');
        process.exit(1);
      }
      await groupAdd(groupOpts, positional);
      break;

    case 'group-remove':
      if (positional.length === 0) {
        console.error('Error: group-remove requires at least one channel name');
        process.exit(1);
      }
      await groupRemove(groupOpts, positional);
      break;

    case 'group-list':
      await groupList(groupOpts);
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
