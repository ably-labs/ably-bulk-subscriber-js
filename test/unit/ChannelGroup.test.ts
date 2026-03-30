import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ChannelGroup } from '../../src/common/lib/client/ChannelGroup';
import { createMockAblyRealtime } from '../mocks/MockAblyRealtime';
import { Logger } from '../../src/common/lib/util/logger';

// Mock the ConnectionPool
function createMockPool() {
  const subscribedChannels = new Map<string, (...args: any[]) => void>();

  return {
    subscribeChannel: vi.fn(async (name: string, listener: (...args: any[]) => void) => {
      subscribedChannels.set(name, listener);
    }),
    unsubscribeChannel: vi.fn(async (name: string) => {
      subscribedChannels.delete(name);
    }),
    getConnectionForChannel: vi.fn(),
    // Test helper
    _subscribedChannels: subscribedChannels,
    _emitMessage(channelName: string, msg: any) {
      const listener = subscribedChannels.get(channelName);
      if (listener) listener(msg);
    },
  };
}

describe('ChannelGroup', () => {
  let mockClient: ReturnType<typeof createMockAblyRealtime>;
  let mockPool: ReturnType<typeof createMockPool>;
  let logger: Logger;

  beforeEach(() => {
    mockClient = createMockAblyRealtime();
    mockPool = createMockPool();
    logger = new Logger(0);
  });

  function createGroup(name = 'test-group') {
    return new ChannelGroup(name, mockPool as any, mockClient as any, logger);
  }

  describe('subscribe', () => {
    it('should start tracking on first subscription', async () => {
      const group = createGroup();
      const callback = vi.fn();

      await group.subscribe(callback);

      // Should have accessed the group channel's LiveObjects
      expect(mockClient.channels.get).toHaveBeenCalledWith('test-group', expect.any(Object));
    });

    it('should not re-start tracking on subsequent subscriptions', async () => {
      const group = createGroup();

      await group.subscribe(vi.fn());
      const callCount = mockClient.channels.get.mock.calls.length;

      await group.subscribe(vi.fn());
      // channels.get is called once for the group channel (LiveObjects),
      // not again for the second subscribe
      expect(mockClient.channels.get.mock.calls.length).toBe(callCount);
    });

    it('should fan out messages to all subscribers', async () => {
      const group = createGroup();
      const cb1 = vi.fn();
      const cb2 = vi.fn();

      await group.subscribe(cb1);
      await group.subscribe(cb2);

      // Simulate a channel being added to the group
      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._emitMapSet('ch1');

      // Wait for async pool subscription
      await vi.waitFor(() => {
        expect(mockPool.subscribeChannel).toHaveBeenCalledWith('ch1', expect.any(Function));
      });

      // Emit a message through the pool
      const msg = { data: 'hello', name: 'test' };
      mockPool._emitMessage('ch1', msg);

      expect(cb1).toHaveBeenCalledWith('ch1', msg);
      expect(cb2).toHaveBeenCalledWith('ch1', msg);
    });
  });

  describe('unsubscribe', () => {
    it('should remove the callback', async () => {
      const group = createGroup();
      const cb = vi.fn();

      await group.subscribe(cb);

      // Trigger a channel add
      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._emitMapSet('ch1');

      await vi.waitFor(() => {
        expect(mockPool.subscribeChannel).toHaveBeenCalledWith('ch1', expect.any(Function));
      });

      group.unsubscribe(cb);

      // Messages should no longer reach the callback
      mockPool._emitMessage('ch1', { data: 'test' });
      expect(cb).not.toHaveBeenCalled();
    });
  });

  describe('channel membership changes', () => {
    it('should subscribe to pool when channel is added to group', async () => {
      const group = createGroup();
      await group.subscribe(vi.fn());

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._emitMapSet('new-channel');

      await vi.waitFor(() => {
        expect(mockPool.subscribeChannel).toHaveBeenCalledWith('new-channel', expect.any(Function));
      });
    });

    it('should unsubscribe from pool when channel is removed from group', async () => {
      const group = createGroup();
      await group.subscribe(vi.fn());

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();

      // Add then remove
      root._emitMapSet('temp-channel');
      await vi.waitFor(() => {
        expect(mockPool.subscribeChannel).toHaveBeenCalledWith('temp-channel', expect.any(Function));
      });

      root._emitMapRemove('temp-channel');
      await vi.waitFor(() => {
        expect(mockPool.unsubscribeChannel).toHaveBeenCalledWith('temp-channel');
      });
    });
  });

  describe('dispose', () => {
    it('should unsubscribe all channels and stop tracking', async () => {
      const group = createGroup();
      await group.subscribe(vi.fn());

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._emitMapSet('ch1');
      root._emitMapSet('ch2');

      await vi.waitFor(() => {
        expect(mockPool.subscribeChannel).toHaveBeenCalledTimes(2);
      });

      await group.dispose();

      expect(mockPool.unsubscribeChannel).toHaveBeenCalledWith('ch1');
      expect(mockPool.unsubscribeChannel).toHaveBeenCalledWith('ch2');
      expect(group.channels.size).toBe(0);
    });
  });
});
