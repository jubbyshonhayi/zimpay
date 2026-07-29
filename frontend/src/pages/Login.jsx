import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/Alert';

function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (!phoneNumber.trim() || !password) {
      setError('Phone number and password are required.');
      return;
    }

    setLoading(true);

    try {
      await login({ phone_number: phoneNumber.trim(), password });
      navigate('/dashboard');
    } catch (err) {
      setError(err.message || 'Unable to sign in. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="page-card auth-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Welcome back</p>
          <h1>Login to Zim Pay</h1>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      <form className="form-grid" onSubmit={handleSubmit}>
        <label className="form-field">
          <span>Phone number</span>
          <input
            type="text"
            placeholder="+263 77 123 4567"
            value={phoneNumber}
            onChange={(event) => setPhoneNumber(event.target.value)}
            disabled={loading}
          />
        </label>


        <label className="form-field">
          <span>Password</span>
          <input
            type="password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={loading}
          />
        </label>

        <button className="primary-button" type="submit" disabled={loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      
      <div className="info-box">
        <p>Use your phone number and password to securely access your Zim Pay wallet.</p>
      </div>
    </section>
  );
}

export default Login;
