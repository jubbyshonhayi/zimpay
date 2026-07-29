import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getMerchantSettings } from '../services/api';
import Alert from '../components/Alert';

function Settings() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [shareSuccess, setShareSuccess] = useState('');
  const [merchant, setMerchant] = useState(null);
  const [merchantLoading, setMerchantLoading] = useState(true);

  useEffect(() => {
    fetchMerchantSettings();
  }, []);

  const fetchMerchantSettings = async () => {
    setMerchantLoading(true);
    try {
      const response = await getMerchantSettings();
      setMerchant(response.data?.data || response.data);
    } catch {
      setMerchant(null);
    } finally {
      setMerchantLoading(false);
    }
  };

  const qrUrl = merchant?.qr_code || '';

  const handleDownloadMerchantQR = () => {
    if (!qrUrl) return;
    const link = document.createElement('a');
    link.href = qrUrl;
    link.download = `${merchant?.business_name || 'merchant'}_qr.png`;
    link.click();
  };

  const handleShareMerchantQR = async () => {
    if (!merchant) return;
    const shareText = `Pay ${merchant.business_name} with ZimPay! Merchant ID: ${merchant.merchant_id}`;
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
        setError('Unable to share merchant info.');
      }
    }
  };

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Account Settings</h1>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {shareSuccess && <Alert type="success">{shareSuccess}</Alert>}

      {/* ====== MERCHANT QR SECTION ====== */}
      {!merchantLoading && merchant && merchant.is_active && (
        <div className="settings-section">
          <h3>Merchant QR</h3>
          <div className="settings-list">
            <div className="settings-item" style={{ flexDirection: 'column', alignItems: 'center', gap: '0.75rem', padding: '1.25rem' }}>
              {qrUrl && (
                <div style={{ textAlign: 'center' }}>
                  <img
                    src={qrUrl}
                    alt={`${merchant.business_name} QR`}
                    style={{ width: 160, height: 160, borderRadius: 12, background: '#fff', padding: 8 }}
                  />
                  <p style={{ fontSize: '0.8rem', color: '#6b7280', marginTop: 6 }}>
                    {merchant.business_name}
                  </p>
                  <p style={{ fontSize: '0.75rem', color: '#374151', fontWeight: 600, fontFamily: 'monospace' }}>
                    Merchant ID: {merchant.merchant_id}
                  </p>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  className="secondary-button"
                  type="button"
                  style={{ fontSize: '0.8rem', padding: '8px 16px' }}
                  onClick={handleDownloadMerchantQR}
                >
                  ⬇ Download QR
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  style={{ fontSize: '0.8rem', padding: '8px 16px' }}
                  onClick={handleShareMerchantQR}
                >
                  📤 Share QR
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====== SECURITY ====== */}
      <div className="settings-section">
        <h3>Security</h3>
        <div className="settings-list">
          <button className="settings-item" type="button" onClick={() => navigate('/change-pin')}>
            <div className="settings-item-icon">🔐</div>
            <div className="settings-item-content">
              <span className="settings-item-title">Change PIN</span>
              <span className="settings-item-desc">Update your transaction security PIN</span>
            </div>
            <span className="settings-item-arrow">→</span>
          </button>
        </div>
      </div>

      {/* ====== QR CODES ====== */}
      <div className="settings-section">
        <h3>QR Codes</h3>
        <div className="settings-list">
          <button className="settings-item" type="button" onClick={() => navigate('/qr')}>
            <div className="settings-item-icon">📱</div>
            <div className="settings-item-content">
              <span className="settings-item-title">My QR Code</span>
              <span className="settings-item-desc">Show your personal QR code to receive money</span>
            </div>
            <span className="settings-item-arrow">→</span>
          </button>
          <button className="settings-item" type="button" onClick={() => navigate('/scan')}>
            <div className="settings-item-icon">📷</div>
            <div className="settings-item-content">
              <span className="settings-item-title">Scan QR Code</span>
              <span className="settings-item-desc">Scan someone's QR to send them money</span>
            </div>
            <span className="settings-item-arrow">→</span>
          </button>
        </div>
      </div>

      {/* ====== ACCOUNTS ====== */}
      <div className="settings-section">
        <h3>Accounts</h3>
        <div className="settings-list">
          <button className="settings-item" type="button" onClick={() => navigate('/linked-accounts')}>
            <div className="settings-item-icon">🏦</div>
            <div className="settings-item-content">
              <span className="settings-item-title">Linked Accounts</span>
              <span className="settings-item-desc">Manage EcoCash, bank, and other linked accounts</span>
            </div>
            <span className="settings-item-arrow">→</span>
          </button>
        </div>
      </div>

      {/* ====== PROFILE ====== */}
      <div className="settings-section">
        <h3>Profile</h3>
        <div className="settings-list">
          <div className="settings-item static">
            <div className="settings-item-icon">👤</div>
            <div className="settings-item-content">
              <span className="settings-item-title">{user?.display_name || user?.full_name || user?.phone_number}</span>
              <span className="settings-item-desc">{user?.phone_number}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default Settings;