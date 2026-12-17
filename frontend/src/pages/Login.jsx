import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/Alert';
import { useNotification } from '../context/NotificationContext';

function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const { notify } = useNotification();

  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [validationError, setValidationError] = useState(false);

  const updateField = (setter) => (value) => {
    setter(value);
    if (validationError) {
      setError('');
      setValidationError(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setValidationError(false);

    if (!phoneNumber.trim() || !password) {
      setError('Phone number and password are required.');
      setValidationError(true);
      return;
    }

    setLoading(true);

    try {
      await login({ phone_number: phoneNumber.trim(), password });
      notify('Welcome back. You are signed in.', { type: 'success' });
      navigate('/dashboard');
    } catch (err) {
      setError(err.message || 'Unable to sign in. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-layout">
      <aside className="auth-intro">
        <p className="eyebrow">Everyday money, made clear</p>
        <h2>Your wallet, ready when you are.</h2>
        <p>Manage your balances and move money with a clear record of every transaction.</p>
        <ul>
          <li>USD and ZWL wallets in one place</li>
          <li>Secure confirmation for money movement</li>
          <li>Personal and business accounts kept distinct</li>
        </ul>
      </aside>
      <section className="page-card auth-card">
        <div className="page-header">
          <div>
            <p className="eyebrow">Welcome back</p>
            <h1>Login to Zim Pay</h1>
            <p className="page-description">Sign in with the phone number on your account.</p>
          </div>
        </div>

        {error && <Alert type="error" autoDismiss={!validationError}>{error}</Alert>}

        <form className="form-grid" onSubmit={handleSubmit}>
          <label className="form-field">
            <span>Phone number</span>
            <input
              type="tel"
              autoComplete="tel"
              placeholder="+263 77 123 4567"
              value={phoneNumber}
              onChange={(event) => updateField(setPhoneNumber)(event.target.value)}
              disabled={loading}
            />
          </label>

          <label className="form-field">
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => updateField(setPassword)(event.target.value)}
              disabled={loading}
            />
          </label>

          <button className="primary-button" type="submit" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div className="info-box">
          <p>Your sign-in details protect access to your wallet and transaction history.</p>
        </div>
      </section>
    </div>
  );
}

export default Login;
