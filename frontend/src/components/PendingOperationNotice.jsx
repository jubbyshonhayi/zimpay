import Alert from './Alert';

function PendingOperationNotice({ needsResume, canStartNew, blockedOperation, onResume, onStartNew }) {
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
