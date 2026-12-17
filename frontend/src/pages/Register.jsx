import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/Alert';
import { useNotification } from '../context/NotificationContext';

function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();
  const { notify } = useNotification();

  const [formData, setFormData] = useState({
    fullName: '',
    phoneNumber: '',
    password: '',
    confirmPassword: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [validationError, setValidationError] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState(0);

  // Password validation criteria
  const passwordRequirements = {
    length: formData.password.length >= 8,
    uppercase: /[A-Z]/.test(formData.password),
    lowercase: /[a-z]/.test(formData.password),
    number: /\d/.test(formData.password),
    special: /[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/.test(formData.password)
  };

  const updatePasswordStrength = (pwd) => {
    let strength = 0;
    if (/[A-Z]/.test(pwd)) strength++;
    if (/[a-z]/.test(pwd)) strength++;
    if (/\d/.test(pwd)) strength++;
    if (/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/.test(pwd)) strength++;
    if (pwd.length >= 8) strength++;
    setPasswordStrength(strength);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));

    if (name === 'password') {
      updatePasswordStrength(value);
    }
    if (validationError) {
      setError('');
      setValidationError(false);
    }
  };

  const isPasswordValid = () => {
    return (
      passwordRequirements.length &&
      passwordRequirements.uppercase &&
      passwordRequirements.lowercase &&
      passwordRequirements.number &&
      passwordRequirements.special
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setValidationError(false);

    // Validation
    if (!formData.fullName.trim() || !formData.phoneNumber.trim() || !formData.password) {
      setError('All fields are required.');
      setValidationError(true);
      return;
    }

    if (!isPasswordValid()) {
      setError('Password does not meet requirements.');
      setValidationError(true);
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match.');
      setValidationError(true);
      return;
    }

    setLoading(true);

    try {
      await register({
        full_name: formData.fullName.trim(),
        phone_number: formData.phoneNumber.trim(),
        password: formData.password,
        confirm_password: formData.confirmPassword
      });
      notify('Account created successfully.', { type: 'success' });
      navigate('/dashboard');
    } catch (err) {
      setError(err.message || 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  };

  const getStrengthColor = () => {
    if (passwordStrength <= 1) return '#dc3545';
    if (passwordStrength <= 3) return '#ffc107';
    return '#28a745';
  };

  return (
    <section className="page-card auth-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Get started</p>
          <h1>Create your Zim Pay account</h1>
        </div>
      </div>

      {error && <Alert type="error" autoDismiss={!validationError}>{error}</Alert>}

      <form className="form-grid" onSubmit={handleSubmit}>
        <label className="form-field">
          <span>Full name</span>
          <input
            type="text"
            placeholder="Jane Doe"
            name="fullName"
            value={formData.fullName}
            onChange={handleChange}
            disabled={loading}
          />
        </label>

        <label className="form-field">
          <span>Phone number</span>
          <input
            type="text"
            placeholder="+263712345678"
            name="phoneNumber"
            value={formData.phoneNumber}
            onChange={handleChange}
            disabled={loading}
          />
        </label>

        <label className="form-field">
          <span>Password</span>
          <input
            type="password"
            placeholder="Create a strong password"
            name="password"
            value={formData.password}
            onChange={handleChange}
            disabled={loading}
          />
          
          {formData.password && (
            <div className="password-strength">
              <div className="strength-bar">
                <div 
                  className="strength-fill" 
                  style={{
                    width: `${(passwordStrength / 5) * 100}%`,
                    backgroundColor: getStrengthColor()
                  }}
                />
              </div>
              <div className="strength-requirements">
                <small style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>{passwordRequirements.length ? '✓' : '✗'}</span> 8+ characters
                </small>
                <small style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>{passwordRequirements.uppercase ? '✓' : '✗'}</span> Uppercase
                </small>
                <small style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>{passwordRequirements.lowercase ? '✓' : '✗'}</span> Lowercase
                </small>
                <small style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>{passwordRequirements.number ? '✓' : '✗'}</span> Number
                </small>
                <small style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span>{passwordRequirements.special ? '✓' : '✗'}</span> Special character
                </small>
              </div>
            </div>
          )}
        </label>

        <label className="form-field">
          <span>Confirm password</span>
          <input
            type="password"
            placeholder="Confirm your password"
            name="confirmPassword"
            value={formData.confirmPassword}
            onChange={handleChange}
            disabled={loading}
          />
          {formData.confirmPassword && formData.password !== formData.confirmPassword && (
            <small style={{ color: '#dc3545' }}>Passwords do not match</small>
          )}
        </label>

        <button 
          className="primary-button" 
          type="submit" 
          disabled={loading || !isPasswordValid() || formData.password !== formData.confirmPassword}
        >
          {loading ? 'Creating account…' : 'Create account'}
        </button>
      </form>

      <div className="info-box">
        <p>Register once and access your wallet, transfer history, and balance anytime.</p>
      </div>
    </section>
  );
}

export default Register;

