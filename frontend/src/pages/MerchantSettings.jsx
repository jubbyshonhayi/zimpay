//MerchantSettings.jsx
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMerchantSettings } from '../services/api';
import Alert from '../components/Alert';

function MerchantSettings() {
  const navigate = useNavigate();
  const [merchant, setMerchant] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [shareSuccess, setShareSuccess] = useState('');

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    setLoading(true);
    setError('');

    try {
      const response = await getMerchantSettings();
      setMerchant(response.data?.data || response.data);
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
        setShareSuccess('Merchant info copied to clipboard.');
        setTimeout(() => setShareSuccess(''), 3000);
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError('Unable to share merchant QR.');
      }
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
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Merchant Settings</p>
          <h1>{merchant?.business_name || 'Merchant'}</h1>
          {merchant?.merchant_id && <p className="page-description">Merchant ID {merchant.merchant_id}</p>}
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {shareSuccess && <Alert type="success">{shareSuccess}</Alert>}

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
