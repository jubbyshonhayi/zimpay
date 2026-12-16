import { useCallback, useEffect, useState } from 'react';
import {
  beginPendingOperation,
  clearPendingOperation,
  fingerprintOperation,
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
  const isUnresolved = pendingOperation && ['in_flight', 'uncertain'].includes(pendingOperation.state);
  const blockedOperation = (
    pendingOperation?.operation !== operation && isUnresolved
      ? pendingOperation.operation
      : null
  );
  const state = operationRecord?.state || 'ready';
  const needsResume = operationRecord?.state === 'uncertain' && resumedOperation !== operation;
  const canStartNew = operationRecord?.state === 'rejected';
  const attempted = operationRecord?.state === 'in_flight';

  const resume = useCallback(() => {
    const storedOperation = readPendingOperation(window.sessionStorage);
    if (storedOperation?.operation === operation && storedOperation.state === 'uncertain') {
      setPendingOperation(storedOperation);
      setResumedOperation(operation);
    }
  }, [operation]);

  const begin = useCallback(async (payload) => {
    const storedOperation = readPendingOperation(window.sessionStorage);
    if (
      storedOperation?.operation !== operation &&
      storedOperation &&
      ['in_flight', 'uncertain'].includes(storedOperation.state)
    ) {
      throw new Error('Resolve the pending financial operation before starting another one.');
    }
    if (storedOperation?.operation === operation && storedOperation.state === 'uncertain' && needsResume) {
      throw new Error('Resume the pending operation before retrying it.');
    }

    const fingerprint = await fingerprintOperation(payload);
    const key = beginPendingOperation(
      window.sessionStorage,
      operation,
      fingerprint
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
    state,
    needsResume,
    attempted: Boolean(attempted),
    canStartNew,
    blockedOperation,
    resume,
    begin,
    complete,
    fail,
    startNew,
  };
}
