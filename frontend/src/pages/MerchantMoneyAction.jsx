//MerchantMoneyAction.jsx
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  getLinkedAccounts,
  getMyMerchant,
  merchantDeposit,
  merchantTransferToPersonal,
  merchantWithdraw,
} from '../services/api';
import Alert from '../components/Alert';
import PinModal from '../components/PinModal';
import PendingOperationNotice from '../components/PendingOperationNotice';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';

const ACTION_DEFINITIONS = {
  deposit: {
    eyebrow: 'Merchant Deposit',
    title: 'Deposit to merchant wallet',
    accountLabel: 'From linked account',
    button: 'Deposit',
    success: 'Deposit settled.',
    info: 'External provider settlement is not integrated. Development simulations adjust only the ZimPay ledger.',
    needsLinkedAccount: true,
    needsPin: false,
    operation: 'merchant-deposit',
    submit: merchantDeposit,
  },
  withdraw: {
    eyebrow: 'Merchant Withdraw',
    title: 'Withdraw from merchant wallet',
    accountLabel: 'To linked account',
    button: 'Withdraw',
    success: 'Withdrawal settled.',
    info: 'External provider settlement is not integrated. Development simulations adjust only the ZimPay ledger.',
    needsLinkedAccount: true,
    needsPin: true,
    operation: 'merchant-withdrawal',
    submit: merchantWithdraw,
  },
  'transfer-to-personal': {
    eyebrow: 'Merchant Transfer',
    title: 'Transfer to personal wallet',
    button: 'Transfer to Personal',
    success: 'Transfer successful.',
    info: 'Move funds from your merchant wallet into your personal wallet.',
    needsLinkedAccount: false,
    needsPin: true,
    operation: 'merchant-transfer-to-personal',
    submit: merchantTransferToPersonal,
  },
};

export function getMerchantActionDefinition(action) {
  return Object.prototype.hasOwnProperty.call(ACTION_DEFINITIONS, action)
    ? ACTION_DEFINITIONS[action]
    : null;
}

function UnsupportedMerchantAction() {
  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Business</p>
          <h1>Unsupported merchant action</h1>
          <p className="page-description">This business action is not available.</p>
        </div>
      </div>
      <Link className="primary-button" to="/merchant-dashboard">
        Return to Merchant Dashboard
      </Link>
    </section>
  );
}

function MerchantMoneyAction() {
  const { action } = useParams();
  const actionDefinition = getMerchantActionDefinition(action);

  if (!actionDefinition) {
    return <UnsupportedMerchantAction />;
  }

  return <SupportedMerchantMoneyAction action={action} actionDefinition={actionDefinition} />;
}

function SupportedMerchantMoneyAction({ action, actionDefinition }) {
  const navigate = useNavigate();
  const copy = actionDefinition;
  const { needsLinkedAccount, needsPin, operation } = actionDefinition;
  const idempotency = useIdempotencyKey(operation);

  const [merchant, setMerchant] = useState(null);
  const [linkedAccounts, setLinkedAccounts] = useState([]);
  const [currency, setCurrency] = useState('USD');
  const [amount, setAmount] = useState('');
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [success, setSuccess] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pendingPayload, setPendingPayload] = useState(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setInitialLoading(true);
    setError('');

    try {
      const [merchantRes, accountsRes] = await Promise.all([
        getMyMerchant(),
        getLinkedAccounts(),
      ]);

      setMerchant(merchantRes.data?.data || merchantRes.data);
      const linkedData =
        accountsRes.data.data?.linked_accounts ||
        accountsRes.data.linked_accounts ||
        accountsRes.data ||
        [];
      setLinkedAccounts(Array.isArray(linkedData) ? linkedData : []);
    } catch (err) {
      if (err.status === 404) {
        navigate('/become-merchant');
        return;
      }
      setError(err.message || 'Unable to load merchant action.');
    } finally {
      setInitialLoading(false);
    }
  };

  const filteredAccounts = useMemo(
    () => linkedAccounts.filter((account) => account.currency === currency),
    [linkedAccounts, currency]
  );

  const currentWallet = merchant?.wallets?.find((wallet) => wallet.currency === currency);

  const buildPayload = () => {
    const numericAmount = Number(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      throw new Error('Please enter a valid amount greater than 0.');
    }

    if (!['USD', 'ZWL'].includes(currency)) {
      throw new Error('Select a valid currency.');
    }

    if (needsLinkedAccount && !linkedAccountId) {
      throw new Error('Please select a linked account.');
    }

    if ((action === 'withdraw' || action === 'transfer-to-personal') && currentWallet) {
      if (numericAmount > Number(currentWallet.balance)) {
        throw new Error(`Insufficient ${currency} merchant balance. Available: ${Number(currentWallet.balance).toFixed(2)}`);
      }
    }

    const payload = {
      amount: numericAmount,
      currency,
    };

    if (needsLinkedAccount) {
      payload.linked_account_id = parseInt(linkedAccountId, 10);
    }

    return payload;
  };

  const submitPayload = async (payload, idempotencyKey) => {
    return actionDefinition.submit(payload, idempotencyKey);
  };

  const finishSuccess = async (response, idempotencyKey) => {
    const data = response.data?.data || response.data;
    const transaction = data.transaction;
    const reference = data.reference || transaction?.reference || 'completed';
    if (needsLinkedAccount && transaction?.external_funds_moved !== true) {
      setSuccess('');
      setNotice(
        transaction?.simulation && transaction.external_funds_moved === false
          ? `Development simulation recorded in the ZimPay ledger only. No external funds moved. Reference: ${reference}`
          : `The request was recorded, but external settlement is not confirmed. Check your linked account before relying on it. Reference: ${reference}`
      );
    } else {
      setNotice('');
      setSuccess(`${copy.success} Reference: ${reference}`);
    }
    idempotency.complete(idempotencyKey);
    setAmount('');
    setLinkedAccountId('');
    setPendingPayload(null);
    setPinModalOpen(false);
    await loadData();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setNotice('');
    setPinError('');
    if (idempotency.canStartNew) {
      setError('Start a new operation after correcting the rejected transaction.');
      return;
    }
    if (idempotency.needsResume || idempotency.blockedOperation) {
      setError('Resume the pending financial operation before submitting.');
      return;
    }

    let payload;
    try {
      payload = buildPayload();
    } catch (err) {
      setError(err.message);
      return;
    }

    if (needsPin) {
      setPendingPayload(payload);
      setPinModalOpen(true);
      return;
    }

    setLoading(true);
    try {
      const idempotencyKey = await idempotency.begin(payload);
      const response = await submitPayload(payload, idempotencyKey);
      await finishSuccess(response, idempotencyKey);
    } catch (err) {
      idempotency.fail(err);
      setError(err.message || 'Unable to complete merchant action.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPin = async (transaction_pin) => {
    if (!pendingPayload) {
      setPinError('Unable to confirm this transaction. Please try again.');
      return;
    }

    setLoading(true);
    setPinError('');

    try {
      const payload = { ...pendingPayload, transaction_pin };
      const idempotencyKey = await idempotency.begin(payload);
      const response = await submitPayload(payload, idempotencyKey);
      await finishSuccess(response, idempotencyKey);
    } catch (err) {
      idempotency.fail(err);
      setPinError(err.message || 'Incorrect PIN.');
    } finally {
      setLoading(false);
    }
  };

  if (initialLoading) {
    return (
      <section className="page-card wallet-action-page merchant-action-page">
        <div className="loader" role="status">Loading merchant action...</div>
      </section>
    );
  }

  return (
    <section className="page-card wallet-action-page merchant-action-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          {merchant && <p className="page-description">Merchant ID {merchant.merchant_id}</p>}
        </div>
      </div>

      {success && <Alert type="success">{success}</Alert>}
      {notice && (
        <Alert type="warning" autoDismiss={false} onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}
      {error && <Alert type="error" autoDismiss={false}>{error}</Alert>}
      {needsLinkedAccount && (
        <Alert type="warning" autoDismiss={false}>
          Linked-account deposits and withdrawals are not connected to an external provider.
          A development simulation may change your ZimPay wallet balance, but does not move money through the linked account.
        </Alert>
      )}
      <PendingOperationNotice
        needsResume={idempotency.needsResume}
        canStartNew={idempotency.canStartNew}
        blockedOperation={idempotency.blockedOperation}
        onResume={idempotency.resume}
        onStartNew={idempotency.startNew}
      />

      <div className="currency-selector">
        <span className="currency-selector-label" id="merchant-action-currency-label">Use merchant wallet</span>
        <div className="currency-buttons" role="group" aria-labelledby="merchant-action-currency-label">
          <button
            type="button"
            className={`currency-btn ${currency === 'USD' ? 'active' : ''}`}
            aria-pressed={currency === 'USD'}
            onClick={() => setCurrency('USD')}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          >
            USD {merchant?.wallets && `(${Number(merchant.wallets.find((wallet) => wallet.currency === 'USD')?.balance || 0).toFixed(2)})`}
          </button>
          <button
            type="button"
            className={`currency-btn ${currency === 'ZWL' ? 'active' : ''}`}
            aria-pressed={currency === 'ZWL'}
            onClick={() => setCurrency('ZWL')}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          >
            ZWL {merchant?.wallets && `(${Number(merchant.wallets.find((wallet) => wallet.currency === 'ZWL')?.balance || 0).toFixed(2)})`}
          </button>
        </div>
      </div>

      <form className="form-grid" onSubmit={handleSubmit}>
        {needsLinkedAccount && (
          <label className="form-field">
            <span>{copy.accountLabel}</span>
            <select
              value={linkedAccountId}
              onChange={(event) => setLinkedAccountId(event.target.value)}
              disabled={loading || (idempotency.attempted && !idempotency.needsResume) || filteredAccounts.length === 0}
            >
              <option value="">Select an account</option>
              {filteredAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.provider_display} - {account.account_name}
                </option>
              ))}
            </select>
            {filteredAccounts.length === 0 && (
              <small className="field-warning">
                No linked accounts for {currency}. <Link to="/linked-accounts">Link an account</Link>
              </small>
            )}
          </label>
        )}

        <label className="form-field">
          <span>Amount ({currency})</span>
          <input
            type="number"
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            step="0.01"
            min="0.01"
            max={action !== 'deposit' ? currentWallet?.balance || 9999999 : undefined}
            required
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          />
          {currentWallet && <small>Merchant balance: {Number(currentWallet.balance).toFixed(2)} {currency}</small>}
        </label>

        <button
          className="primary-button"
          type="submit"
          disabled={
            loading ||
            (needsLinkedAccount && !linkedAccountId) ||
            idempotency.needsResume ||
            idempotency.blockedOperation ||
            idempotency.canStartNew ||
            (idempotency.attempted && needsPin)
          }
        >
          {loading ? 'Processing...' : idempotency.key ? `Retry ${copy.button}` : copy.button}
        </button>
      </form>

      <div className="info-box">
        <p>{copy.info}</p>
      </div>

      <button className="secondary-button" type="button" onClick={() => navigate('/merchant-dashboard')} disabled={idempotency.attempted}>
        Back to Merchant Dashboard
      </button>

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
        loading={loading}
      />
    </section>
  );
}

export default MerchantMoneyAction;
