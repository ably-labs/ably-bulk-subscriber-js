import { vi } from 'vitest';

/**
 * Creates a mock Ably.RealtimeChannel with controllable behavior.
 */
export function createMockChannel(name: string) {
  const listeners: Array<(msg: any) => void> = [];
  let channelSerial: string | null = null;

  const channel = {
    name,
    state: 'initialized' as string,
    errorReason: null,
    properties: {
      get channelSerial() {
        return channelSerial;
      },
      set channelSerial(val: string | null) {
        channelSerial = val;
      },
      attachSerial: null,
    },
    attach: vi.fn(async () => {
      channel.state = 'attached';
    }),
    detach: vi.fn(async () => {
      channel.state = 'detached';
    }),
    subscribe: vi.fn(async (listener: (msg: any) => void) => {
      listeners.push(listener);
      channel.state = 'attached';
    }),
    unsubscribe: vi.fn((listener?: (msg: any) => void) => {
      if (listener) {
        const idx = listeners.indexOf(listener);
        if (idx >= 0) listeners.splice(idx, 1);
      } else {
        listeners.length = 0;
      }
    }),
    history: vi.fn(async () => ({ items: [], hasNext: () => false, isLast: () => true })),
    // Test helper: emit a message to all listeners
    _emit(msg: any) {
      for (const l of listeners) l(msg);
    },
    _listeners: listeners,
    // LiveObjects mock (for group membership tracker tests)
    object: createMockRealtimeObject(),
  };

  return channel;
}

/**
 * Creates a mock RealtimeObject (LiveObjects) for a channel.
 */
function createMockRealtimeObject() {
  let rootPathObject: ReturnType<typeof createMockPathObject> | null = null;

  return {
    get: vi.fn(async () => {
      if (!rootPathObject) {
        rootPathObject = createMockPathObject();
      }
      return rootPathObject;
    }),
    on: vi.fn(),
    off: vi.fn(),
    _getRoot: () => rootPathObject,
  };
}

/**
 * Creates a mock PathObject (root LiveMap).
 */
export function createMockPathObject() {
  const keys = new Map<string, any>();
  let subscriptionCallback: ((event: any) => void) | null = null;

  const pathObject = {
    keys: vi.fn(function* () {
      yield* keys.keys();
    }),
    get: vi.fn((key: string) => keys.get(key)),
    subscribe: vi.fn((callback: (event: any) => void, _options?: any) => {
      subscriptionCallback = callback;
      return {
        unsubscribe: vi.fn(() => {
          subscriptionCallback = null;
        }),
      };
    }),
    // Test helpers
    _keys: keys,
    _addKey(key: string, value: any = '{}') {
      keys.set(key, value);
    },
    _removeKey(key: string) {
      keys.delete(key);
    },
    /**
     * Simulate a key being added: updates the map and fires the subscription.
     */
    _emitMapSet(key: string, value: any = '{}') {
      keys.set(key, value);
      if (subscriptionCallback) {
        subscriptionCallback({ object: pathObject });
      }
    },
    /**
     * Simulate a key being removed: updates the map and fires the subscription.
     */
    _emitMapRemove(key: string) {
      keys.delete(key);
      if (subscriptionCallback) {
        subscriptionCallback({ object: pathObject });
      }
    },
  };

  return pathObject;
}

/**
 * Creates a mock Ably.Realtime instance.
 */
export function createMockAblyRealtime(options?: { channelSerials?: Record<string, string> }) {
  const channelMap = new Map<string, ReturnType<typeof createMockChannel>>();
  const channelSerials = options?.channelSerials ?? {};

  const client = {
    connection: {
      state: 'connected' as string,
      id: 'conn-' + Math.random().toString(36).slice(2, 8),
      key: 'conn-key-' + Math.random().toString(36).slice(2, 8),
      createRecoveryKey: vi.fn(() => {
        // Build channel serials from tracked channels
        const serials: Record<string, string> = { ...channelSerials };
        for (const [name, ch] of channelMap) {
          if (ch.properties.channelSerial) {
            serials[name] = ch.properties.channelSerial;
          }
        }
        return JSON.stringify({
          connectionKey: client.connection.key,
          msgSerial: 0,
          channelSerials: serials,
        });
      }),
      connect: vi.fn(),
      close: vi.fn(),
      ping: vi.fn(async () => 10),
      on: vi.fn(),
      off: vi.fn(),
      once: vi.fn(),
    },
    channels: {
      get: vi.fn((name: string, _options?: any) => {
        let ch = channelMap.get(name);
        if (!ch) {
          ch = createMockChannel(name);
          channelMap.set(name, ch);
        }
        return ch;
      }),
      release: vi.fn((name: string) => {
        channelMap.delete(name);
      }),
    },
    close: vi.fn(),
    // Test helper: get a specific mock channel
    _getChannel(name: string) {
      return channelMap.get(name);
    },
    _channelMap: channelMap,
  };

  return client;
}
