import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getUserWallets, getLinkedAccounts, withdrawMoney } from '../services/api';
import Alert from '../components/Alert';
import PinModal from '../components/PinModal';
import PendingOperationNotice from '../components/PendingOperationNotice';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';

function Withdraw() {
  const idempotency = useIdempotencyKey('personal-withdrawal');
  const [currency, setCurrency] = useState('USD');
  const [amount, setAmount] = useState('');
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [wallets, setWallets] = useState(null);
  const [linkedAccounts, setLinkedAccounts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pendingPayload, setPendingPayload] = useState(null);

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
  const filteredAccounts = linkedAccounts.filter(acc => acc.currency === currency);

  const currentWallet = currency === 'USD' ? wallets?.usd_wallet : wallets?.zwl_wallet;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (idempotency.canStartNew) {
      setError('Start a new operation after correcting the rejected withdrawal.');
      return;
    }
    if (idempotency.needsResume || idempotency.blockedOperation) {
      setError('Resume the pending withdrawal before submitting.');
      return;
    }

    if (!linkedAccountId) {
      setError('Please select a linked account');
      return;
    }

    const numericAmount = Number(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      return;
    }

    if (currentWallet && numericAmount > Number(currentWallet.balance)) {
      setError(`Insufficient ${currency} balance. Available: ${Number(currentWallet.balance).toFixed(2)}`);
      return;
    }

    setPendingPayload({
      linked_account_id: parseInt(linkedAccountId),
      amount: numericAmount,
      currency: currency
    });
    setPinError('');
    setPinModalOpen(true);
  };

  const handleConfirmPin = async (transaction_pin) => {
    if (!pendingPayload) {
      setPinError('Unable to confirm withdrawal. Please try again.');
      return;
    }

    setPinLoading(true);
    setPinError('');

    try {
      const payload = {
        ...pendingPayload,
        transaction_pin
      };
      const idempotencyKey = await idempotency.begin(payload);
      const response = await withdrawMoney(payload, idempotencyKey);
      const reference = response.data.data?.reference || response.data?.reference || 'Withdrawal completed';
      setSuccess(`Withdrawal successful! Reference: ${reference}`);
      idempotency.complete(idempotencyKey);
      setAmount('');
      setLinkedAccountId('');
      setPinModalOpen(false);
      setPendingPayload(null);
      await loadData();
    } catch (err) {
      idempotency.fail(err);
      setPinError(err.message || 'Incorrect PIN.');
    } finally {
      setPinLoading(false);
    }
  };

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Remove Money</p>
          <h1>Withdraw from your wallet</h1>
        </div>
      </div>

      {success && <Alert type="success">{success}</Alert>}
      {error && <Alert type="error" autoDismiss={false}>{error}</Alert>}
      <PendingOperationNotice
        needsResume={idempotency.needsResume}
        canStartNew={idempotency.canStartNew}
        blockedOperation={idempotency.blockedOperation}
        onResume={idempotency.resume}
        onStartNew={idempotency.startNew}
      />

      {/* Currency Selector */}
      <div className="currency-selector">
        <label>Select currency:</label>
        <div className="currency-buttons">
          <button
            type="button"
            className={`currency-btn ${currency === 'USD' ? 'active' : ''}`}
            onClick={() => setCurrency('USD')}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          >
            USD {currentWallet && `(${Number(currentWallet.balance).toFixed(2)})`}
          </button>
          <button
            type="button"
            className={`currency-btn ${currency === 'ZWL' ? 'active' : ''}`}
            onClick={() => setCurrency('ZWL')}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          >
            ZWL {wallets?.zwl_wallet && `(${Number(wallets.zwl_wallet.balance).toFixed(2)})`}
          </button>
        </div>
      </div>

      <form className="form-grid" onSubmit={handleSubmit}>
        <label className="form-field">
          <span>To linked account</span>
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
            <small style={{ color: '#ffc107' }}>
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
            min="0"
            max={currentWallet?.balance || 9999999}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          />
          {currentWallet && (
            <small>Available: {Number(currentWallet.balance).toFixed(2)} {currency}</small>
          )}
        </label>

        <button
          className="primary-button"
          type="submit"
          disabled={loading || !linkedAccountId || !currentWallet || idempotency.needsResume || idempotency.blockedOperation || idempotency.canStartNew}
        >
          {loading ? `Withdrawing…` : `Withdraw ${currency}`}
        </button>
      </form>

      <div className="info-box">
        <h3>How Withdrawals Work</h3>
        <p>
          Select a linked {currency} account and enter the amount to remove from your Zim Pay wallet.
          The money will be sent to your linked account.
        </p>
      </div>

      <PinModal
        visible={pinModalOpen}
        onSubmit={handleConfirmPin}
        onClose={() => {
          if (idempotency.attempted) return;
          setPinModalOpen(false);
          setPendingPayload(null);
          setPinError('');
        }}
        onErrorClear={() => setPinError('')}
        error={pinError}
        loading={pinLoading}
      />
    </section>
  );
}

export default Withdraw;
