export function createIdempotencyKey(cryptoApi = globalThis.crypto) {
  if (typeof cryptoApi?.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }

  if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  throw new Error('Secure random number generation is unavailable.');
}

export const PENDING_OPERATION_STORAGE_NAME = 'zimPayUnresolvedIdempotencyOperation';

const LEGACY_KEY_PREFIX = 'zimPayPendingIdempotency:';

function legacyKeyStorageName(operation) {
  return `${LEGACY_KEY_PREFIX}${operation}`;
}

function legacyUncertainStorageName(operation) {
  return `${legacyKeyStorageName(operation)}:uncertain`;
}

function isPendingOperation(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    value.version === 1 &&
    typeof value.operation === 'string' &&
    typeof value.key === 'string' &&
    ['awaiting_pin', 'in_flight', 'uncertain', 'rejected'].includes(value.state) &&
    (value.fingerprint === undefined || value.fingerprint === null || typeof value.fingerprint === 'string') &&
    (value.details === undefined || (
      value.details !== null &&
      typeof value.details === 'object' &&
      !Array.isArray(value.details)
    )) &&
    (value.previouslyUncertain === undefined || typeof value.previouslyUncertain === 'boolean')
  );
}

function writePendingOperation(storage, pendingOperation) {
  storage.setItem(PENDING_OPERATION_STORAGE_NAME, JSON.stringify(pendingOperation));
}

export function readPendingOperation(storage) {
  const storedValue = storage.getItem(PENDING_OPERATION_STORAGE_NAME);
  if (!storedValue) {
    return null;
  }

  if (storedValue.startsWith('{')) {
    let pendingOperation;
    try {
      pendingOperation = JSON.parse(storedValue);
    } catch {
      throw new Error('Pending financial operation state is invalid.');
    }
    if (!isPendingOperation(pendingOperation)) {
      throw new Error('Pending financial operation state is invalid.');
    }
    return {
      ...pendingOperation,
      fingerprint: pendingOperation.fingerprint ?? null,
      previouslyUncertain: pendingOperation.previouslyUncertain ?? pendingOperation.state === 'uncertain',
    };
  }

  const operation = storedValue;
  const keyName = legacyKeyStorageName(operation);
  const key = storage.getItem(keyName);
  storage.removeItem(keyName);
  storage.removeItem(legacyUncertainStorageName(operation));

  if (!key) {
    storage.removeItem(PENDING_OPERATION_STORAGE_NAME);
    return null;
  }

  const migratedOperation = {
    version: 1,
    operation,
    key,
    state: 'uncertain',
    fingerprint: null,
    previouslyUncertain: true,
  };
  writePendingOperation(storage, migratedOperation);
  return migratedOperation;
}

export function recoverPendingOperation(storage) {
  const pendingOperation = readPendingOperation(storage);
  if (!pendingOperation || pendingOperation.state !== 'in_flight') {
    return pendingOperation;
  }

  const recoveredOperation = {
    ...pendingOperation,
    state: 'uncertain',
    previouslyUncertain: true,
  };
  writePendingOperation(storage, recoveredOperation);
  return recoveredOperation;
}

function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .filter((key) => !/(?:pin|password|token|secret|authorization)/i.test(key))
      .sort()
      .reduce((result, key) => {
        result[key] = canonicalize(value[key]);
        return result;
      }, {});
  }
  return value;
}

export async function fingerprintOperation(payload, cryptoApi = globalThis.crypto) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Operation details must be an object.');
  }
  if (typeof cryptoApi?.subtle?.digest !== 'function') {
    throw new Error('Secure operation fingerprinting is unavailable.');
  }

  const canonicalPayload = JSON.stringify(canonicalize(payload));
  const digest = await cryptoApi.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalPayload)
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isValidOperationFingerprint(fingerprint) {
  return typeof fingerprint === 'string' && /^[a-f0-9]{64}$/.test(fingerprint);
}

export function beginPendingOperation(
  storage,
  operation,
  fingerprint,
  generateKey = createIdempotencyKey,
  details
) {
  let pendingOperation = readPendingOperation(storage);

  if (
    pendingOperation &&
    pendingOperation.operation !== operation &&
    ['awaiting_pin', 'in_flight', 'uncertain'].includes(pendingOperation.state)
  ) {
    throw new Error('Resolve the pending financial operation before starting another one.');
  }
  if (pendingOperation?.operation === operation) {
    if (pendingOperation.state === 'rejected') {
      throw new Error('Start a new operation after correcting the rejected request.');
    }
    if (pendingOperation.state === 'in_flight') {
      throw new Error('This financial operation is already in progress.');
    }
    if (
      ['awaiting_pin', 'uncertain'].includes(pendingOperation.state) &&
      !isValidOperationFingerprint(pendingOperation.fingerprint)
    ) {
      throw new Error('This pending operation must be reconciled before it can be retried.');
    }
    if (
      ['awaiting_pin', 'uncertain'].includes(pendingOperation.state) &&
      pendingOperation.fingerprint !== fingerprint
    ) {
      throw new Error('Retry the uncertain operation with the same details.');
    }
  } else {
    pendingOperation = null;
  }

  const nextOperation = {
    version: 1,
    operation,
    key: pendingOperation?.key || generateKey(),
    state: 'in_flight',
    fingerprint,
    details: details ? canonicalize(details) : pendingOperation?.details,
    previouslyUncertain: pendingOperation?.state === 'uncertain' || pendingOperation?.previouslyUncertain === true,
  };
  writePendingOperation(storage, nextOperation);
  return nextOperation.key;
}

export async function preparePendingOperation(
  storage,
  operation,
  payload,
  details,
  generateKey = createIdempotencyKey
) {
  const fingerprint = await fingerprintOperation(payload);
  const pendingOperation = readPendingOperation(storage);
  if (
    pendingOperation &&
    pendingOperation.operation !== operation &&
    ['awaiting_pin', 'in_flight', 'uncertain'].includes(pendingOperation.state)
  ) {
    throw new Error('Resolve the pending financial operation before starting another one.');
  }

  if (pendingOperation?.operation === operation) {
    if (pendingOperation.state === 'rejected') {
      throw new Error('Start a new operation after correcting the rejected request.');
    }
    if (pendingOperation.state === 'in_flight') {
      throw new Error('This financial operation is already in progress.');
    }
    if (
      pendingOperation.state === 'uncertain' &&
      !isValidOperationFingerprint(pendingOperation.fingerprint)
    ) {
      throw new Error('This pending operation must be reconciled before it can be retried.');
    }
    if (
      ['awaiting_pin', 'uncertain'].includes(pendingOperation.state) &&
      pendingOperation.fingerprint !== fingerprint
    ) {
      throw new Error('The details do not match the saved pending operation.');
    }
    if (pendingOperation.state === 'uncertain') {
      const updatedOperation = {
        ...pendingOperation,
        details: canonicalize(details || payload),
      };
      writePendingOperation(storage, updatedOperation);
      return pendingOperation.key;
    }
  }

  const preparedOperation = {
    version: 1,
    operation,
    key: pendingOperation?.key || generateKey(),
    state: 'awaiting_pin',
    fingerprint,
    details: canonicalize(details || payload),
    previouslyUncertain: false,
  };
  writePendingOperation(storage, preparedOperation);
  return preparedOperation.key;
}

export function classifyFailedAttempt(error) {
  const status = error?.status ?? error?.response?.status;
  if (!Number.isInteger(status)) {
    return 'uncertain';
  }

  if (status === 408 || status === 409 || status >= 500) {
    return 'uncertain';
  }

  if ([400, 401, 402, 403, 404, 405, 410, 413, 415, 422, 429].includes(status)) {
    return 'rejected';
  }

  return 'uncertain';
}

export function recordFailedAttempt(storage, operation, error) {
  const pendingOperation = readPendingOperation(storage);
  if (!pendingOperation || pendingOperation.operation !== operation || pendingOperation.state !== 'in_flight') {
    return pendingOperation;
  }

  const outcome = classifyFailedAttempt(error);
  const remainsUncertain = outcome === 'uncertain';
  const failedOperation = {
    ...pendingOperation,
    state: remainsUncertain ? 'uncertain' : 'rejected',
    previouslyUncertain: remainsUncertain,
  };
  writePendingOperation(storage, failedOperation);
  return failedOperation;
}

export function clearPendingOperation(storage, operation, key) {
  const validatedKey = requireIdempotencyKey(key);
  if (validatedKey !== key) {
    throw new Error('Idempotency-Key must exactly match the completed operation.');
  }

  const pendingOperation = readPendingOperation(storage);
  if (
    pendingOperation?.operation === operation &&
    pendingOperation.key === key &&
    ['awaiting_pin', 'in_flight', 'uncertain'].includes(pendingOperation.state)
  ) {
    storage.removeItem(PENDING_OPERATION_STORAGE_NAME);
    return true;
  }
  return false;
}

export function startNewOperation(storage, operation) {
  const pendingOperation = readPendingOperation(storage);
  if (pendingOperation?.operation !== operation || pendingOperation.state !== 'rejected') {
    return false;
  }
  storage.removeItem(PENDING_OPERATION_STORAGE_NAME);
  return true;
}

export function cancelPreparedOperation(storage, operation) {
  const pendingOperation = readPendingOperation(storage);
  if (pendingOperation?.operation !== operation || pendingOperation.state !== 'awaiting_pin') {
    return false;
  }
  storage.removeItem(PENDING_OPERATION_STORAGE_NAME);
  return true;
}

export function requireIdempotencyKey(key) {
  if (typeof key !== 'string' || !key.trim()) {
    throw new Error('An Idempotency-Key is required for this request.');
  }
  const normalizedKey = key.trim();
  if (normalizedKey.length > 128) {
    throw new Error('Idempotency-Key must be at most 128 characters.');
  }
  return normalizedKey;
}
