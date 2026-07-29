import { useState } from 'react';
import { changeTransactionPin } from '../services/api';
import Alert from '../components/Alert';

function ChangePin() {
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    if (oldPin.length !== 4 || newPin.length !== 4 || confirmNewPin.length !== 4) {
      setError('All PIN fields must be 4 digits.');
      return;
    }

    if (newPin !== confirmNewPin) {
      setError('New PIN entries do not match.');
      return;
    }

    setLoading(true);
    try {
      await changeTransactionPin({
        old_pin: oldPin,
        new_pin: newPin,
        confirm_new_pin: confirmNewPin
      });
      setSuccess('Your PIN has been updated.');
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
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Security PIN</p>
          <h1>Change your PIN</h1>
          <p className="page-description">
            Enter your current PIN, then choose a new 4-digit PIN.
          </p>
        </div>
      </div>

      {success && <Alert type="success">{success}</Alert>}
      {error && <Alert type="error">{error}</Alert>}

      <form className="form-grid" onSubmit={handleSubmit}>
        <label className="form-field">
          <span>Current PIN</span>
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={oldPin}
            onChange={(event) => setOldPin(event.target.value.replace(/[^0-9]/g, ''))}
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
            maxLength={4}
            value={newPin}
            onChange={(event) => setNewPin(event.target.value.replace(/[^0-9]/g, ''))}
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
            maxLength={4}
            value={confirmNewPin}
            onChange={(event) => setConfirmNewPin(event.target.value.replace(/[^0-9]/g, ''))}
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
