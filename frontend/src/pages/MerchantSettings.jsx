//MerchantSettings.jsx
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMerchantSettings, updateMerchant } from '../services/api';
import Alert from '../components/Alert';
import { useNotification } from '../context/NotificationContext';

function MerchantSettings() {
  const { notify } = useNotification();
  const navigate = useNavigate();
  const [merchant, setMerchant] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    setLoading(true);
    setError('');

    try {
      const response = await getMerchantSettings();
      const settings = response.data?.data || response.data;
      setMerchant(settings);
      setBusinessName(settings?.business_name || '');
    } catch (err) {
      if (err.status === 404) {
        navigate('/become-merchant');
        return;
      }
      setError(err.message || 'Unable to load merchant settings.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadQR = () => {
    if (!merchant?.qr_code) return;
    const link = document.createElement('a');
    link.href = merchant.qr_code;
    link.download = `${merchant.business_name || 'merchant'}_qr.png`;
    link.click();
  };

  const handleShareQR = async () => {
    if (!merchant) return;
    const shareText = `Pay ${merchant.business_name} with ZimPay merchant ID ${merchant.merchant_id}.`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: `${merchant.business_name} - ZimPay`,
          text: shareText,
        });
      } else {
        await navigator.clipboard.writeText(shareText);
        notify('Merchant info copied to clipboard.', { type: 'success' });
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError('Unable to share merchant QR.');
      }
    }
  };

  const handleSave = async () => {
    const name = businessName.trim();
    if (!name) {
      setError('Business name cannot be empty');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const response = await updateMerchant({ business_name: name });
      const settings = response.data?.data || response.data;
      setMerchant(settings);
      setBusinessName(settings?.business_name || name);
      notify('Merchant settings saved.', { type: 'success' });
    } catch (err) {
      setError(err.message || 'Unable to save merchant settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusToggle = async () => {
    if (!merchant) return;
    setSaving(true);
    setError('');
    try {
      const response = await updateMerchant({ is_active: !merchant.is_active });
      const settings = response.data?.data || response.data;
      setMerchant(settings);
      notify(settings.is_active ? 'Incoming payments are active.' : 'Incoming payments are paused.', { type: 'success' });
    } catch (err) {
      setError(err.message || 'Unable to update business status.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <section className="page-card">
        <div className="loader">Loading merchant settings...</div>
      </section>
    );
  }

  return (
    <section className="page-card merchant-settings-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Business settings</p>
          <h1>{merchant?.business_name || 'Merchant'}</h1>
          {merchant?.merchant_id && <p className="page-description">Merchant ID {merchant.merchant_id}</p>}
          <p className="page-description">Manage your business profile, payment availability and customer-facing QR code.</p>
        </div>
      </div>

      {error && <Alert type="error" autoDismiss={false} onDismiss={() => setError('')}>{error}</Alert>}

      {merchant && (
        <div className="merchant-card">
          <h3>Business profile</h3>
          <form
            className="merchant-profile-form"
            onSubmit={(event) => {
              event.preventDefault();
              handleSave();
            }}
          >
            <div className="form-group">
              <label className="form-label" htmlFor="merchant-business-name">Business name</label>
              <input
                id="merchant-business-name"
                className="form-input"
                value={businessName}
                onChange={(event) => setBusinessName(event.target.value)}
                maxLength={120}
                required
                disabled={saving}
              />
            </div>
            <div className="settings-actions">
              <button className="primary-button" type="submit" disabled={saving || !businessName.trim()}>
                {saving ? 'Saving...' : 'Save'}
              </button>
              <button className="secondary-button" type="button" onClick={handleStatusToggle} disabled={saving}>
                {merchant.is_active ? 'Pause incoming payments' : 'Activate business'}
              </button>
            </div>
          </form>
        </div>
      )}

      {merchant?.qr_code && (
        <div className="merchant-card">
          <h3>Merchant QR</h3>
          <div className="qr-section">
            <img src={merchant.qr_code} alt={`${merchant.business_name} merchant QR`} className="qr-code" />
            <div className="qr-info">
              <p className="qr-id"><strong>{merchant.merchant_id}</strong></p>
              <p className="qr-help">This QR is for merchant payments only.</p>
            </div>
          </div>
          <div className="settings-actions">
            <button className="secondary-button" type="button" onClick={handleDownloadQR}>
              Download QR
            </button>
            <button className="secondary-button" type="button" onClick={handleShareQR}>
              Share QR
            </button>
          </div>
        </div>
      )}

      <button className="secondary-button" type="button" onClick={() => navigate('/merchant-dashboard')}>
        Back to Merchant Dashboard
      </button>
    </section>
  );
}

export default MerchantSettings;
