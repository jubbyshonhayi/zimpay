import { useState } from 'react';
import { changeTransactionPin } from '../services/api';
import Alert from '../components/Alert';
import { useNotification } from '../context/NotificationContext';

function ChangePin() {
  const { notify } = useNotification();
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [validationError, setValidationError] = useState(false);

  const updatePin = (setter) => (value) => {
    setter(value.replace(/[^0-9]/g, ''));
    if (validationError) {
      setError('');
      setValidationError(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setValidationError(false);

    if (oldPin.length !== 4 || newPin.length !== 4 || confirmNewPin.length !== 4) {
      setError('All PIN fields must be 4 digits.');
      setValidationError(true);
      return;
    }

    if (newPin !== confirmNewPin) {
      setError('New PIN entries do not match.');
      setValidationError(true);
      return;
    }

    setLoading(true);
    try {
      await changeTransactionPin({
        old_pin: oldPin,
        new_pin: newPin,
        confirm_new_pin: confirmNewPin
      });
      notify('Your PIN has been updated.', { type: 'success' });
      setOldPin('');
      setNewPin('');
      setConfirmNewPin('');
    } catch (err) {
      setError(err.message || 'Unable to change PIN.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="page-card security-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Security PIN</p>
          <h1>Change your PIN</h1>
          <p className="page-description">
            Verify your current PIN, then enter and confirm your new 4-digit PIN.
          </p>
        </div>
      </div>

      {error && <Alert type="error" autoDismiss={!validationError}>{error}</Alert>}

      <form className="form-grid" onSubmit={handleSubmit}>
        <label className="form-field">
          <span>Current PIN</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            maxLength={4}
            value={oldPin}
            onChange={(event) => updatePin(setOldPin)(event.target.value)}
            placeholder="••••"
            disabled={loading}
            required
          />
        </label>

        <label className="form-field">
          <span>New PIN</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={4}
            value={newPin}
            onChange={(event) => updatePin(setNewPin)(event.target.value)}
            placeholder="••••"
            disabled={loading}
            required
          />
        </label>

        <label className="form-field">
          <span>Confirm new PIN</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={4}
            value={confirmNewPin}
            onChange={(event) => updatePin(setConfirmNewPin)(event.target.value)}
            placeholder="••••"
            disabled={loading}
            required
          />
        </label>

        <button className="primary-button" type="submit" disabled={loading || newPin.length !== 4 || confirmNewPin.length !== 4 || oldPin.length !== 4}>
          {loading ? 'Updating PIN…' : 'Change PIN'}
        </button>
      </form>

      <div className="info-box">
        <h3>Keep your PIN safe</h3>
        <p>
          Your PIN is never shown or stored in plain text. If you forget it, you will need support to reset it.
        </p>
      </div>
    </section>
  );
}

export default ChangePin;
