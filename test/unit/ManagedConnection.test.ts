import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ManagedConnection } from '../../src/common/lib/transport/ManagedConnection';
import { createMockAblyRealtime } from '../mocks/MockAblyRealtime';
import { Logger } from '../../src/common/lib/util/logger';

describe('ManagedConnection', () => {
  let mockClient: ReturnType<typeof createMockAblyRealtime>;
  let logger: Logger;

  beforeEach(() => {
    mockClient = createMockAblyRealtime();
    logger = new Logger(0);
  });

  function createConnection(isDefault = false, maxChannels = 200) {
    return new ManagedConnection(mockClient as any, isDefault, maxChannels, logger);
  }

  describe('initial state', () => {
    it('should start with zero channels', () => {
      const conn = createConnection();
      expect(conn.channelCount).toBe(0);
      expect(conn.occupancy).toBe(0);
      expect(conn.hasCapacity).toBe(true);
    });
  });

  describe('attachChannel', () => {
    it('should attach a channel and register the listener', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      const channel = await conn.attachChannel('test-channel', listener);

      expect(channel.name).toBe('test-channel');
      expect(conn.channelCount).toBe(1);
      expect(conn.hasChannel('test-channel')).toBe(true);
      expect(mockClient.channels.get).toHaveBeenCalledWith('test-channel');
    });

    it('should set channelSerial when provided', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      await conn.attachChannel('test-channel', listener, 'serial-123');

      const mockChannel = mockClient._getChannel('test-channel')!;
      expect(mockChannel.properties.channelSerial).toBe('serial-123');
    });

    it('should not set channelSerial when not provided', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      await conn.attachChannel('test-channel', listener);

      const mockChannel = mockClient._getChannel('test-channel')!;
      expect(mockChannel.properties.channelSerial).toBeNull();
    });

    it('should return existing channel if already attached', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      const ch1 = await conn.attachChannel('test-channel', listener);
      const ch2 = await conn.attachChannel('test-channel', listener);

      expect(ch1).toBe(ch2);
      expect(conn.channelCount).toBe(1);
    });

    it('should track occupancy correctly', async () => {
      const conn = createConnection(false, 10);
      const listener = vi.fn();

      await conn.attachChannel('ch1', listener);
      expect(conn.occupancy).toBe(0.1);

      await conn.attachChannel('ch2', listener);
      expect(conn.occupancy).toBe(0.2);
    });
  });

  describe('detachChannel', () => {
    it('should detach and release the channel', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      await conn.attachChannel('test-channel', listener);
      await conn.detachChannel('test-channel');

      expect(conn.channelCount).toBe(0);
      expect(conn.hasChannel('test-channel')).toBe(false);
      expect(mockClient.channels.release).toHaveBeenCalledWith('test-channel');
    });

    it('should return the channel serial before detaching', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      await conn.attachChannel('test-channel', listener);
      // Simulate that the channel has received messages and has a serial
      const mockChannel = mockClient._getChannel('test-channel')!;
      mockChannel.properties.channelSerial = 'serial-456';

      const serial = await conn.detachChannel('test-channel');
      expect(serial).toBe('serial-456');
    });

    it('should return undefined for non-existent channel', async () => {
      const conn = createConnection();
      const serial = await conn.detachChannel('nonexistent');
      expect(serial).toBeUndefined();
    });

    it('should unsubscribe the listener before detaching', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      await conn.attachChannel('test-channel', listener);
      const mockChannel = mockClient._getChannel('test-channel')!;
      await conn.detachChannel('test-channel');

      expect(mockChannel.unsubscribe).toHaveBeenCalledWith(listener);
      expect(mockChannel.detach).toHaveBeenCalled();
    });
  });

  describe('getChannelSerial', () => {
    it('should extract channel serial from recovery key', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      await conn.attachChannel('test-channel', listener);
      mockClient._getChannel('test-channel')!.properties.channelSerial = 'abc-123';

      const serial = conn.getChannelSerial('test-channel');
      expect(serial).toBe('abc-123');
    });

    it('should return undefined if channel has no serial', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      await conn.attachChannel('test-channel', listener);
      const serial = conn.getChannelSerial('test-channel');
      expect(serial).toBeUndefined();
    });
  });

  describe('getListener', () => {
    it('should return the registered listener', async () => {
      const conn = createConnection();
      const listener = vi.fn();

      await conn.attachChannel('test-channel', listener);
      expect(conn.getListener('test-channel')).toBe(listener);
    });

    it('should return undefined for unknown channel', () => {
      const conn = createConnection();
      expect(conn.getListener('nonexistent')).toBeUndefined();
    });
  });

  describe('close', () => {
    it('should close non-default connections', () => {
      const conn = createConnection(false);
      conn.close();
      expect(mockClient.close).toHaveBeenCalled();
    });

    it('should not close the default connection', () => {
      const conn = createConnection(true);
      conn.close();
      expect(mockClient.close).not.toHaveBeenCalled();
    });
  });
});
