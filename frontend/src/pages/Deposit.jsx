import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getUserWallets, getLinkedAccounts, depositMoney } from '../services/api';
import Alert from '../components/Alert';
import PendingOperationNotice from '../components/PendingOperationNotice';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';

function Deposit() {
  const idempotency = useIdempotencyKey('personal-deposit');
  const [currency, setCurrency] = useState('USD');
  const [amount, setAmount] = useState('');
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [wallets, setWallets] = useState(null);
  const [linkedAccounts, setLinkedAccounts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const walletsRes = await getUserWallets();
      // Handle new standardized response format
      setWallets(walletsRes.data.data || walletsRes.data);

      const accountsRes = await getLinkedAccounts();
      // Handle linked accounts format - check for nested data
      const linkedData = accountsRes.data.data?.linked_accounts || 
                         accountsRes.data.linked_accounts || 
                         accountsRes.data || [];
      setLinkedAccounts(Array.isArray(linkedData) ? linkedData : []);
    } catch (err) {
      setError('Unable to load data');
    }
  };

  // Filter linked accounts by selected currency
  const filteredAccounts = linkedAccounts.filter(
    (acc) => acc.currency === currency
  );

  const currentWallet = currency === 'USD' ? wallets?.usd_wallet : wallets?.zwl_wallet;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setNotice('');

    if (idempotency.canStartNew) {
      setError('Start a new operation after correcting the rejected deposit.');
      return;
    }
    if (!linkedAccountId) {
      setError('Please select a linked account');
      return;
    }
    if (idempotency.needsResume || idempotency.blockedOperation) {
      setError('Resume the pending deposit before submitting.');
      return;
    }

    const numericAmount = Number(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      return;
    }

    setLoading(true);

    try {
      const payload = {
        linked_account_id: parseInt(linkedAccountId),
        amount: numericAmount,
        currency: currency
      };
      const idempotencyKey = await idempotency.begin(payload);
      const response = await depositMoney(payload, idempotencyKey);
      const data = response.data?.data || response.data;
      const transaction = data?.transaction;
      const reference = data?.reference || transaction?.reference || 'completed';
      if (transaction?.external_funds_moved !== true) {
        setNotice(
          transaction?.simulation && transaction.external_funds_moved === false
            ? `Development simulation recorded in the ZimPay ledger only. No external funds moved. Reference: ${reference}`
            : `The request was recorded, but external settlement is not confirmed. Check your linked account before relying on it. Reference: ${reference}`
        );
      } else {
        setSuccess(`Deposit successful. Reference: ${reference}`);
      }
      idempotency.complete(idempotencyKey);
      setAmount('');
      setLinkedAccountId('');
      await loadData();
    } catch (err) {
      idempotency.fail(err);
      setError(err.message || 'Unable to deposit.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="page-card wallet-action-page deposit-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Add money</p>
          <h1>Deposit to your wallet</h1>
          <p className="page-description">Select a wallet currency and the linked account you want to use for this deposit.</p>
        </div>
      </div>

      {success && <Alert type="success">{success}</Alert>}
      {notice && <Alert type="warning" autoDismiss={false}>{notice}</Alert>}
      {error && <Alert type="error" autoDismiss={false}>{error}</Alert>}
      <PendingOperationNotice
        needsResume={idempotency.needsResume}
        canStartNew={idempotency.canStartNew}
        blockedOperation={idempotency.blockedOperation}
        onResume={idempotency.resume}
        onStartNew={idempotency.startNew}
      />
      <Alert type="warning" autoDismiss={false}>
        In development, linked-account deposits are simulations: the ZimPay ledger may update, but no external funds move.
      </Alert>

      {/* Currency Selector */}
      <div className="currency-selector">
        <span className="currency-selector-label" id="deposit-currency-label">Add funds to</span>
        <div className="currency-buttons" role="group" aria-labelledby="deposit-currency-label">
          <button
            type="button"
            className={`currency-btn ${currency === 'USD' ? 'active' : ''}`}
            aria-pressed={currency === 'USD'}
            onClick={() => setCurrency('USD')}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          >
            USD {currentWallet && `(${Number(currentWallet.balance).toFixed(2)})`}
          </button>
          <button
            type="button"
            className={`currency-btn ${currency === 'ZWL' ? 'active' : ''}`}
            aria-pressed={currency === 'ZWL'}
            onClick={() => setCurrency('ZWL')}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          >
            ZWL {wallets?.zwl_wallet && `(${Number(wallets.zwl_wallet.balance).toFixed(2)})`}
          </button>
        </div>
      </div>

      <form className="form-grid" onSubmit={handleSubmit}>
        <label className="form-field">
          <span>From linked account</span>
          <select
            value={linkedAccountId}
            onChange={(e) => setLinkedAccountId(e.target.value)}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume) || filteredAccounts.length === 0}
          >
            <option value="">Select an account</option>
            {filteredAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.provider_display} - {acc.account_name}
              </option>
            ))}
          </select>
          {filteredAccounts.length === 0 && (
            <small className="field-warning">
              No linked accounts for {currency}.{' '}
              <Link to="/linked-accounts">Link an account</Link>
            </small>
          )}
        </label>

        <label className="form-field">
          <span>Amount ({currency})</span>
          <input
            type="number"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            step="0.01"
            min="0.01"
            required
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          />
        </label>

        <button
          className="primary-button"
          type="submit"
          disabled={loading || !linkedAccountId || idempotency.needsResume || idempotency.blockedOperation || idempotency.canStartNew}
        >
          {loading ? `Depositing…` : idempotency.key ? `Retry Deposit ${currency}` : `Deposit ${currency}`}
        </button>
      </form>

      <div className="info-box">
        <h3>Before you deposit</h3>
        <p>
          Only linked accounts in {currency} are shown. Review the selected account and amount before submitting.
        </p>
      </div>
    </section>
  );
}

export default Deposit;
