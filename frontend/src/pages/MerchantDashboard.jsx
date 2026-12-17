import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import QRCode from 'react-qr-code';
import Alert from '../components/Alert';
import Icon from '../components/Icon';
import MerchantTransactionRow from '../components/MerchantTransactionRow';
import {
  getMerchantSummary,
  getMerchantTransactions,
  getMyMerchant,
  updateMerchant,
} from '../services/api';
import { formatMoney } from '../utils/transactions';

const currencies = ['USD', 'ZWL'];
const QRCodeComponent = QRCode?.default || QRCode;

function MerchantDashboard() {
  const navigate = useNavigate();
  const [merchant, setMerchant] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [summaryError, setSummaryError] = useState('');
  const [transactionsError, setTransactionsError] = useState('');
  const [notice, setNotice] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setError('');

    try {
      const results = await Promise.allSettled([
        getMyMerchant(),
        getMerchantSummary(),
        getMerchantTransactions({ page: 1, limit: 5 }),
      ]);
      const [merchantResult, summaryResult, transactionsResult] = results;
      if (merchantResult.status === 'rejected') {
        if (merchantResult.reason.status === 404) {
          navigate('/become-merchant');
          return;
        }
        throw merchantResult.reason;
      }

      const merchantData = merchantResult.value.data?.data || merchantResult.value.data;
      setMerchant(merchantData);

      if (summaryResult.status === 'fulfilled') {
        const summaryData = summaryResult.value.data?.data || summaryResult.value.data;
        setSummary(summaryData);
        setSummaryError('');
      } else {
        setSummary(null);
        setSummaryError(summaryResult.reason.message || 'Unable to load merchant earnings.');
      }

      if (transactionsResult.status === 'fulfilled') {
        const historyData = transactionsResult.value.data?.data || transactionsResult.value.data;
        setTransactions(Array.isArray(historyData?.transactions) ? historyData.transactions : []);
        setTransactionsError('');
      } else {
        setTransactions([]);
        setTransactionsError(transactionsResult.reason.message || 'Unable to load recent transactions.');
      }
    } catch (err) {
      setError(err.message || 'Unable to load merchant dashboard.');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusToggle = async () => {
    if (!merchant) return;
    setUpdatingStatus(true);
    setError('');
    setNotice('');

    try {
      const response = await updateMerchant({ is_active: !merchant.is_active });
      const updated = response.data?.data || response.data;
      setMerchant(updated);
      setNotice(updated.is_active ? 'Incoming business payments are active.' : 'Incoming business payments are paused.');
    } catch (err) {
      setError(err.message || 'Unable to update business payment status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const walletBalance = (currency) => {
    const wallet = merchant?.wallets?.find((item) => item.currency === currency);
    return wallet ? formatMoney(wallet.balance, currency) : 'Not available';
  };

  const handleShareDetails = async () => {
    const text = `Pay ${merchant.business_name} with ZimPay merchant ID ${merchant.merchant_id}.`;
    setError('');
    setNotice('');
    try {
      if (navigator.share) {
        await navigator.share({ title: `${merchant.business_name} - ZimPay`, text });
      } else {
        await navigator.clipboard.writeText(text);
        setNotice('Merchant details copied to clipboard.');
      }
    } catch (err) {
      if (err.name !== 'AbortError') setError('Unable to share merchant details.');
    }
  };

  const summaryAmount = (key, currency) => {
    const amount = summary?.[key]?.[currency];
    return amount === undefined || amount === null ? '—' : formatMoney(amount, currency);
  };

  const qrValue = merchant?.qr_payload
    ? JSON.stringify(merchant.qr_payload)
    : JSON.stringify({
      type: 'MERCHANT',
      id: merchant?.merchant_id,
      merchant_id: merchant?.merchant_id,
      business_name: merchant?.business_name,
    });

  if (loading && !merchant) {
    return (
      <section className="page-card">
        <div className="loader">Loading merchant dashboard...</div>
      </section>
    );
  }

  if (!merchant) {
    return (
      <section className="page-card">
        {error && <Alert type="error" onDismiss={() => setError('')}>{error}</Alert>}
        <div className="empty-state">
          <h1>Merchant dashboard</h1>
          <p>Create a merchant profile to manage business payments.</p>
          <Link className="primary-button" to="/become-merchant">Become a merchant</Link>
        </div>
      </section>
    );
  }

  return (
    <section className="page-card merchant-dashboard">
      <header className="merchant-dashboard-header">
        <div>
          <p className="eyebrow">Business overview</p>
          <h1>{merchant.business_name}</h1>
          <p className="page-description">Merchant ID {merchant.merchant_id}</p>
        </div>
        <div className="merchant-header-actions">
          <span className={`status-pill ${merchant.is_active ? 'status-success' : 'status-pending'}`}>
            {merchant.is_active ? 'Active' : 'Payments paused'}
          </span>
          <Link className="secondary-button small" to="/merchant/settings">Business settings</Link>
          <button className="secondary-button" type="button" onClick={fetchData} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </header>

      {error && <Alert type="error" onDismiss={() => setError('')}>{error}</Alert>}
      {notice && <Alert type="success" onDismiss={() => setNotice('')}>{notice}</Alert>}

      <section className="merchant-metrics" aria-label="Business earnings">
        <article className="merchant-metric-card">
          <p className="summary-label">Total earnings received</p>
          <div className="merchant-metric-currencies">
            {currencies.map((currency) => (
              <div key={currency}>
                <span className="metric-label">{currency}</span>
                <strong className="metric-value">
                  {summaryAmount('total_received_by_currency', currency)}
                </strong>
              </div>
            ))}
          </div>
          <p className="merchant-metric-caption">Cumulative successful business payments</p>
        </article>

        <article className="merchant-metric-card">
          <p className="summary-label">Received this month</p>
          <div className="merchant-metric-currencies">
            {currencies.map((currency) => (
              <div key={currency}>
                <span className="metric-label">{currency}</span>
                <strong className="metric-value">
                  {summaryAmount('monthly_received_by_currency', currency)}
                </strong>
              </div>
            ))}
          </div>
          <p className="merchant-metric-caption">Successful payments received this calendar month</p>
        </article>

        <article className="merchant-metric-card merchant-payment-count">
          <p className="summary-label">Payments received</p>
          <strong className="merchant-count-value">{summary?.number_of_payments ?? '—'}</strong>
          <p className="merchant-metric-caption">Successful business payments to date</p>
        </article>
      </section>

      {summaryError && <Alert type="error" onDismiss={() => setSummaryError('')}>{summaryError}</Alert>}

      <section className="merchant-overview-grid" aria-label="Merchant wallet and business setup">
        <article className="merchant-card merchant-wallet-panel">
          <div className="merchant-panel-heading">
            <div>
              <p className="eyebrow">Balances</p>
              <h2>Merchant wallets</h2>
            </div>
          </div>
          <div className="merchant-wallet-balances">
            {currencies.map((currency) => (
              <div className="merchant-wallet-balance" key={currency}>
                <span className="metric-label">{currency} wallet</span>
                <strong>{walletBalance(currency)}</strong>
              </div>
            ))}
          </div>
        </article>

        <article className="merchant-card merchant-status-panel">
          <div className="merchant-panel-heading">
            <div>
              <p className="eyebrow">Business status</p>
              <h2>{merchant.is_active ? 'Accepting payments' : 'Payments paused'}</h2>
            </div>
            <span className={`status-indicator ${merchant.is_active ? 'is-active' : 'is-paused'}`} aria-hidden="true" />
          </div>
          <p className="merchant-panel-copy">
            {merchant.is_active
              ? 'Your business can receive customer and merchant payments.'
              : 'Incoming payments are paused. You can still make outgoing payments.'}
          </p>
          <button
            className={merchant.is_active ? 'secondary-button' : 'primary-button'}
            type="button"
            onClick={handleStatusToggle}
            disabled={updatingStatus}
          >
            {updatingStatus ? 'Updating...' : merchant.is_active ? 'Pause incoming payments' : 'Resume incoming payments'}
          </button>
        </article>

        <article className="merchant-card merchant-qr-panel">
          <div className="merchant-panel-heading">
            <div>
              <p className="eyebrow">Receive payments</p>
              <h2>Business QR code</h2>
            </div>
          </div>
          <div className="merchant-qr-content">
            <div className="merchant-qr-code" aria-label={`${merchant.business_name} payment QR code`}>
              <QRCodeComponent value={qrValue} size={160} />
            </div>
            <div className="merchant-qr-details">
              <strong>{merchant.business_name}</strong>
              <span>Merchant ID {merchant.merchant_id}</span>
              <p>Customers and businesses can scan this code to pay you.</p>
              <button className="secondary-button" type="button" onClick={handleShareDetails}>
                Share merchant details
              </button>
            </div>
          </div>
        </article>
      </section>

      <section className="merchant-section">
        <div className="merchant-section-heading">
          <div>
            <p className="eyebrow">Common tasks</p>
            <h2>Merchant actions</h2>
          </div>
        </div>
        <div className="merchant-action-grid">
          <Link className="merchant-action merchant-action-primary" to="/merchant/scan">
            <Icon name="scan" size={22} />
            <span><strong>Scan to Pay</strong><small>Pay a customer or another business</small></span>
          </Link>
          <Link className="merchant-action" to="/merchant/transfer-to-personal">
            <Icon name="send" size={22} />
            <span><strong>Transfer to Personal</strong><small>Move funds to your personal wallet</small></span>
          </Link>
          <Link className="merchant-action" to="/merchant/deposit">
            <Icon name="deposit" size={22} />
            <span><strong>Deposit</strong><small>Choose a linked account</small></span>
          </Link>
          <Link className="merchant-action" to="/merchant/withdraw">
            <Icon name="withdraw" size={22} />
            <span><strong>Withdraw</strong><small>Choose a linked account</small></span>
          </Link>
        </div>
        <p className="merchant-action-disclaimer">
          Linked-account deposits and withdrawals are not connected to an external provider.
          Development simulations only adjust the ZimPay ledger and do not move external funds.
        </p>
      </section>

      <section className="merchant-section">
        <div className="merchant-section-heading">
          <div>
            <p className="eyebrow">Business activity</p>
            <h2>Recent transactions</h2>
          </div>
          <Link className="text-link" to="/merchant/transactions">View all</Link>
        </div>
        {transactionsError && (
          <Alert type="error" onDismiss={() => setTransactionsError('')}>{transactionsError}</Alert>
        )}
        {loading && <div className="loader" role="status">Refreshing recent transactions...</div>}
        {!loading && !transactionsError && transactions.length === 0 ? (
          <div className="empty-state">
            <p>No merchant transactions yet. Payments, transfers and wallet activity will appear here.</p>
          </div>
        ) : (
          <div className="merchant-transaction-list">
            {transactions.map((transaction) => (
              <MerchantTransactionRow key={transaction.reference || transaction.id} transaction={transaction} />
            ))}
          </div>
        )}
      </section>
    </section>
  );
}

export default MerchantDashboard;
