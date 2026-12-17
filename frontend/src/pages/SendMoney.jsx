import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getUserWallets, lookupUser, reconcileSendMoney, sendMoney } from '../services/api';
import Alert from '../components/Alert';
import PinModal from '../components/PinModal';
import PendingOperationNotice from '../components/PendingOperationNotice';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';
import { isValidOperationFingerprint } from '../utils/idempotency.js';

function hasRecoverableTransferDetails(details) {
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    return false;
  }

  return (
    typeof details.receiver_phone === 'string' &&
    Boolean(details.receiver_phone.trim()) &&
    typeof details.amount === 'string' &&
    /^\d{1,13}(?:\.\d{1,2})?$/.test(details.amount) &&
    /[1-9]/.test(details.amount) &&
    ['USD', 'ZWL'].includes(details.currency)
  );
}

function SendMoney() {
  const idempotency = useIdempotencyKey('personal-send');
  const location = useLocation();
  const savedDetails = idempotency.details;
  const hasRecoverableDetails =
    isValidOperationFingerprint(idempotency.fingerprint) &&
    hasRecoverableTransferDetails(savedDetails);
  const recoveredDetails = hasRecoverableDetails ? savedDetails : null;
  const requiresReconciliation =
    idempotency.state === 'uncertain' && !hasRecoverableDetails;
  const [receiver, setReceiver] = useState(
    recoveredDetails?.receiver_phone || location.state?.receiver || ''
  );
  const [receiverDisplayName, setReceiverDisplayName] = useState(location.state?.displayName || '');
  const [amount, setAmount] = useState(
    recoveredDetails?.amount === undefined ? '' : String(recoveredDetails.amount)
  );
  const [currency, setCurrency] = useState(
    recoveredDetails?.currency === 'ZWL' ? 'ZWL' : 'USD'
  );
  const [wallets, setWallets] = useState(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pendingPayload, setPendingPayload] = useState(null);
  const [pendingRecoveryDetails, setPendingRecoveryDetails] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const confirmationInFlight = useRef(false);
  const preparationInFlight = useRef(false);
  const reconciliationInFlight = useRef(false);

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
    if (requiresReconciliation) {
      setError('The original transfer details were not saved, so this operation cannot safely be resumed. Check and resolve the previous operation first.');
      return;
    }
    if (idempotency.canStartNew) {
      setError('Start a new operation after correcting the rejected transfer.');
      return;
    }
    if (idempotency.needsResume || idempotency.blockedOperation) {
      setError('Resume the pending transfer before submitting.');
      return;
    }

    if (!receiver.trim()) {
      setError('Recipient phone number is required.');
      return;
    }

    const decimalAmount = amount.trim();
    if (!decimalAmount) {
      setError('Enter an amount.');
      return;
    }

    const amountMatch = decimalAmount.match(/^(\d+)(?:\.(\d{1,2}))?$/);
    if (!amountMatch) {
      setError('Enter a valid positive amount with up to two decimal places.');
      return;
    }
    if (amountMatch[1].length > 13 || decimalAmount.replace('.', '').length > 15) {
      setError('Amount exceeds the supported limit.');
      return;
    }
    if (!/[1-9]/.test(decimalAmount)) {
      setError('Amount must be greater than zero.');
      return;
    }

    if (preparationInFlight.current) return;
    preparationInFlight.current = true;
    setLoading(true);
    try {
      const operationDetails = {
        receiver_phone: receiver.trim(),
        amount: Number(decimalAmount),
        currency,
      };
      if (idempotency.state === 'uncertain') {
        const matchesPending = await idempotency.matchesPendingOperation(operationDetails);
        if (!matchesPending) {
          setError('The recipient, amount or currency does not match the pending transfer. Confirm the original details to safely retry it.');
          return;
        }
      }

      const response = await lookupUser(receiver.trim());
      const user = response.data.data?.user || response.data?.user;
      if (!user) {
        setError('User not found.');
        return;
      }

      const recoveryDetails = {
        receiver_phone: receiver.trim(),
        canonical_receiver_phone: user.phone_number,
        amount: decimalAmount,
        currency,
      };
      await idempotency.prepare(operationDetails, recoveryDetails);
      setReceiverDisplayName(user.display_name || user.full_name || user.phone_number);
      setPendingPayload({ ...operationDetails, amount: decimalAmount });
      setPendingRecoveryDetails(recoveryDetails);
      setPinError('');
      setPinModalOpen(true);
    } catch (err) {
      setError(err.message || 'Unable to prepare transfer.');
    } finally {
      preparationInFlight.current = false;
      setLoading(false);
    }
  };

  const handleResume = async () => {
    if (preparationInFlight.current) return;
    if (requiresReconciliation || !recoveredDetails) {
      setError('The original transfer details were not saved, so they cannot safely be restored. Check and resolve the previous operation before starting another transfer.');
      return;
    }

    const details = recoveredDetails;
    setError('');
    preparationInFlight.current = true;
    setLoading(true);
    try {
      const lookupPhone = details.canonical_receiver_phone || details.receiver_phone;
      const amountValue = String(details.amount);
      const operationDetails = {
        receiver_phone: details.receiver_phone,
        amount: Number(amountValue),
        currency: details.currency,
      };
      await idempotency.prepare(operationDetails, details);
      const response = await lookupUser(lookupPhone);
      const user = response.data.data?.user || response.data?.user;
      if (!user) {
        setError('The saved recipient could not be verified. The pending operation remains protected.');
        return;
      }

      const refreshedDetails = {
        receiver_phone: details.receiver_phone,
        canonical_receiver_phone: user.phone_number,
        amount: amountValue,
        currency: details.currency,
      };
      setReceiver(details.receiver_phone);
      setAmount(amountValue);
      setCurrency(details.currency);
      setReceiverDisplayName(user.display_name || user.full_name || user.phone_number);
      setPendingPayload({ ...operationDetails, amount: amountValue });
      setPendingRecoveryDetails(refreshedDetails);
      setPinError('');
      setPinModalOpen(true);
    } catch (err) {
      setError(err.message || 'Unable to restore the pending transfer.');
    } finally {
      preparationInFlight.current = false;
      setLoading(false);
    }
  };

  const handleCancelPrepared = () => {
    if (!idempotency.cancelPrepared()) return;
    setPinModalOpen(false);
    setPendingPayload(null);
    setPendingRecoveryDetails(null);
    setPinError('');
    setSuccess('Prepared transfer cancelled. It was not submitted.');
  };

  const handleDiscardRejected = () => {
    idempotency.startNew();
    setReceiver('');
    setAmount('');
    setPendingPayload(null);
    setPendingRecoveryDetails(null);
    setReceiverDisplayName('');
    setSuccess('');
    setError('');
  };

  const handleReconcile = async () => {
    if (!idempotency.key || reconciliationInFlight.current) return;
    reconciliationInFlight.current = true;
    setCheckingStatus(true);
    setError('');
    setSuccess('');
    try {
      const response = await reconcileSendMoney(idempotency.key);
      const result = response.data.data;
      if (result.status === 'cancelled' || result.status === 'rejected') {
        if (!idempotency.clearAfterReconciliation(idempotency.key)) {
          throw new Error('Pending transfer state changed during reconciliation. It remains protected.');
        }
        if (result.status === 'cancelled') {
          setSuccess('The backend confirmed no transfer was recorded. This pending operation is safely cancelled.');
        } else {
          const transaction = result.transaction;
          const summary = transaction
            ? `${transaction.amount} ${transaction.currency} transfer`
            : 'Transfer';
          const actualStatus = transaction?.status || 'rejected';
          setError(`${summary} has recorded status ${actualStatus}${result.reference ? ` (reference: ${result.reference})` : ''}. No cancellation or reversal was needed.`);
        }
        setReceiver('');
        setAmount('');
        setPendingPayload(null);
        setPendingRecoveryDetails(null);
        setReceiverDisplayName('');
      } else if (result.status === 'completed') {
        if (!idempotency.clearAfterReconciliation(idempotency.key)) {
          throw new Error('Pending transfer state changed during reconciliation. It remains protected.');
        }
        const transaction = result.transaction;
        const summary = transaction
          ? `${transaction.amount} ${transaction.currency} to ${transaction.counterparty_name || 'the recipient'}`
          : 'This transfer';
        setSuccess(`${summary} already completed. Reference: ${result.reference}`);
        setReceiver('');
        setAmount('');
        setPendingPayload(null);
        setPendingRecoveryDetails(null);
        setReceiverDisplayName('');
        await loadWallets();
      } else if (result.status === 'pending') {
        const actualStatus = result.transaction?.status || 'pending';
        setError(`The backend reports this transfer as ${actualStatus}${result.reference ? ` (reference: ${result.reference})` : ''}. Its outcome is not final; the operation remains locked.`);
      } else {
        setError('The backend still reports this transfer as pending. The operation remains locked; check again later.');
      }
    } catch (err) {
      setError(err.message || 'Transfer status could not be confirmed. The operation remains protected.');
    } finally {
      reconciliationInFlight.current = false;
      setCheckingStatus(false);
    }
  };

  const handleConfirmPin = async (transaction_pin) => {
    if (confirmationInFlight.current) return;
    if (requiresReconciliation) {
      setPinError('The original transfer details are unavailable. Resolve the pending operation before authorizing a transfer.');
      return;
    }
    if (!pendingPayload) {
      setPinError('Unable to confirm payment. Please try again.');
      return;
    }

    confirmationInFlight.current = true;
    setPinLoading(true);
    setPinError('');
    let idempotencyKey;
    let requestDispatched = false;

    try {
      const payload = {
        ...pendingPayload,
        transaction_pin
      };
      const idempotencyPayload = {
        receiver_phone: payload.receiver_phone,
        amount: Number(payload.amount),
        currency: payload.currency,
      };
      idempotencyKey = await idempotency.begin(idempotencyPayload, pendingRecoveryDetails);
      if (import.meta.env.DEV) {
        console.debug('[ZimPay] Send Money idempotency prepared; submitting transfer.');
      }
      requestDispatched = true;
      if (import.meta.env.DEV) {
        console.debug('[ZimPay] Dispatching POST /api/send/.');
      }
      const response = await sendMoney(payload, idempotencyKey);
      const reference = response.data.data?.reference || response.data?.reference || 'Transaction completed';
      setSuccess(`${currency} payment sent successfully! Reference: ${reference}`);
      idempotency.complete(idempotencyKey);
      setReceiver('');
      setAmount('');
      setPinModalOpen(false);
      setPendingPayload(null);
      setPendingRecoveryDetails(null);
      await loadWallets();
    } catch (err) {
      if (idempotencyKey && requestDispatched) {
        idempotency.fail(err);
        idempotency.resume();
      }
      if (import.meta.env.DEV) {
        console.debug('[ZimPay] Send Money failed.', {
          stage: requestDispatched ? 'request' : 'idempotency_preparation',
          status: Number.isInteger(err?.status) ? err.status : null,
        });
      }
      setPinError(err.message || 'Incorrect PIN.');
    } finally {
      confirmationInFlight.current = false;
      setPinLoading(false);
    }
  };

  return (
    <section className="page-card transfer-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Personal transfer</p>
          <h1>Transfer to another user</h1>
          <p className="page-description">Choose a wallet, confirm the recipient and review the transfer before authorizing it with your PIN.</p>
        </div>
      </div>

      {success && <Alert type="success">{success}</Alert>}
      {error && <Alert type="error" autoDismiss={false}>{error}</Alert>}
      <PendingOperationNotice
        needsResume={idempotency.needsResume}
        canStartNew={idempotency.canStartNew}
        blockedOperation={idempotency.blockedOperation}
        onResume={handleResume}
        onStartNew={idempotency.startNew}
        operationState={idempotency.state}
        details={idempotency.details}
        requiresReconciliation={requiresReconciliation}
        onCancelPrepared={handleCancelPrepared}
        onReconcile={handleReconcile}
        onDiscardRejected={handleDiscardRejected}
        checkingStatus={checkingStatus}
      />

      {/* Currency Selector */}
      {receiverDisplayName && (
        <div className="info-box">
          <h3>Confirm recipient</h3>
          <p>Send money to <strong>{receiverDisplayName}</strong> ({receiver}).</p>
        </div>
      )}
      <div className="currency-selector">
        <span className="currency-selector-label" id="send-currency-label">Pay from wallet</span>
        <div className="currency-buttons" role="group" aria-labelledby="send-currency-label">
          <button
            type="button"
            className={`currency-btn ${currency === 'USD' ? 'active' : ''}`}
            aria-pressed={currency === 'USD'}
            onClick={() => setCurrency('USD')}
            disabled={loading || requiresReconciliation || idempotency.state === 'awaiting_pin' || (idempotency.attempted && !idempotency.needsResume)}
          >
            USD {currentWallet && `(${Number(currentWallet.balance).toFixed(2)})`}
          </button>
          <button
            type="button"
            className={`currency-btn ${currency === 'ZWL' ? 'active' : ''}`}
            aria-pressed={currency === 'ZWL'}
            onClick={() => setCurrency('ZWL')}
            disabled={loading || requiresReconciliation || idempotency.state === 'awaiting_pin' || (idempotency.attempted && !idempotency.needsResume)}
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
            name="receiver_phone"
            placeholder="+263712345678"
            value={receiver}
            onChange={(event) => setReceiver(event.target.value)}
            disabled={loading || requiresReconciliation || idempotency.state === 'awaiting_pin' || (idempotency.attempted && !idempotency.needsResume)}
          />
        </label>

        <label className="form-field">
          <span>Amount ({currency})</span>
          <input
            type="text"
            name="amount"
            inputMode="decimal"
            maxLength={16}
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            disabled={loading || requiresReconciliation || idempotency.state === 'awaiting_pin' || (idempotency.attempted && !idempotency.needsResume)}
          />
          {currentWallet && (
            <small>Available: {Number(currentWallet.balance).toFixed(2)} {currency}</small>
          )}
        </label>

        <button 
          className="primary-button" 
          type="submit" 
          disabled={loading || !currentWallet || requiresReconciliation || idempotency.state === 'awaiting_pin' || idempotency.needsResume || idempotency.blockedOperation || idempotency.canStartNew || idempotency.attempted}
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
        title={idempotency.state === 'uncertain' ? 'Confirm pending transfer' : 'Confirm transfer'}
        description={pendingRecoveryDetails
          ? `Authorize ${pendingRecoveryDetails.amount} ${pendingRecoveryDetails.currency} to ${receiverDisplayName || pendingRecoveryDetails.canonical_receiver_phone}.`
          : undefined}
        cancelLabel={idempotency.state === 'awaiting_pin'
          ? 'Cancel prepared transfer'
          : idempotency.state === 'uncertain'
            ? 'Close; keep pending'
            : 'Cancel'}
        onSubmit={handleConfirmPin}
        onClose={() => {
          if (idempotency.attempted) return;
          if (idempotency.state === 'awaiting_pin') {
            handleCancelPrepared();
            return;
          }
          setPinModalOpen(false);
          setPendingPayload(null);
          setPendingRecoveryDetails(null);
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

