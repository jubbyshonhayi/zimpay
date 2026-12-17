import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Icon from '../components/Icon';

function Settings() {
  const { user } = useAuth();
  const navigate = useNavigate();
  return (
    <section className="page-card personal-settings-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Personal account</p>
          <h1>Settings</h1>
          <p className="page-description">Manage your profile, transaction security and linked payment accounts.</p>
        </div>
      </div>

      {/* ====== SECURITY ====== */}
      <div className="settings-section">
        <h3>Security</h3>
        <div className="settings-list">
          <button className="settings-item" type="button" onClick={() => navigate('/change-pin')}>
            <div className="settings-item-icon"><Icon name="lock" /></div>
            <div className="settings-item-content">
              <span className="settings-item-title">Change PIN</span>
              <span className="settings-item-desc">Update your transaction security PIN</span>
            </div>
            <span className="settings-item-arrow"><Icon name="chevron" size={18} /></span>
          </button>
        </div>
      </div>

      {/* ====== QR CODES ====== */}
      <div className="settings-section">
        <h3>QR Codes</h3>
        <div className="settings-list">
          <button className="settings-item" type="button" onClick={() => navigate('/qr')}>
            <div className="settings-item-icon"><Icon name="qr" /></div>
            <div className="settings-item-content">
              <span className="settings-item-title">My QR Code</span>
              <span className="settings-item-desc">Show your personal QR code to receive money</span>
            </div>
            <span className="settings-item-arrow"><Icon name="chevron" size={18} /></span>
          </button>
          <button className="settings-item" type="button" onClick={() => navigate('/scan')}>
            <div className="settings-item-icon"><Icon name="scan" /></div>
            <div className="settings-item-content">
              <span className="settings-item-title">Scan QR Code</span>
              <span className="settings-item-desc">Scan someone's QR to send them money</span>
            </div>
            <span className="settings-item-arrow"><Icon name="chevron" size={18} /></span>
          </button>
        </div>
      </div>

      {/* ====== ACCOUNTS ====== */}
      <div className="settings-section">
        <h3>Accounts</h3>
        <div className="settings-list">
          <button className="settings-item" type="button" onClick={() => navigate('/linked-accounts')}>
            <div className="settings-item-icon"><Icon name="bank" /></div>
            <div className="settings-item-content">
              <span className="settings-item-title">Linked Accounts</span>
              <span className="settings-item-desc">Manage EcoCash, bank, and other linked accounts</span>
            </div>
            <span className="settings-item-arrow"><Icon name="chevron" size={18} /></span>
          </button>
        </div>
      </div>

      {/* ====== PROFILE ====== */}
      <div className="settings-section">
        <h3>Profile</h3>
        <div className="settings-list">
          <div className="settings-item static">
            <div className="settings-item-icon"><Icon name="user" /></div>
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