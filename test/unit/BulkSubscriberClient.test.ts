import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createMockAblyRealtime } from '../mocks/MockAblyRealtime';

const { mockCreateMockAblyRealtime } = vi.hoisted(() => {
  return { mockCreateMockAblyRealtime: vi.fn() };
});

vi.mock('ably', () => {
  return {
    Realtime: vi.fn((...args: any[]) => mockCreateMockAblyRealtime(...args)),
  };
});

import { BulkSubscriberClient } from '../../src/common/lib/client/BulkSubscriberClient';

describe('BulkSubscriberClient', () => {
  beforeEach(() => {
    mockCreateMockAblyRealtime.mockImplementation(() => createMockAblyRealtime());
  });

  describe('constructor', () => {
    it('should create a client with channels and channelGroups', () => {
      const client = new BulkSubscriberClient({ key: 'test-key' } as any);

      expect(client.channels).toBeDefined();
      expect(client.channelGroups).toBeDefined();
      expect(client.connection).toBeDefined();
    });
  });

  describe('channels', () => {
    it('should return a ChannelProxy from channels.get()', () => {
      const client = new BulkSubscriberClient({ key: 'test-key' } as any);
      const proxy = client.channels.get('my-channel');

      expect(proxy).toBeDefined();
      expect(proxy.name).toBe('my-channel');
    });
  });

  describe('channelGroups', () => {
    it('should return a ChannelGroup from channelGroups.get()', () => {
      const client = new BulkSubscriberClient({ key: 'test-key' } as any);
      const group = client.channelGroups.get('my-group');

      expect(group).toBeDefined();
      expect(group.name).toBe('my-group');
    });

    it('should return the same ChannelGroup for the same name', () => {
      const client = new BulkSubscriberClient({ key: 'test-key' } as any);

      const g1 = client.channelGroups.get('my-group');
      const g2 = client.channelGroups.get('my-group');

      expect(g1).toBe(g2);
    });
  });

  describe('close', () => {
    it('should close without error', async () => {
      const client = new BulkSubscriberClient({ key: 'test-key' } as any);
      await client.close();
    });
  });
});
