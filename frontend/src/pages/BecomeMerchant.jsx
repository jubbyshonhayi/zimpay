import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createMerchant } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/Alert';
import { useNotification } from '../context/NotificationContext';

function BecomeMerchant() {
  const { updateUser } = useAuth();
  const { notify } = useNotification();
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    business_name: '',
    category: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      await createMerchant(formData);
      updateUser({ is_merchant: true });
      notify('Merchant profile created successfully.', { type: 'success' });
      navigate('/merchant-dashboard');
    } catch (err) {
      setError(err.message || 'Failed to create merchant profile');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="page-card merchant-onboarding-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Business</p>
          <h1>Become a Merchant</h1>
          <p className="page-description">
            Set up your business profile to start receiving payments from customers.
          </p>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      <form onSubmit={handleSubmit} className="form-card">
        <div className="form-group">
          <label htmlFor="business_name" className="form-label">
            Business Name *
          </label>
          <input
            type="text"
            id="business_name"
            name="business_name"
            value={formData.business_name}
            onChange={handleChange}
            className="form-input"
            placeholder="Enter your business name"
            required
          />
        </div>

        <div className="form-group">
          <label htmlFor="category" className="form-label">
            Business Category
          </label>
          <select
            id="category"
            name="category"
            value={formData.category}
            onChange={handleChange}
            className="form-select"
          >
            <option value="">Select a category (optional)</option>
            <option value="RETAIL">Retail</option>
            <option value="FOOD">Food & Beverage</option>
            <option value="SERVICES">Services</option>
            <option value="TECHNOLOGY">Technology</option>
            <option value="HEALTHCARE">Healthcare</option>
            <option value="EDUCATION">Education</option>
            <option value="OTHER">Other</option>
          </select>
        </div>

        <div className="form-actions">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="secondary-button"
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="primary-button"
            disabled={loading || !formData.business_name.trim()}
          >
            {loading ? 'Creating Profile…' : 'Become a Merchant'}
          </button>
        </div>
      </form>
    </section>
  );
}

export default BecomeMerchant;