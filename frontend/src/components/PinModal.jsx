import { useState } from 'react';
import Alert from './Alert';

function PinModal({ visible, onSubmit, onClose, onErrorClear, error, loading }) {
  const [pin, setPin] = useState('');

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
      <div className="pin-modal-card" role="dialog" aria-modal="true" aria-labelledby="pin-modal-title">
        <h2 id="pin-modal-title">Enter your PIN</h2>
        <p className="small-text">This PIN is required to confirm the transaction.</p>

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
            autoFocus
          />
        </label>

        {error && <Alert type="error" autoDismiss={false}>{error}</Alert>}

        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={loading}>
            Cancel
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
