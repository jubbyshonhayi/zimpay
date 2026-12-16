import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginPendingOperation,
  classifyFailedAttempt,
  clearPendingOperation,
  createIdempotencyKey,
  fingerprintOperation,
  PENDING_OPERATION_STORAGE_NAME,
  readPendingOperation,
  recoverPendingOperation,
  recordFailedAttempt,
  requireIdempotencyKey,
  startNewOperation,
} from './idempotency.js';

function memoryStorage(initialValues = {}) {
  const values = new Map(Object.entries(initialValues));
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function deterministicKeys() {
  let nextKey = 0;
  return {
    generate: () => `secure-key-${++nextKey}`,
    count: () => nextKey,
  };
}

async function operationFingerprint(payload) {
  return fingerprintOperation(payload, globalThis.crypto);
}

test('a rejected operation remains rejected across navigation and can start anew', async () => {
  const storage = memoryStorage();
  const keys = deterministicKeys();
  const fingerprint = await operationFingerprint({ amount: 12, currency: 'USD' });

  const firstKey = beginPendingOperation(storage, 'personal-send', fingerprint, keys.generate);
  recordFailedAttempt(storage, 'personal-send', { status: 400 });

  assert.equal(recoverPendingOperation(storage).state, 'rejected');
  assert.equal(readPendingOperation(storage).key, firstKey);
  assert.equal(startNewOperation(storage, 'personal-send'), true);

  const nextKey = beginPendingOperation(storage, 'personal-send', fingerprint, keys.generate);
  assert.notEqual(nextKey, firstKey);
  assert.equal(keys.count(), 2);
});

test('an in-flight operation becomes uncertain on remount but a rejection does not', async () => {
  const storage = memoryStorage();
  const fingerprint = await operationFingerprint({ amount: 12, currency: 'USD' });
  beginPendingOperation(storage, 'personal-send', fingerprint, () => 'pending-key');

  assert.equal(recoverPendingOperation(storage).state, 'uncertain');
  assert.equal(recoverPendingOperation(storage).state, 'uncertain');

  const rejectedStorage = memoryStorage();
  beginPendingOperation(rejectedStorage, 'personal-send', fingerprint, () => 'rejected-key');
  recordFailedAttempt(rejectedStorage, 'personal-send', { status: 400 });
  assert.equal(recoverPendingOperation(rejectedStorage).state, 'rejected');
});

test('uncertain retries retain the original key and reject changed operation details', async () => {
  const storage = memoryStorage();
  const keys = deterministicKeys();
  const payload = { receiver_phone: '+263770000001', amount: 12, currency: 'USD' };
  const fingerprint = await operationFingerprint(payload);

  const firstKey = beginPendingOperation(storage, 'personal-send', fingerprint, keys.generate);
  recordFailedAttempt(storage, 'personal-send', {});
  recoverPendingOperation(storage);

  assert.throws(
    () => beginPendingOperation(storage, 'personal-send', 'different-fingerprint', keys.generate),
    /same details/
  );
  assert.equal(readPendingOperation(storage).state, 'uncertain');

  const retryKey = beginPendingOperation(storage, 'personal-send', fingerprint, keys.generate);
  assert.equal(retryKey, firstKey);
  assert.equal(keys.count(), 1);
  recordFailedAttempt(storage, 'personal-send', { status: 401 });
  assert.equal(readPendingOperation(storage).state, 'uncertain');
});

test('a successful operation clears its persisted state before the next operation', async () => {
  const storage = memoryStorage();
  const keys = deterministicKeys();
  const fingerprint = await operationFingerprint({ amount: 10, currency: 'USD' });

  const firstKey = beginPendingOperation(storage, 'personal-deposit', fingerprint, keys.generate);
  assert.equal(clearPendingOperation(storage, 'personal-deposit', firstKey), true);
  assert.equal(readPendingOperation(storage), null);

  const nextKey = beginPendingOperation(storage, 'personal-deposit', fingerprint, keys.generate);
  assert.notEqual(nextKey, firstKey);
});

test('confirmed success clears a recovered uncertain operation only for its exact identity', async () => {
  const storage = memoryStorage();
  const fingerprint = await operationFingerprint({ amount: 10, currency: 'USD' });
  const key = beginPendingOperation(storage, 'personal-deposit', fingerprint, () => 'success-key');

  assert.equal(recoverPendingOperation(storage).state, 'uncertain');
  assert.equal(clearPendingOperation(storage, 'personal-deposit', 'other-key'), false);
  assert.equal(clearPendingOperation(storage, 'other-operation', key), false);
  assert.equal(readPendingOperation(storage).state, 'uncertain');

  assert.equal(clearPendingOperation(storage, 'personal-deposit', key), true);
  assert.equal(readPendingOperation(storage), null);
});

test('a stale success cannot clear a newer logical operation', async () => {
  const storage = memoryStorage();
  const keys = deterministicKeys();
  const fingerprint = await operationFingerprint({ amount: 10, currency: 'USD' });
  const staleKey = beginPendingOperation(storage, 'personal-deposit', fingerprint, keys.generate);

  recordFailedAttempt(storage, 'personal-deposit', { status: 400 });
  assert.equal(startNewOperation(storage, 'personal-deposit'), true);
  const currentKey = beginPendingOperation(storage, 'personal-deposit', fingerprint, keys.generate);

  assert.notEqual(currentKey, staleKey);
  assert.equal(clearPendingOperation(storage, 'personal-deposit', staleKey), false);
  assert.equal(readPendingOperation(storage).key, currentKey);
  assert.equal(readPendingOperation(storage).state, 'in_flight');
});

test('an uncertain operation remains unresolved unless matching success is confirmed', async () => {
  const storage = memoryStorage();
  const fingerprint = await operationFingerprint({ amount: 10, currency: 'USD' });
  beginPendingOperation(storage, 'personal-deposit', fingerprint, () => 'uncertain-key');

  assert.equal(recoverPendingOperation(storage).state, 'uncertain');
  assert.equal(readPendingOperation(storage).state, 'uncertain');
});

test('an uncertain operation blocks another financial operation', async () => {
  const storage = memoryStorage();
  const fingerprint = await operationFingerprint({ amount: 8, currency: 'USD' });
  beginPendingOperation(storage, 'merchant-payment', fingerprint, () => 'pending-key');
  recordFailedAttempt(storage, 'merchant-payment', { status: 503 });

  assert.throws(
    () => beginPendingOperation(storage, 'personal-send', fingerprint, () => 'new-key'),
    /Resolve the pending financial operation/
  );
});

test('a duplicate in-flight submission cannot create a second key', async () => {
  const storage = memoryStorage();
  const keys = deterministicKeys();
  const fingerprint = await operationFingerprint({ amount: 5, currency: 'USD' });

  beginPendingOperation(storage, 'personal-send', fingerprint, keys.generate);
  assert.throws(
    () => beginPendingOperation(storage, 'personal-send', fingerprint, keys.generate),
    /already in progress/
  );
  assert.equal(keys.count(), 1);
});

test('fingerprints are stable, distinguish operation details, and exclude PINs', async () => {
  const first = await operationFingerprint({
    amount: 5,
    currency: 'USD',
    transaction_pin: '1234',
    receiver: { phone: '+263770000001' },
  });
  const retry = await operationFingerprint({
    receiver: { phone: '+263770000001' },
    transaction_pin: '9876',
    currency: 'USD',
    amount: 5,
  });
  const changed = await operationFingerprint({
    receiver: { phone: '+263770000001' },
    currency: 'USD',
    amount: 6,
  });

  assert.equal(first, retry);
  assert.notEqual(first, changed);
});

test('legacy pending keys migrate conservatively to uncertain state', () => {
  const storage = memoryStorage({
    [PENDING_OPERATION_STORAGE_NAME]: 'personal-send',
    'zimPayPendingIdempotency:personal-send': 'legacy-key',
    'zimPayPendingIdempotency:personal-send:uncertain': 'false',
  });

  const migrated = recoverPendingOperation(storage);
  assert.equal(migrated.state, 'uncertain');
  assert.equal(migrated.key, 'legacy-key');
  assert.equal(storage.getItem('zimPayPendingIdempotency:personal-send'), null);
});

test('failure classification distinguishes definite rejection from ambiguous outcomes', () => {
  for (const status of [400, 401, 403, 429]) {
    assert.equal(classifyFailedAttempt({ status }), 'rejected');
  }
  for (const status of [408, 409, 425, 500, 503]) {
    assert.equal(classifyFailedAttempt({ status }), 'uncertain');
  }
  assert.equal(classifyFailedAttempt({}), 'uncertain');
});

test('idempotency keys require a valid caller-supplied value', () => {
  assert.throws(() => requireIdempotencyKey(undefined), /Idempotency-Key is required/);
  assert.throws(() => requireIdempotencyKey('x'.repeat(129)), /at most 128 characters/);
  assert.equal(requireIdempotencyKey('  client-key  '), 'client-key');
});

test('idempotency key creation uses secure cryptographic randomness only', () => {
  const randomUUID = () => 'uuid-from-crypto';
  assert.equal(createIdempotencyKey({ randomUUID }), 'uuid-from-crypto');

  assert.match(
    createIdempotencyKey({
      getRandomValues: (value) => {
        value.fill(7);
        return value;
      },
    }),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  );
  assert.throws(() => createIdempotencyKey({}), /Secure random number generation is unavailable/);
});

test('operation fingerprints require secure hashing support', async () => {
  await assert.rejects(
    fingerprintOperation({ amount: 1 }, {}),
    /Secure operation fingerprinting is unavailable/
  );
});
