//Dashboard.jsx
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMyMerchant, getTransactions, getUserWallets, getMerchantSummary } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/Alert';
import { describeTransaction } from '../utils/transactions';

function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [wallets, setWallets] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [merchant, setMerchant] = useState(null);
  const [merchantSummary, setMerchantSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('personal');
  const [shareSuccess, setShareSuccess] = useState('');

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setError('');

    try {
      const walletsResponse = await getUserWallets();
      setWallets(walletsResponse.data?.data || walletsResponse.data || {});

      const txnResponse = await getTransactions({ limit: 5 });
      const transactionData = txnResponse.data?.data || txnResponse.data || [];
      setTransactions(Array.isArray(transactionData) ? transactionData : []);

      try {
        const merchantResponse = await getMyMerchant();
        setMerchant(merchantResponse.data?.data || merchantResponse.data);
      } catch (merchantErr) {
        setMerchant(null);
      }

      try {
        const summaryResponse = await getMerchantSummary();
        const summaryData = summaryResponse.data?.data || summaryResponse.data;
        setMerchantSummary(summaryData);
      } catch (summaryErr) {
        setMerchantSummary(null);
      }
    } catch (err) {
      setError(err.message || 'Unable to load data.');
    } finally {
      setLoading(false);
    }
  };

  const isMerchantUser = wallets?.is_merchant || merchant?.is_active || user?.is_merchant;

  const qrValue = merchant ? JSON.stringify({ type: 'merchant', merchant_id: merchant.merchant_id }) : '';
  const qrUrl = qrValue
    ? `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrValue)}`
    : '';

  const handleDownloadMerchantQR = () => {
    if (!qrUrl) return;
    const link = document.createElement('a');
    link.href = qrUrl;
    link.download = `${merchant.business_name || 'merchant'}-qr.png`;
    link.click();
  };

  const handleShareMerchantQR = async () => {
    if (!merchant) return;
    const shareText = `Pay ${merchant.business_name} with ZimPay merchant ID ${merchant.merchant_id}.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${merchant.business_name} - ZimPay`, text: shareText });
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

  // Compute monthly revenue broken out by currency
  const monthEarnings = merchantSummary?.recent_payments
    ? merchantSummary.recent_payments.reduce(
        (totals, txn) => {
          if (txn.status !== 'SUCCESS' || !txn.currency) return totals;
          if (txn.currency === 'USD' || txn.currency === 'ZWL') {
            totals[txn.currency] += Number(txn.amount || 0);
          }
          return totals;
        },
        { USD: 0, ZWL: 0 }
      )
    : { USD: 0, ZWL: 0 };

  const usdMerchantWallet = wallets?.merchant_wallets?.find((w) => w.currency === 'USD');
  const zwlMerchantWallet = wallets?.merchant_wallets?.find((w) => w.currency === 'ZWL');

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">
            {mode === 'merchant' ? 'Merchant Dashboard' : 'Personal Dashboard'}
          </p>
          <h1>Welcome back, {user?.display_name || user?.full_name || user?.phone_number || 'User'}</h1>
        </div>
        <button className="secondary-button" onClick={fetchData} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {shareSuccess && <Alert type="success">{shareSuccess}</Alert>}

      {/* ================= PERSONAL MODE ================= */}
      {mode === 'personal' && (
        <>
          <div className="summary-grid">
            <div className="summary-card">
              <p className="summary-label">Phone</p>
              <p className="summary-value">{user?.phone_number || 'Not available'}</p>
            </div>
            <div className="summary-card">
              <p className="summary-label">Name</p>
              <p className="summary-value">{user?.display_name || user?.full_name || user?.phone_number || 'User'}</p>
            </div>
          </div>

          <div className="wallet-section">
            <h3>Personal Wallets</h3>
            <div className="wallet-grid">
              <div className="wallet-card">
                <div className="wallet-header">
                  <span className="wallet-currency">USD</span>
                  <span className="wallet-label">US Dollar</span>
                </div>
                <div className="wallet-balance">
                  ${wallets?.usd_wallet ? Number(wallets.usd_wallet.balance).toFixed(2) : '0.00'}
                </div>
                {wallets?.usd_wallet?.is_frozen && <p className="wallet-status frozen">Frozen</p>}
              </div>

              <div className="wallet-card">
                <div className="wallet-header">
                  <span className="wallet-currency">ZWL</span>
                  <span className="wallet-label">ZWL</span>
                </div>
                <div className="wallet-balance">
                  ZWL {wallets?.zwl_wallet ? Number(wallets.zwl_wallet.balance).toFixed(2) : '0.00'}
                </div>
                {wallets?.zwl_wallet?.is_frozen && <p className="wallet-status frozen">Frozen</p>}
              </div>
            </div>
          </div>

          {/* ACTION BUTTONS - Repositioned between Wallets and Transactions */}
          <div className="action-grid">
            <button className="primary-button" type="button" onClick={() => navigate('/send')}>
              Send Money
            </button>
            <button className="secondary-button" type="button" onClick={() => navigate('/pay-merchant')}>
              Pay Business
            </button>
            <button className="secondary-button" type="button" onClick={() => navigate('/deposit')}>
              Deposit
            </button>
            <button className="secondary-button" type="button" onClick={() => navigate('/withdraw')}>
              Withdraw
            </button>
            <button className="secondary-button" type="button" onClick={() => navigate('/qr')}>
              My QR
            </button>
            <button className="secondary-button" type="button" onClick={() => navigate('/scan')}>
              Scan QR
            </button>
          </div>

          {transactions.length > 0 ? (
            <div className="recent-transactions">
              <h3>Recent Transactions</h3>
              <div className="transaction-list">
                {transactions.map((txn) => {
                  const item = describeTransaction(txn);
                  return (
                    <div key={txn.reference || txn.id} className="transaction-item">
                      <div className="transaction-info">
                        <span className="transaction-type">
                          {item.amount} {item.direction || item.title}
                        </span>
                        <span className="transaction-phone">{item.date}</span>
                      </div>
                      <div className="transaction-amount">
                        <span className={`amount ${item.tone}`}>{item.amount}</span>
                        <span className={`status status-${String(txn.status || '').toLowerCase()}`}>
                          {item.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <button className="link-button" onClick={() => navigate('/transactions')}>
                View all transactions
              </button>
            </div>
          ) : !loading ? (
            <div className="info-box">
              <h3>No transactions yet</h3>
              <p>Start by sending or receiving money to build your transaction history.</p>
            </div>
          ) : null}
        </>
      )}

      {/* ================= MERCHANT MODE ================= */}
      {mode === 'merchant' && (
        <>
          {/* Merchant Basic Info */}
          {merchant && (
            <div className="summary-grid">
              <div className="summary-card">
                <p className="summary-label">Business Name</p>
                <p className="summary-value">{merchant.business_name}</p>
              </div>
              <div className="summary-card">
                <p className="summary-label">Merchant ID</p>
                <p className="summary-value">{merchant.merchant_id}</p>
              </div>
              <div className="summary-card">
                <p className="summary-label">Status</p>
                <p className="summary-value" style={{ color: merchant.is_active ? '#166534' : '#991b1b' }}>
                  {merchant.is_active ? 'Active' : 'Inactive'}
                </p>
              </div>
            </div>
          )}

          {/* Merchant Wallets */}
          <div className="wallet-section">
            <h3>Business Wallets</h3>
            <div className="wallet-grid">
              <div className="wallet-card">
                <div className="wallet-header">
                  <span className="wallet-currency">USD</span>
                  <span className="wallet-label">{usdMerchantWallet?.merchant_name || 'Business'}</span>
                </div>
                <div className="wallet-balance">
                  ${usdMerchantWallet ? Number(usdMerchantWallet.balance).toFixed(2) : '0.00'}
                </div>
                {usdMerchantWallet?.is_frozen && <p className="wallet-status frozen">Frozen</p>}
              </div>

              <div className="wallet-card">
                <div className="wallet-header">
                  <span className="wallet-currency">ZWL</span>
                  <span className="wallet-label">{zwlMerchantWallet?.merchant_name || 'Business'}</span>
                </div>
                <div className="wallet-balance">
                  ZWL {zwlMerchantWallet ? Number(zwlMerchantWallet.balance).toFixed(2) : '0.00'}
                </div>
                {zwlMerchantWallet?.is_frozen && <p className="wallet-status frozen">Frozen</p>}
              </div>
            </div>
          </div>

          {/* Merchant Insights */}
          {merchantSummary && (
            <div className="wallet-section">
              <h3>Business Insights</h3>
              <div className="summary-grid">
                <div className="summary-card">
                  <p className="summary-label">Total Revenue</p>
                  <p className="summary-value">{merchantSummary.total_received || '0.00'}</p>
                </div>
                <div className="summary-card">
                  <p className="summary-label">Total Payments</p>
                  <p className="summary-value">{merchantSummary.number_of_payments || 0}</p>
                </div>
                <div className="summary-card">
                  <p className="summary-label">Monthly Revenue</p>
                  <p className="summary-value">
                    {usdMerchantWallet && zwlMerchantWallet
                      ? `$${monthEarnings.USD.toFixed(2)} · ZWL ${monthEarnings.ZWL.toFixed(2)}`
                      : usdMerchantWallet
                      ? `$${monthEarnings.USD.toFixed(2)}`
                      : `ZWL ${monthEarnings.ZWL.toFixed(2)}`}
                  </p>
                </div>
              </div>

              {merchantSummary.recent_payments?.length > 0 && (
                <div className="recent-transactions" style={{ marginTop: '1rem' }}>
                  <h4>Recent Payments</h4>
                  <div className="transaction-list">
                    {merchantSummary.recent_payments.map((txn) => {
                      const item = describeTransaction(txn);
                      return (
                        <div key={txn.reference || txn.id} className="transaction-item">
                          <div className="transaction-info">
                            <span className="transaction-type">{item.title}</span>
                            <span className="transaction-phone">{item.date}</span>
                          </div>
                          <div className="transaction-amount">
                            <span className={`amount positive`}>{item.amount}</span>
                            <span className={`status status-${String(txn.status || '').toLowerCase()}`}>
                              {item.status}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {!merchantSummary && !loading && (
            <div className="info-box">
              <h3>No business data yet</h3>
              <p>Start receiving payments to see your business insights.</p>
            </div>
          )}

          {/* Merchant Settings (inside merchant mode) */}
          {merchant && (
            <div className="wallet-section">
              <h3>Merchant Settings</h3>
              <div className="merchant-settings-grid">
                {/* Business QR */}
                <div className="summary-card">
                  <p className="summary-label">Business QR Code</p>
                  {qrUrl && (
                    <div style={{ marginTop: '0.5rem', textAlign: 'center' }}>
                      <img
                        src={qrUrl}
                        alt="Merchant QR"
                        style={{ width: 140, height: 140, borderRadius: 12, background: '#fff', padding: 8 }}
                      />
                      <p style={{ fontSize: '0.75rem', color: '#6b7280', marginTop: 4 }}>
                        Customers scan this to pay you
                      </p>
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <button
                      className="secondary-button"
                      type="button"
                      style={{ flex: 1, fontSize: '0.8rem', padding: '8px 12px' }}
                      onClick={handleDownloadMerchantQR}
                    >
                      Download QR
                    </button>
                    <button
                      className="secondary-button"
                      type="button"
                      style={{ flex: 1, fontSize: '0.8rem', padding: '8px 12px' }}
                      onClick={handleShareMerchantQR}
                    >
                      Share
                    </button>
                  </div>
                </div>

                {/* Toggle Active/Inactive */}
                <div className="summary-card">
                  <p className="summary-label">Business Status</p>
                  <p style={{ marginTop: 8, fontWeight: 600 }}>
                    {merchant.is_active ? '🟢 Accepting Payments' : '🔴 Not Accepting Payments'}
                  </p>
                  <button
                    className="secondary-button"
                    type="button"
                    style={{ marginTop: 8, fontSize: '0.8rem', padding: '8px 12px', width: '100%' }}
                    onClick={async () => {
                      try {
                        const { default: api } = await import('../services/api');
                        await api.patch('/api/merchants/me/', { is_active: !merchant.is_active });
                        fetchData();
                      } catch (err) {
                        setError('Failed to update business status');
                      }
                    }}
                  >
                    {merchant.is_active ? 'Pause Payments' : 'Activate Business'}
                  </button>
                </div>
              </div>

              {/* Business Name Update */}
              <div className="summary-card" style={{ marginTop: '0.5rem' }}>
                <p className="summary-label">Business Name</p>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <input
                    type="text"
                    id="business-name-edit"
                    defaultValue={merchant.business_name}
                    style={{ flex: 1, padding: '8px 12px', borderRadius: 12, border: '1px solid #d1d5db', fontSize: '0.9rem' }}
                    placeholder="Business name"
                  />
                  <button
                    className="primary-button"
                    type="button"
                    style={{ fontSize: '0.8rem', padding: '8px 12px' }}
                    onClick={async () => {
                      const input = document.getElementById('business-name-edit');
                      const newName = input?.value?.trim();
                      if (!newName) {
                        setError('Business name cannot be empty');
                        return;
                      }
                      try {
                        const { default: api } = await import('../services/api');
                        await api.patch('/api/merchants/me/', { business_name: newName });
                        setError('');
                        fetchData();
                      } catch (err) {
                        setError('Failed to update business name');
                      }
                    }}
                  >
                    Update
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ================= MODE SWITCHER & SETTINGS LINKS ================= */}
      <div className="settings-actions">
        <button className="link-button" type="button" onClick={() => navigate('/settings')}>Settings</button>
        {isMerchantUser ? (
          mode === 'merchant' ? (
            <button className="link-button" type="button" onClick={() => setMode('personal')}>
              ← Personal Dashboard
            </button>
          ) : (
            <button className="link-button" type="button" onClick={() => setMode('merchant')}>
              My Business →
            </button>
          )
        ) : (
          <button className="link-button" type="button" onClick={() => navigate('/become-merchant')}>
            Become a Merchant
          </button>
        )}
      </div>
    </section>
  );
}

export default Dashboard;