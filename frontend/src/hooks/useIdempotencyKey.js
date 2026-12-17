import { useCallback, useEffect, useState } from 'react';
import {
  beginPendingOperation,
  cancelPreparedOperation,
  clearPendingOperation,
  fingerprintOperation,
  isValidOperationFingerprint,
  preparePendingOperation,
  readPendingOperation,
  recoverPendingOperation,
  recordFailedAttempt,
  startNewOperation,
} from '../utils/idempotency.js';

export function useIdempotencyKey(operation) {
  const [pendingOperation, setPendingOperation] = useState(
    () => recoverPendingOperation(window.sessionStorage)
  );
  const [resumedOperation, setResumedOperation] = useState(null);

  useEffect(() => {
    setPendingOperation(recoverPendingOperation(window.sessionStorage));
    setResumedOperation(null);
  }, [operation]);

  const operationRecord = pendingOperation?.operation === operation ? pendingOperation : null;
  const isUnresolved = pendingOperation &&
    ['awaiting_pin', 'in_flight', 'uncertain'].includes(pendingOperation.state);
  const blockedOperation = (
    pendingOperation?.operation !== operation && isUnresolved
      ? pendingOperation.operation
      : null
  );
  const state = operationRecord?.state || 'ready';
  const needsResume = ['awaiting_pin', 'uncertain'].includes(operationRecord?.state) &&
    resumedOperation !== operation;
  const canStartNew = operationRecord?.state === 'rejected';
  const attempted = operationRecord?.state === 'in_flight';

  const resume = useCallback(() => {
    const storedOperation = readPendingOperation(window.sessionStorage);
    if (
      storedOperation?.operation === operation &&
      ['awaiting_pin', 'uncertain'].includes(storedOperation.state)
    ) {
      setPendingOperation(storedOperation);
      setResumedOperation(operation);
    }
  }, [operation]);

  const matchesPendingOperation = useCallback(async (payload) => {
    const storedOperation = readPendingOperation(window.sessionStorage);
    if (
      storedOperation?.operation !== operation ||
      !['awaiting_pin', 'uncertain'].includes(storedOperation.state)
    ) {
      return true;
    }

    if (resumedOperation !== operation) {
      throw new Error('Resume the pending operation before retrying it.');
    }
    if (!isValidOperationFingerprint(storedOperation.fingerprint)) {
      return false;
    }

    const fingerprint = await fingerprintOperation(payload);
    return storedOperation.fingerprint === fingerprint;
  }, [operation, resumedOperation]);

  const prepare = useCallback(async (payload, details) => {
    const key = await preparePendingOperation(
      window.sessionStorage,
      operation,
      payload,
      details
    );
    setPendingOperation(readPendingOperation(window.sessionStorage));
    setResumedOperation(operation);
    return key;
  }, [operation]);

  const begin = useCallback(async (payload, details) => {
    const storedOperation = readPendingOperation(window.sessionStorage);
    if (
      storedOperation?.operation !== operation &&
      storedOperation &&
      ['awaiting_pin', 'in_flight', 'uncertain'].includes(storedOperation.state)
    ) {
      throw new Error('Resolve the pending financial operation before starting another one.');
    }
    if (
      storedOperation?.operation === operation &&
      ['awaiting_pin', 'uncertain'].includes(storedOperation.state) &&
      needsResume
    ) {
      throw new Error('Resume the pending operation before retrying it.');
    }

    const fingerprint = await fingerprintOperation(payload);
    const key = beginPendingOperation(
      window.sessionStorage,
      operation,
      fingerprint,
      undefined,
      details
    );
    setPendingOperation(readPendingOperation(window.sessionStorage));
    setResumedOperation(null);
    return key;
  }, [needsResume, operation]);

  const complete = useCallback((key) => {
    const cleared = clearPendingOperation(window.sessionStorage, operation, key);
    if (!cleared) {
      return false;
    }
    setPendingOperation(readPendingOperation(window.sessionStorage));
    setResumedOperation(null);
    return true;
  }, [operation]);

  const cancelPrepared = useCallback(() => {
    if (!cancelPreparedOperation(window.sessionStorage, operation)) {
      return false;
    }
    setPendingOperation(readPendingOperation(window.sessionStorage));
    setResumedOperation(null);
    return true;
  }, [operation]);

  const clearAfterReconciliation = useCallback((key) => {
    const cleared = clearPendingOperation(window.sessionStorage, operation, key);
    if (!cleared) {
      return false;
    }
    setPendingOperation(readPendingOperation(window.sessionStorage));
    setResumedOperation(null);
    return true;
  }, [operation]);

  const startNew = useCallback(() => {
    if (startNewOperation(window.sessionStorage, operation)) {
      setPendingOperation(readPendingOperation(window.sessionStorage));
      setResumedOperation(null);
    }
  }, [operation]);

  const fail = useCallback((error) => {
    const failedOperation = recordFailedAttempt(
      window.sessionStorage,
      operation,
      error
    );
    setPendingOperation(failedOperation);
    setResumedOperation(null);
  }, [operation]);

  return {
    key: operationRecord?.key || null,
    fingerprint: operationRecord?.fingerprint || null,
    state,
    details: operationRecord?.details || null,
    needsResume,
    attempted: Boolean(attempted),
    canStartNew,
    blockedOperation,
    resume,
    matchesPendingOperation,
    prepare,
    begin,
    complete,
    fail,
    startNew,
    cancelPrepared,
    clearAfterReconciliation,
  };
}
