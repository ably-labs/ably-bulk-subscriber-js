import type * as Ably from 'ably';

export type GroupMessageListener = (channelName: string, message: Ably.InboundMessage) => void;
