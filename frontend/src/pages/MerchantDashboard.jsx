//MerchantDashboard,jsx
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMerchantSummary, getMerchantTransactions, getMyMerchant, updateMerchant } from '../services/api';
import Alert from '../components/Alert';
import { describeTransaction, formatMoney } from '../utils/transactions';

function MerchantDashboard() {
  const navigate = useNavigate();
  const [merchant, setMerchant] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [shareSuccess, setShareSuccess] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setError('');

    try {
      const [merchantResponse, transactionsResponse, summaryResponse] = await Promise.all([
        getMyMerchant(),
        getMerchantTransactions({ limit: 100 }),
        getMerchantSummary(),
      ]);

      setMerchant(merchantResponse.data?.data || merchantResponse.data);
      setSummary(summaryResponse.data?.data || {});

      const txns = transactionsResponse.data?.data || [];
      setTransactions(Array.isArray(txns) ? txns : []);
    } catch (err) {
      if (err.status === 404) {
        navigate('/become-merchant');
        return;
      }
      setError(err.message || 'Failed to load merchant data');
    } finally {
      setLoading(false);
    }
  };

  const monthEarnings = useMemo(() => {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return transactions.reduce(
      (totals, txn) => {
        const txnDate = new Date(txn.created_at);
        const txnMonth = `${txnDate.getFullYear()}-${String(txnDate.getMonth() + 1).padStart(2, '0')}`;
        if (txn.status !== 'SUCCESS' || txnMonth !== currentMonth || !txn.currency) {
          return totals;
        }
        if (txn.currency === 'USD' || txn.currency === 'ZWL') {
          totals[txn.currency] += Number(txn.amount || 0);
        }
        return totals;
      },
      { USD: 0, ZWL: 0 }
    );
  }, [transactions]);

  const qrValue = merchant ? JSON.stringify({ type: 'merchant', merchant_id: merchant.merchant_id }) : '';
  const qrUrl = qrValue
    ? `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(qrValue)}`
    : '';

  const usdMerchantWallet = merchant?.wallets?.find((wallet) => wallet.currency === 'USD');
  const zwlMerchantWallet = merchant?.wallets?.find((wallet) => wallet.currency === 'ZWL');

  const handleShareQR = async () => {
    const shareText = `Pay ${merchant.business_name} with ZimPay merchant ID ${merchant.merchant_id}.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${merchant.business_name} - ZimPay`, text: shareText });
      } else {
        await navigator.clipboard.writeText(shareText);
        setShareSuccess('Merchant info copied to clipboard.');
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError('Unable to share merchant info.');
      }
    }
  };

  const goToMerchantScan = () => navigate('/merchant/scan');
  const goToTransferToPersonal = () => navigate('/merchant/transfer-to-personal');
  const goToMerchantDeposit = () => navigate('/merchant/deposit');
  const goToMerchantWithdraw = () => navigate('/merchant/withdraw');

  const handleStatusToggle = async () => {
    if (!merchant) return;
    setUpdatingStatus(true);
    setError('');
    try {
      const response = await updateMerchant({ is_active: !merchant.is_active });
      const updated = response.data?.data || response.data;
      setMerchant(updated);
      setShareSuccess(updated.is_active ? 'Payments activated.' : 'Payments paused.');
    } catch (err) {
      setError(err.message || 'Unable to update business status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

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
        <div className="page-header">
          <h1>Merchant Dashboard</h1>
        </div>
        <Alert type="info">Create a merchant profile to receive business payments.</Alert>
      </section>
    );
  }

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Merchant Dashboard</p>
          <h1>{merchant.business_name}</h1>
          <p className="page-description">Merchant ID {merchant.merchant_id}</p>
        </div>
        <button className="secondary-button" onClick={fetchData} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error && <Alert type="error" onDismiss={() => setError('')}>{error}</Alert>}
      {shareSuccess && <Alert type="success" onDismiss={() => setShareSuccess('')}>{shareSuccess}</Alert>}

      <div className="summary-grid">
        <div className="summary-card">
          <p className="summary-label">Business</p>
          <p className="summary-value">{merchant.business_name}</p>
        </div>
        <div className="summary-card">
          <p className="summary-label">Total earnings</p>
          <p className="summary-value">{formatMoney(summary?.total_received ?? merchant.total_received, 'USD')}</p>
        </div>
        <div className="summary-card">
          <p className="summary-label">Payments</p>
          <p className="summary-value">{summary?.number_of_payments || transactions.length}</p>
        </div>
        <div className="summary-card">
          <p className="summary-label">This month</p>
          <p className="summary-value">
            {formatMoney(monthEarnings.USD, 'USD')}
            {monthEarnings.ZWL > 0 ? ` · ${formatMoney(monthEarnings.ZWL, 'ZWL')}` : ''}
          </p>
        </div>
      </div>

      <div className="merchant-grid">
        <div className="merchant-card">
          <h3>Business QR</h3>
          <div className="qr-section">
            <img src={qrUrl} alt={`${merchant.business_name} payment QR`} className="qr-code" />
            <div className="qr-info">
              <p className="qr-id"><strong>{merchant.merchant_id}</strong></p>
              <p className="qr-help">Customers use this QR only in Pay Business.</p>
              <button className="secondary-button small" onClick={handleShareQR}>Share</button>
              <button className="secondary-button small" type="button" onClick={() => navigate('/merchant/settings')}>
                Merchant Settings
              </button>
            </div>
          </div>
        </div>

        <div className="merchant-card">
          <h3>Merchant wallet</h3>
          <div className="metrics-row">
            <div className="metric-card">
              <span className="metric-label">USD</span>
              <span className="metric-value">${usdMerchantWallet ? Number(usdMerchantWallet.balance).toFixed(2) : '0.00'}</span>
            </div>
            <div className="metric-card">
              <span className="metric-label">ZWL</span>
              <span className="metric-value">ZWL {zwlMerchantWallet ? Number(zwlMerchantWallet.balance).toFixed(2) : '0.00'}</span>
            </div>
          </div>

          <div className="merchant-card">
            <h3>Business Status</h3>
            <p className={merchant.is_active ? 'wallet-status' : 'wallet-status frozen'}>
              {merchant.is_active ? 'Accepting Payments' : 'Payments Paused'}
            </p>
            <button
              className="secondary-button"
              type="button"
              onClick={handleStatusToggle}
              disabled={updatingStatus}
            >
              {updatingStatus
                ? 'Updating...'
                : merchant.is_active
                  ? 'Pause Payments'
                  : 'Activate Business'}
            </button>
          </div>
        </div>

        <div className="settings-actions">
          <button className="secondary-button" type="button" onClick={() => navigate('/settings')}>
            Personal Settings
          </button>
          <button className="link-button" type="button" onClick={() => navigate('/dashboard')}>
            ← Personal Dashboard
          </button>
        </div>

        <div className="merchant-card full-width">
          <h3>Merchant Actions</h3>
          <section className="merchant-actions">
            <button onClick={goToMerchantScan}>
              Scan to Pay
            </button>

            <button onClick={goToTransferToPersonal}>
              Transfer to Personal
            </button>

            <button onClick={goToMerchantDeposit}>
              Deposit
            </button>

            <button onClick={goToMerchantWithdraw}>
              Withdraw
            </button>
          </section>
          <p className="small-text">Use these controls to move merchant funds, pay customers, or add business balance.</p>
        </div>

        <div className="merchant-card full-width">
          <h3>Recent payments</h3>
          <div className="transaction-list">
            {transactions.length === 0 ? (
              <p>No merchant payments yet.</p>
            ) : (
              transactions.map((txn) => {
                const item = describeTransaction(txn);
                return (
                  <div key={txn.reference || txn.id} className="transaction-item">
                    <div className="transaction-info">
                      <span className="transaction-type">{item.title}</span>
                      <span className="transaction-phone">{item.date}</span>
                    </div>
                    <div className="transaction-amount">
                      <span className="amount positive">{item.amount}</span>
                      <span className={`status status-${String(txn.status || '').toLowerCase()}`}>{item.status}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default MerchantDashboard;
