import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Alert from '../components/Alert';
import Icon from '../components/Icon';
import { useAuth } from '../context/AuthContext';
import { getTransactions, getUserWallets } from '../services/api';
import { describeTransaction, formatMoney } from '../utils/transactions';

const walletsToDisplay = [
  { currency: 'USD', label: 'US Dollar', key: 'usd_wallet' },
  { currency: 'ZWL', label: 'Zimbabwe Dollar', key: 'zwl_wallet' },
];

const primaryActions = [
  {
    label: 'Send money',
    description: 'Transfer to another person',
    to: '/send',
    icon: 'send',
  },
  {
    label: 'Receive money',
    description: 'Show your personal QR code',
    to: '/qr',
    icon: 'qr',
  },
  {
    label: 'Scan to pay',
    description: 'Pay by scanning a QR code',
    to: '/scan',
    icon: 'scan',
  },
];

const secondaryActions = [
  { label: 'Deposit', to: '/deposit', icon: 'deposit' },
  { label: 'Withdraw', to: '/withdraw', icon: 'withdraw' },
];

function Dashboard() {
  const { user } = useAuth();
  const [wallets, setWallets] = useState(null);
  const [transactions, setTransactions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setError('');

    try {
      const [walletsResponse, transactionsResponse] = await Promise.all([
        getUserWallets(),
        getTransactions({ limit: 5 }),
      ]);
      const walletData = walletsResponse.data?.data || walletsResponse.data || {};
      const transactionPayload = transactionsResponse?.data?.data ?? transactionsResponse?.data;
      const transactionData = Array.isArray(transactionPayload)
        ? transactionPayload
        : Array.isArray(transactionPayload?.transactions)
          ? transactionPayload.transactions
          : [];

      setWallets(walletData);
      setTransactions(transactionData.slice(0, 5));
    } catch (err) {
      setError(err.message || 'Unable to load your dashboard. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const displayName = user?.display_name || user?.full_name || 'there';
  const isMerchant = wallets?.is_merchant ?? user?.is_merchant ?? false;

  return (
    <section className="page-card dashboard-page" aria-labelledby="dashboard-title">
      <header className="page-header dashboard-header">
        <div>
          <p className="eyebrow">Personal account</p>
          <h1 id="dashboard-title">Welcome, {displayName}</h1>
          {user?.phone_number && (
            <p className="dashboard-account-detail">{user.phone_number}</p>
          )}
        </div>
        <button
          className="secondary-button"
          type="button"
          onClick={fetchData}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {error && <Alert type="error" onDismiss={() => setError('')}>{error}</Alert>}

      <section className="dashboard-section" aria-labelledby="wallet-overview-title">
        <h2 id="wallet-overview-title">Wallet overview</h2>
        <div className="dashboard-wallet-grid" aria-busy={loading && !wallets}>
          {walletsToDisplay.map(({ currency, label, key }) => {
            const wallet = wallets?.[key];
            const balance = wallets
              ? formatMoney(wallet?.balance ?? 0, currency)
              : '—';

            return (
              <article className="wallet-card" key={currency}>
                <div className="wallet-header">
                  <span className="wallet-currency">{currency}</span>
                  <span className="wallet-label">{label}</span>
                </div>
                <p className="wallet-balance" aria-label={`${currency} wallet balance`}>
                  {balance}
                </p>
                {wallet?.is_frozen && <p className="wallet-status frozen">Wallet frozen</p>}
              </article>
            );
          })}
        </div>
      </section>

      <section className="dashboard-section" aria-labelledby="quick-actions-title">
        <div className="dashboard-section-heading">
          <h2 id="quick-actions-title">Quick actions</h2>
          <p>Move money and manage your wallet.</p>
        </div>
        <div className="dashboard-primary-actions">
          {primaryActions.map(({ label, description, to, icon }, index) => (
            <Link
              className={`dashboard-action${index === 0 ? ' dashboard-action-primary' : ''}`}
              key={to}
              to={to}
            >
              <span className="dashboard-action-icon">
                <Icon name={icon} />
              </span>
              <span className="dashboard-action-copy">
                <span className="dashboard-action-title">{label}</span>
                <span className="dashboard-action-description">{description}</span>
              </span>
            </Link>
          ))}
        </div>
        <div className="dashboard-secondary-actions">
          {secondaryActions.map(({ label, to, icon }) => (
            <Link className="dashboard-secondary-action" key={to} to={to}>
              <Icon name={icon} />
              <span>{label}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="dashboard-section" aria-labelledby="recent-transactions-title">
        <div className="dashboard-section-heading dashboard-transactions-heading">
          <h2 id="recent-transactions-title">Recent transactions</h2>
          <Link className="link-button" to="/transactions">View all</Link>
        </div>

        {transactions === null ? (
          <p className="loader" role="status">
            {loading ? 'Loading recent transactions…' : 'Recent transactions are unavailable.'}
          </p>
        ) : transactions.length === 0 ? (
          <div className="empty-state">
            <p>No transactions yet. Send or receive money to see your activity here.</p>
          </div>
        ) : (
          <div className="dashboard-transaction-list">
            {transactions.map((transaction) => {
              const item = describeTransaction(transaction);
              const status = transaction.status_display || transaction.status;
              const statusCode = transaction.status || status;
              const statusClass = statusCode
                ? ` status-${String(statusCode).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}`
                : '';

              return (
                <article className="dashboard-transaction" key={transaction.reference || transaction.id}>
                  <div className="dashboard-transaction-details">
                    <span className="transaction-type">{item.type}</span>
                    <span className="dashboard-transaction-counterparty">{item.counterparty}</span>
                    <time className="transaction-phone" dateTime={transaction.created_at || undefined}>
                      {item.date}
                    </time>
                  </div>
                  <div className="dashboard-transaction-result">
                    <span className={`amount ${item.tone}`}>{item.amount}</span>
                    {status && (
                      <span className={`status-pill${statusClass}`}>
                        {status}
                      </span>
                    )}
                  </div>
                  {transaction.simulation && transaction.external_funds_moved === false && (
                    <p className="transaction-simulation-note">
                      Development simulation only — no external funds moved.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <footer className="dashboard-footer">
        <Link
          className="dashboard-merchant-link"
          to={isMerchant ? '/merchant-dashboard' : '/become-merchant'}
        >
          <Icon name="bank" />
          <span>{isMerchant ? 'My Business' : 'Become a merchant'}</span>
          <Icon name="chevron" size={18} />
        </Link>
      </footer>
    </section>
  );
}

export default Dashboard;
