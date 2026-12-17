import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { payMerchant, getUserWallets, lookupMerchant } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Alert from '../components/Alert';
import PinModal from '../components/PinModal';
import PendingOperationNotice from '../components/PendingOperationNotice';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';

function PayMerchant() {
  const idempotency = useIdempotencyKey('merchant-payment');
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [wallets, setWallets] = useState(null);
  const [merchantName, setMerchantName] = useState('');
  const [merchantFound, setMerchantFound] = useState(Boolean(searchParams.get('merchant_id')));
  const [formData, setFormData] = useState({
    merchant_id: searchParams.get('merchant_id') || '',
    qr_data: '',
    amount: '',
    currency: 'USD'
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pendingPayload, setPendingPayload] = useState(null);

  useEffect(() => {
    fetchWallets();

    if (formData.merchant_id) {
      prefetchMerchant(formData.merchant_id);
    }
  }, []);

  const fetchWallets = async () => {
    try {
      const response = await getUserWallets();
      setWallets(response.data?.data || response.data);
    } catch {
    }
  };

  const prefetchMerchant = async (merchantId) => {
    try {
      const response = await lookupMerchant(merchantId);
      const merchant = response.data?.data?.merchant || response.data?.merchant;
      if (merchant) {
        setMerchantName(merchant.business_name || merchant.merchant_id);
        setMerchantFound(true);
      }
    } catch (err) {
      setMerchantName('');
      setMerchantFound(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));

    if (name === 'merchant_id') {
      setMerchantFound(false);
      setMerchantName('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    if (idempotency.canStartNew) {
      setError('Start a new operation after correcting the rejected payment.');
      setLoading(false);
      return;
    }
    if (idempotency.needsResume || idempotency.blockedOperation) {
      setError('Resume the pending merchant payment before submitting.');
      setLoading(false);
      return;
    }

    if (!formData.merchant_id && !formData.qr_data) {
      setError('Enter a Merchant ID or scan a merchant QR code to continue.');
      setLoading(false);
      return;
    }

    if (!formData.amount) {
      setError('Enter an amount to pay.');
      setLoading(false);
      return;
    }

    const numericAmount = Number(formData.amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      setLoading(false);
      return;
    }

    if (currentWallet && numericAmount > Number(currentWallet.balance)) {
      setError(`Insufficient ${formData.currency} balance. Available: ${Number(currentWallet.balance).toFixed(2)}`);
      setLoading(false);
      return;
    }

    try {
      if (formData.merchant_id) {
        const response = await lookupMerchant(formData.merchant_id.trim());
        const merchant = response.data?.data?.merchant || response.data?.merchant;
        if (!merchant) {
          setError('Merchant not found.');
          setMerchantFound(false);
          setLoading(false);
          return;
        }

        setMerchantName(merchant.business_name || merchant.merchant_id);
        setMerchantFound(true);
      }

      setPendingPayload(formData);
      setPinError('');
      setPinModalOpen(true);
    } catch (err) {
      setError(err.message || 'Merchant not found.');
      setMerchantFound(false);
    } finally {
      setLoading(false);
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

      if (!payload.merchant_id) {
        delete payload.merchant_id;
      }
      if (!payload.qr_data) {
        delete payload.qr_data;
      }
      const idempotencyKey = await idempotency.begin(payload);
      const response = await payMerchant(payload, idempotencyKey);
      const data = response.data?.data || response.data;

      setSuccess(`Payment successful. Reference: ${data.reference || data.transaction?.reference || 'completed'}`);
      idempotency.complete(idempotencyKey);

      setFormData({
        merchant_id: '',
        qr_data: '',
        amount: '',
        currency: 'USD'
      });
      setPinModalOpen(false);
      setPendingPayload(null);
      fetchWallets();
    } catch (err) {
      idempotency.fail(err);
      setPinError(err.message || 'Incorrect PIN.');
    } finally {
      setPinLoading(false);
    }
  };

  const getWalletBalance = (currency) => {
    if (!wallets) return '0.00';
    const wallet = currency === 'USD' ? wallets.usd_wallet : wallets.zwl_wallet;
    return wallet ? Number(wallet.balance).toFixed(2) : '0.00';
  };

  const currentWallet = formData.currency === 'USD' ? wallets?.usd_wallet : wallets?.zwl_wallet;

  return (
    <section className="page-card merchant-payment-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Payments</p>
          <h1>Pay Business</h1>
          <p className="page-description">
            Scan a QR code or enter a Merchant ID to make a payment.
          </p>
        </div>
      </div>

      {error && <Alert type="error" autoDismiss={false}>{error}</Alert>}
      {success && <Alert type="success">{success}</Alert>}
      <PendingOperationNotice
        needsResume={idempotency.needsResume}
        canStartNew={idempotency.canStartNew}
        blockedOperation={idempotency.blockedOperation}
        onResume={idempotency.resume}
        onStartNew={idempotency.startNew}
      />

      <form onSubmit={handleSubmit} className="form-card">
        {/* Merchant ID Input */}
        <div className="form-group">
          <label htmlFor="merchant_id" className="form-label">
            Merchant ID
          </label>
          <input
            type="text"
            id="merchant_id"
            name="merchant_id"
            value={formData.merchant_id}
            onChange={handleChange}
            disabled={idempotency.attempted && !idempotency.needsResume}
            className="form-input"
            placeholder="Enter merchant ID (e.g., M123ABC)"
          />
        </div>

        <div className="form-group">
          <button
            type="button"
            className="secondary-button small"
            onClick={() => navigate('/scan', { state: { scanTarget: 'merchant' } })}
            disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
          >
            Scan merchant QR
          </button>
        </div>

        {merchantFound && merchantName && (
          <div className="info-box">
            <h3>Confirm merchant</h3>
            <p>Pay <strong>{merchantName}</strong> using {formData.currency}.</p>
          </div>
        )}

        {/* Amount and Currency */}
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="amount" className="form-label">
              Amount *
            </label>
            <input
              type="number"
              id="amount"
              name="amount"
              value={formData.amount}
              onChange={handleChange}
              disabled={idempotency.attempted && !idempotency.needsResume}
              className="form-input"
              placeholder="0.00"
              min="0.01"
              step="0.01"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="currency" className="form-label">
              Currency *
            </label>
            <select
              id="currency"
              name="currency"
              value={formData.currency}
              onChange={handleChange}
              disabled={idempotency.attempted && !idempotency.needsResume}
              className="form-select"
              required
            >
              <option value="USD">USD (${getWalletBalance('USD')} available)</option>
              <option value="ZWL">ZWL ({getWalletBalance('ZWL')} available)</option>
            </select>
          </div>
        </div>

        {/* Wallet Balance Info */}
        <div className="balance-info">
          <p>Available balance: {formData.currency === 'USD' ? '$' : 'ZWL'} {getWalletBalance(formData.currency)}</p>
        </div>

        <div className="form-actions">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="secondary-button"
            disabled={loading || idempotency.attempted}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="primary-button"
            disabled={
              loading ||
              !formData.amount ||
              (!formData.merchant_id && !formData.qr_data) ||
              idempotency.needsResume ||
              idempotency.blockedOperation ||
              idempotency.canStartNew ||
              idempotency.attempted
            }
          >
            {loading ? 'Processing Payment…' : 'Pay Now'}
          </button>
        </div>
      </form>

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

export default PayMerchant;
