import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { setTransactionPin } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/Alert';

function SetPin() {
  const navigate = useNavigate();
  const { updateUser, user } = useAuth();
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    if (pin.length !== 4 || confirmPin.length !== 4) {
      setError('Enter a 4-digit PIN and confirm it.');
      return;
    }

    if (pin !== confirmPin) {
      setError('PIN entries do not match.');
      return;
    }

    setLoading(true);
    try {
      await setTransactionPin({ pin, confirm_pin: confirmPin });
      updateUser({ pin_set: true });
      setSuccess('Your PIN was set successfully.');
      setTimeout(() => navigate('/dashboard'), 800);
    } catch (err) {
      setError(err.message || 'Unable to set PIN.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Security PIN</p>
          <h1>Set your 4-digit PIN</h1>
          <p className="page-description">
            A PIN keeps your money safe when you send, withdraw, or pay a merchant.
          </p>
        </div>
      </div>

      {success && <Alert type="success">{success}</Alert>}
      {error && <Alert type="error">{error}</Alert>}

      <form className="form-grid" onSubmit={handleSubmit}>
        <label className="form-field">
          <span>Enter PIN</span>
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/[^0-9]/g, ''))}
            placeholder="••••"
            disabled={loading}
            required
          />
        </label>

        <label className="form-field">
          <span>Confirm PIN</span>
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={confirmPin}
            onChange={(event) => setConfirmPin(event.target.value.replace(/[^0-9]/g, ''))}
            placeholder="••••"
            disabled={loading}
            required
          />
        </label>

        <button className="primary-button" type="submit" disabled={loading || pin.length !== 4 || confirmPin.length !== 4}>
          {loading ? 'Saving PIN…' : 'Set PIN'}
        </button>
      </form>

      <div className="info-box">
        <h3>Why this PIN matters</h3>
        <p>
          This PIN keeps your money safe. You will use it when sending money, withdrawing cash, or paying merchants.
        </p>
      </div>
    </section>
  );
}

export default SetPin;
