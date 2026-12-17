import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getUserWallets, lookupUser, sendMoney } from '../services/api';
import Alert from '../components/Alert';
import PinModal from '../components/PinModal';
import PendingOperationNotice from '../components/PendingOperationNotice';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';

function SendMoney() {
  const idempotency = useIdempotencyKey('personal-send');
  const navigate = useNavigate();
  const location = useLocation();
  const [receiver, setReceiver] = useState(location.state?.receiver || '');
  const [receiverDisplayName, setReceiverDisplayName] = useState(location.state?.displayName || '');
  const [recipientFound, setRecipientFound] = useState(Boolean(location.state?.receiver));
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [wallets, setWallets] = useState(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pendingPayload, setPendingPayload] = useState(null);

  useEffect(() => {
    loadWallets();
  }, []);

  const loadWallets = async () => {
    try {
      const response = await getUserWallets();
      // Handle new standardized response format
      setWallets(response.data.data || response.data);
    } catch (err) {
      setError('Unable to load wallet information');
    }
  };

  const currentWallet = currency === 'USD' ? wallets?.usd_wallet : wallets?.zwl_wallet;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (idempotency.canStartNew) {
      setError('Start a new operation after correcting the rejected transfer.');
      return;
    }
    if (idempotency.needsResume || idempotency.blockedOperation) {
      setError('Resume the pending transfer before submitting.');
      return;
    }

    if (!receiver.trim() || !amount) {
      setError('Recipient phone number and amount are required.');
      return;
    }

    const numericAmount = Number(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      return;
    }

    // Check balance
    if (currentWallet && numericAmount > Number(currentWallet.balance)) {
      setError(`Insufficient ${currency} balance. Available: ${Number(currentWallet.balance).toFixed(2)}`);
      return;
    }

    try {
      const response = await lookupUser(receiver.trim());
      const user = response.data.data?.user || response.data?.user;
      if (!user) {
        setError('User not found.');
        setRecipientFound(false);
        return;
      }

      setReceiverDisplayName(user.display_name || user.full_name || user.phone_number);
      setRecipientFound(true);
      setPendingPayload({
        receiver_phone: receiver.trim(),
        amount: numericAmount,
        currency: currency
      });
      setPinError('');
      setPinModalOpen(true);
    } catch (err) {
      setError(err.message || 'User not found.');
      setRecipientFound(false);
    }
  };

  const handleConfirmPin = async (transaction_pin) => {
    if (!pendingPayload) {
      setPinError('Unable to confirm payment. Please try again.');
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
      const response = await sendMoney(payload, idempotencyKey);
      const reference = response.data.data?.reference || response.data?.reference || 'Transaction completed';
      setSuccess(`${currency} payment sent successfully! Reference: ${reference}`);
      idempotency.complete(idempotencyKey);
      setReceiver('');
      setAmount('');
      setPinModalOpen(false);
      setPendingPayload(null);
      await loadWallets();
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
          <p className="eyebrow">Send Money</p>
          <h1>Transfer to another user</h1>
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
      {receiverDisplayName && (
        <div className="info-box">
          <h3>Confirm recipient</h3>
          <p>Send money to <strong>{receiverDisplayName}</strong> ({receiver}).</p>
        </div>
      )}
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
          <span>Receiver phone number</span>
          <input
            type="text"
            placeholder="+263712345678"
            value={receiver}
            onChange={(event) => setReceiver(event.target.value)}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          />
        </label>

        <label className="form-field">
          <span>Amount ({currency})</span>
          <input
            type="number"
            placeholder={`0.00`}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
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
          disabled={loading || !currentWallet || idempotency.needsResume || idempotency.blockedOperation || idempotency.canStartNew || idempotency.attempted}
        >
          {loading ? `Sending ${currency}…` : `Send ${currency}`}
        </button>
      </form>

      <div className="info-box">
        <h3>Safe Transfers</h3>
        <p>
          Send {currency} to any Zim Pay user by their phone number. Transfers are instant and secure.
          Both users must have {currency} wallets to complete the transfer.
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

export default SendMoney;

