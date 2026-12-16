import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { useIdempotencyKey } from './useIdempotencyKey.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function mountHook(operation, onValue) {
  function HookProbe() {
    onValue(useIdempotencyKey(operation));
    return null;
  }
  return create(React.createElement(HookProbe));
}

test('known rejection survives hook remount and starts a fresh operation explicitly', async () => {
  globalThis.window = { sessionStorage: memoryStorage() };
  let hook;
  let renderer;
  const payload = { receiver_phone: '+263770000001', amount: 10, currency: 'USD' };

  await act(async () => {
    renderer = mountHook('personal-send', (value) => {
      hook = value;
    });
  });
  assert.equal(hook.state, 'ready');
  let firstKey;
  await act(async () => {
    firstKey = await hook.begin(payload);
  });
  assert.equal(hook.state, 'in_flight');
  await act(async () => {
    hook.fail({ status: 400 });
  });

  assert.equal(hook.state, 'rejected');
  assert.equal(hook.canStartNew, true);
  assert.equal(hook.needsResume, false);
  await act(async () => renderer.unmount());

  await act(async () => {
    renderer = mountHook('personal-send', (value) => {
      hook = value;
    });
  });
  assert.equal(hook.canStartNew, true);
  assert.equal(hook.needsResume, false);
  assert.equal(hook.key, firstKey);

  await act(async () => hook.startNew());
  assert.equal(hook.state, 'ready');
  let nextKey;
  await act(async () => {
    nextKey = await hook.begin(payload);
  });
  assert.equal(hook.state, 'in_flight');
  assert.notEqual(nextKey, firstKey);

  await act(async () => hook.complete(nextKey));
  assert.equal(hook.key, null);
  assert.equal(hook.state, 'ready');
  await act(async () => renderer.unmount());
  delete globalThis.window;
});

test('uncertain hook state survives remount and retries with the original key', async () => {
  globalThis.window = { sessionStorage: memoryStorage() };
  let hook;
  let renderer;
  const payload = {
    receiver_phone: '+263770000002',
    amount: 15,
    currency: 'USD',
    transaction_pin: '1111',
  };

  await act(async () => {
    renderer = mountHook('personal-send', (value) => {
      hook = value;
    });
  });
  let originalKey;
  await act(async () => {
    originalKey = await hook.begin(payload);
  });
  await act(async () => {
    hook.fail({});
  });

  assert.equal(hook.state, 'uncertain');
  assert.equal(hook.needsResume, true);
  await act(async () => renderer.unmount());

  await act(async () => {
    renderer = mountHook('personal-send', (value) => {
      hook = value;
    });
  });
  assert.equal(hook.state, 'uncertain');
  assert.equal(hook.needsResume, true);
  assert.equal(hook.key, originalKey);

  await act(async () => hook.resume());
  let retryKey;
  await act(async () => {
    retryKey = await hook.begin({ ...payload, transaction_pin: '2222' });
  });
  assert.equal(retryKey, originalKey);
  assert.equal(hook.state, 'in_flight');
  await act(async () => hook.complete(retryKey));
  assert.equal(hook.key, null);
  assert.equal(hook.state, 'ready');
  await act(async () => renderer.unmount());
  delete globalThis.window;
});

test('a late confirmed success clears an in-flight operation recovered as uncertain', async () => {
  globalThis.window = { sessionStorage: memoryStorage() };
  let hook;
  let renderer;

  await act(async () => {
    renderer = mountHook('personal-deposit', (value) => {
      hook = value;
    });
  });
  let key;
  await act(async () => {
    key = await hook.begin({ linked_account_id: 7, amount: 10, currency: 'USD' });
  });
  await act(async () => renderer.unmount());

  await act(async () => {
    renderer = mountHook('personal-deposit', (value) => {
      hook = value;
    });
  });
  assert.equal(hook.state, 'uncertain');

  await act(async () => {
    assert.equal(hook.complete(key), true);
  });
  assert.equal(hook.state, 'ready');
  await act(async () => renderer.unmount());
  delete globalThis.window;
});

test('a stale completion callback cannot clear a newer hook operation', async () => {
  globalThis.window = { sessionStorage: memoryStorage() };
  let hook;
  let renderer;

  await act(async () => {
    renderer = mountHook('personal-deposit', (value) => {
      hook = value;
    });
  });
  let staleKey;
  await act(async () => {
    staleKey = await hook.begin({ linked_account_id: 7, amount: 10, currency: 'USD' });
  });
  await act(async () => hook.fail({ status: 400 }));
  const staleComplete = hook.complete;

  await act(async () => hook.startNew());
  let currentKey;
  await act(async () => {
    currentKey = await hook.begin({ linked_account_id: 7, amount: 15, currency: 'USD' });
  });
  assert.notEqual(currentKey, staleKey);

  await act(async () => {
    assert.equal(staleComplete(staleKey), false);
  });
  assert.equal(hook.state, 'in_flight');
  assert.equal(hook.key, currentKey);
  await act(async () => hook.complete(currentKey));
  await act(async () => renderer.unmount());
  delete globalThis.window;
});

test('an uncertain hook operation blocks a different operation after navigation', async () => {
  globalThis.window = { sessionStorage: memoryStorage() };
  let hook;
  let renderer;

  await act(async () => {
    renderer = mountHook('merchant-payment', (value) => {
      hook = value;
    });
  });
  await act(async () => {
    await hook.begin({ merchant_id: 'M123', amount: 5, currency: 'USD' });
  });
  await act(async () => hook.fail({ status: 503 }));
  await act(async () => renderer.unmount());

  await act(async () => {
    renderer = mountHook('personal-send', (value) => {
      hook = value;
    });
  });
  assert.equal(hook.blockedOperation, 'merchant-payment');
  await assert.rejects(
    hook.begin({ receiver_phone: '+263770000003', amount: 5, currency: 'USD' }),
    /Resolve the pending financial operation/
  );

  await act(async () => renderer.unmount());
  delete globalThis.window;
});
