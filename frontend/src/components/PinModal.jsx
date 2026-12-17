import { useEffect, useRef, useState } from 'react';
import Alert from './Alert';

function PinModal({
  visible,
  onSubmit,
  onClose,
  onErrorClear,
  error,
  loading,
  title = 'Enter your PIN',
  description = 'This PIN is required to confirm the transaction.',
  cancelLabel = 'Cancel',
}) {
  const [pin, setPin] = useState('');
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const loadingRef = useRef(loading);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

  useEffect(() => {
    if (!visible || typeof document === 'undefined') return undefined;

    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.querySelector('input:not(:disabled)')?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!loadingRef.current) onCloseRef.current?.();
        return;
      }

      if (event.key !== 'Tab' || !dialog) return;
      const focusable = dialog.querySelectorAll('input:not(:disabled), button:not(:disabled)');
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus?.();
    };
  }, [visible]);

  const handleSubmit = () => {
    if (pin.length === 4) {
      onSubmit(pin);
    }
  };

  if (!visible) {
    return null;
  }

  return (
    <div className="pin-modal-backdrop">
      <div
        className="pin-modal-card"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pin-modal-title"
        aria-describedby="pin-modal-description"
      >
        <h2 id="pin-modal-title">{title}</h2>
        <p className="small-text" id="pin-modal-description">{description}</p>

        <label className="form-field">
          <span>4-digit PIN</span>
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/[^0-9]/g, ''));
              if (error) onErrorClear?.();
            }}
            placeholder="••••"
            autoComplete="current-password"
            readOnly={loading}
            aria-invalid={Boolean(error)}
          />
        </label>

        {error && <Alert type="error" autoDismiss={false}>{error}</Alert>}

        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={handleSubmit}
            disabled={loading || pin.length !== 4}
          >
            {loading ? 'Checking…' : 'Confirm PIN'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default PinModal;
