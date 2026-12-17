import Alert from './Alert';

function PendingOperationNotice({
  needsResume,
  canStartNew,
  blockedOperation,
  onResume,
  onStartNew,
  operationState,
  details,
  requiresReconciliation = false,
  onCancelPrepared,
  onReconcile,
  onDiscardRejected,
  checkingStatus = false,
}) {
  if (operationState === 'awaiting_pin') {
    return (
      <section className="pending-operation-panel" aria-live="polite">
        <Alert type="info" autoDismiss={false}>
          This transfer is prepared but has not been submitted. No funds have moved.
        </Alert>
        {details && (
          <p>
            Transfer {details.amount} {details.currency} to {details.canonical_receiver_phone || details.receiver_phone}.
          </p>
        )}
        <div className="pending-operation-actions">
          <button type="button" className="primary-button" onClick={onResume}>
            Resume PIN confirmation
          </button>
          <button type="button" className="secondary-button" onClick={onCancelPrepared}>
            Cancel prepared transfer
          </button>
        </div>
      </section>
    );
  }

  if (operationState === 'uncertain' || operationState === 'in_flight') {
    return (
      <section className="pending-operation-panel" aria-live="polite">
        <Alert type="error" autoDismiss={false}>
          {requiresReconciliation
            ? 'The original transfer details were not saved and cannot safely be restored. If no transaction is recorded, successful reconciliation permanently prevents this key from being used for a new transfer. If the backend cannot resolve the operation, it remains locked.'
            : 'The transfer outcome has not been confirmed. Checking status will either confirm completion or safely cancel this key if no transfer was recorded.'}
        </Alert>
        {requiresReconciliation ? (
          <p>Resolve this previous operation before starting another transfer.</p>
        ) : details ? (
          <p>
            Pending transfer: {details.amount} {details.currency} to {details.canonical_receiver_phone || details.receiver_phone}.
          </p>
        ) : (
          <p>
            This transfer predates automatic detail recovery. Enter the original recipient, amount and currency to retry; its saved key will be retained. Do not guess.
          </p>
        )}
        <div className="pending-operation-actions">
          {needsResume && !requiresReconciliation && (
            <button type="button" className="primary-button" onClick={onResume}>
              Resume pending transfer
            </button>
          )}
          <button
            type="button"
            className="secondary-button"
            onClick={onReconcile}
            disabled={checkingStatus}
          >
            {checkingStatus
              ? 'Checking status…'
              : requiresReconciliation
                ? 'Check and resolve previous operation'
                : 'Check status & cancel if not processed'}
          </button>
        </div>
      </section>
    );
  }

  if (operationState === 'rejected') {
    return (
      <section className="pending-operation-panel" aria-live="polite">
        <Alert type="error" autoDismiss={false}>
          The backend rejected this transfer. It was not completed; discard this request before starting another transfer.
        </Alert>
        <button type="button" className="secondary-button" onClick={onDiscardRejected}>
          Discard rejected transfer
        </button>
      </section>
    );
  }

  if (!needsResume && !canStartNew && !blockedOperation) {
    return null;
  }

  if (blockedOperation) {
    return (
      <Alert type="error" autoDismiss={false}>
        Resolve the pending {blockedOperation.replace(/[_-]/g, ' ')} operation before starting another financial operation.
      </Alert>
    );
  }

  if (canStartNew) {
    return (
      <div>
        <Alert type="error" autoDismiss={false}>
          The previous request was rejected. Correct its details, then start a new operation to generate a fresh key.
        </Alert>
        <button type="button" className="secondary-button" onClick={onStartNew}>
          Start a new operation
        </button>
      </div>
    );
  }

  return (
    <div>
      <Alert type="error" autoDismiss={false}>
        A previous operation may still have completed. Re-enter the same details to retry it.
      </Alert>
      <button type="button" className="secondary-button" onClick={onResume}>
        Resume pending operation
      </button>
    </div>
  );
}

export default PendingOperationNotice;
