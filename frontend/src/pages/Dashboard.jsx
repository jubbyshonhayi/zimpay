import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMyMerchant, getTransactions, getUserWallets } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/Alert';
import { describeTransaction } from '../utils/transactions';

function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [wallets, setWallets] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [isMerchant, setIsMerchant] = useState(Boolean(user?.is_merchant));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setError('');

    try {
      const [walletsResponse, txnResponse] = await Promise.all([
        getUserWallets(),
        getTransactions({ limit: 5 }),
      ]);
      setWallets(walletsResponse.data?.data || walletsResponse.data || {});

      const transactionData = txnResponse.data?.data || txnResponse.data || [];
      setTransactions(Array.isArray(transactionData) ? transactionData : []);

      try {
        await getMyMerchant();
        setIsMerchant(true);
      } catch (merchantErr) {
        if (merchantErr.status === 404) {
          setIsMerchant(false);
        }
      }
    } catch (err) {
      setError(err.message || 'Unable to load data.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Personal Dashboard</p>
          <h1>Welcome, {user?.display_name || user?.full_name || user?.phone_number || 'User'}</h1>
        </div>
        <button className="secondary-button" onClick={fetchData} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error && <Alert type="error" onDismiss={() => setError('')}>{error}</Alert>}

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

      <div className="action-grid">
        <button className="primary-button" type="button" onClick={() => navigate('/send')}>Send Money</button>
        <button className="secondary-button" type="button" onClick={() => navigate('/pay-merchant')}>Pay Business</button>
        <button className="secondary-button" type="button" onClick={() => navigate('/deposit')}>Deposit</button>
        <button className="secondary-button" type="button" onClick={() => navigate('/withdraw')}>Withdraw</button>
        <button className="secondary-button" type="button" onClick={() => navigate('/qr')}>My QR</button>
        <button className="secondary-button" type="button" onClick={() => navigate('/scan')}>Scan QR</button>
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
                    <span className="transaction-type">{item.amount} {item.direction || item.title}</span>
                    <span className="transaction-phone">{item.date}</span>
                  </div>
                  <div className="transaction-amount">
                    <span className={`amount ${item.tone}`}>{item.amount}</span>
                    <span className={`status status-${String(txn.status || '').toLowerCase()}`}>{item.status}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <button className="link-button" onClick={() => navigate('/transactions')}>View all transactions</button>
        </div>
      ) : !loading ? (
        <div className="info-box">
          <h3>No transactions yet</h3>
          <p>Start by sending or receiving money to build your transaction history.</p>
        </div>
      ) : null}

      <div className="settings-actions">
        <button className="link-button" type="button" onClick={() => navigate('/settings')}>Settings</button>
        {isMerchant ? (
          <button className="link-button" type="button" onClick={() => navigate('/merchant-dashboard')}>
            My Business →
          </button>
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
