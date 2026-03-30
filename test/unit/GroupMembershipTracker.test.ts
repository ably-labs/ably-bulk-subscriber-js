import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GroupMembershipTracker } from '../../src/common/lib/client/GroupMembershipTracker';
import { createMockAblyRealtime, createMockPathObject } from '../mocks/MockAblyRealtime';
import { Logger } from '../../src/common/lib/util/logger';

describe('GroupMembershipTracker', () => {
  let mockClient: ReturnType<typeof createMockAblyRealtime>;
  let logger: Logger;
  let onAdded: ReturnType<typeof vi.fn>;
  let onRemoved: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockClient = createMockAblyRealtime();
    logger = new Logger(0);
    onAdded = vi.fn();
    onRemoved = vi.fn();
  });

  function createTracker(groupName = 'test-group') {
    return new GroupMembershipTracker(
      mockClient as any,
      groupName,
      { onAdded, onRemoved },
      logger,
    );
  }

  describe('start', () => {
    it('should get the channel with OBJECT_SUBSCRIBE mode', async () => {
      const tracker = createTracker('my-group');
      await tracker.start();

      expect(mockClient.channels.get).toHaveBeenCalledWith('my-group', {
        modes: ['OBJECT_SUBSCRIBE'],
      });
    });

    it('should call onAdded for each initial key', async () => {
      const tracker = createTracker();

      // Pre-populate the root LiveMap with keys before starting
      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._addKey('channel-a');
      root._addKey('channel-b');
      root._addKey('channel-c');

      // Reset the mock to re-read keys
      root.keys.mockImplementation(function* () {
        yield* root._keys.keys();
      });

      await tracker.start();

      expect(onAdded).toHaveBeenCalledTimes(3);
      expect(onAdded).toHaveBeenCalledWith('channel-a');
      expect(onAdded).toHaveBeenCalledWith('channel-b');
      expect(onAdded).toHaveBeenCalledWith('channel-c');
    });

    it('should track initial keys in channelNames', async () => {
      const tracker = createTracker();

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._addKey('ch1');
      root._addKey('ch2');
      root.keys.mockImplementation(function* () {
        yield* root._keys.keys();
      });

      await tracker.start();

      expect(tracker.channelNames).toContain('ch1');
      expect(tracker.channelNames).toContain('ch2');
      expect(tracker.channelNames.size).toBe(2);
    });

    it('should subscribe to root PathObject changes', async () => {
      const tracker = createTracker();
      await tracker.start();

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      expect(root.subscribe).toHaveBeenCalledWith(expect.any(Function), { depth: 1 });
    });
  });

  describe('live updates', () => {
    it('should call onAdded when a new key is added via map.set', async () => {
      const tracker = createTracker();
      await tracker.start();

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();

      root._emitMapSet('new-channel');

      expect(onAdded).toHaveBeenCalledWith('new-channel');
      expect(tracker.channelNames).toContain('new-channel');
    });

    it('should not call onAdded for an already-known key', async () => {
      const tracker = createTracker();

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._addKey('existing');
      root.keys.mockImplementation(function* () {
        yield* root._keys.keys();
      });

      await tracker.start();
      onAdded.mockClear();

      root._emitMapSet('existing');
      expect(onAdded).not.toHaveBeenCalled();
    });

    it('should call onRemoved when a key is removed via map.remove', async () => {
      const tracker = createTracker();

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._addKey('to-remove');
      root.keys.mockImplementation(function* () {
        yield* root._keys.keys();
      });

      await tracker.start();

      root._emitMapRemove('to-remove');

      expect(onRemoved).toHaveBeenCalledWith('to-remove');
      expect(tracker.channelNames).not.toContain('to-remove');
    });

    it('should not call onRemoved for an unknown key', async () => {
      const tracker = createTracker();
      await tracker.start();

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();

      root._emitMapRemove('unknown-channel');
      expect(onRemoved).not.toHaveBeenCalled();
    });
  });

  describe('stop', () => {
    it('should clear all tracked keys', async () => {
      const tracker = createTracker();

      const channel = mockClient.channels.get('test-group');
      const root = await channel.object.get();
      root._addKey('ch1');
      root.keys.mockImplementation(function* () {
        yield* root._keys.keys();
      });

      await tracker.start();
      expect(tracker.channelNames.size).toBe(1);

      await tracker.stop();
      expect(tracker.channelNames.size).toBe(0);
    });

    it('should detach the channel', async () => {
      const tracker = createTracker();
      await tracker.start();

      const channel = mockClient.channels.get('test-group');
      await tracker.stop();

      expect(channel.detach).toHaveBeenCalled();
      expect(mockClient.channels.release).toHaveBeenCalledWith('test-group');
    });
  });
});
