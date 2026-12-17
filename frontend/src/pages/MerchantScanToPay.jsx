//MerchantScanToPay.jsx
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QrScanner from 'qr-scanner';
import { verifyQRCode, merchantScanToPay, lookupMerchant } from '../services/api';
import Alert from '../components/Alert';
import PinModal from '../components/PinModal';
import PendingOperationNotice from '../components/PendingOperationNotice';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';

function MerchantScanToPay() {
  const idempotency = useIdempotencyKey('merchant-scan-to-pay');
  const navigate = useNavigate();
  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const timeoutRef = useRef(null);

  const [scanError, setScanError] = useState('');
  const [scanResult, setScanResult] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [merchantId, setMerchantId] = useState('');
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pendingPayload, setPendingPayload] = useState(null);

  useEffect(() => {
    startScanner();
    return () => stopScanner();
  }, []);

  const startScanner = async () => {
    setScanError('');
    setScanResult(null);
    setSuccess('');
    setError('');
    setScanning(true);

    if (!videoRef.current) {
      setScanError('Camera not available.');
      setScanning(false);
      return;
    }

    try {
      const scanner = new QrScanner(
        videoRef.current,
        async (result) => {
          if (!result?.data) {
            setScanError('Invalid QR code detected.');
            return;
          }

          stopScanner();
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
          }

          setLoading(true);

          try {
            const verification = await verifyQRCode({ qr_data: result.data });
            const verified = verification.data?.data || verification.data;
            const merchant = verified?.merchant || verified?.data?.merchant;
            if (merchant) {
              const id = merchant.merchant_id || merchant.id;
              if (!id || !merchant.business_name) {
                throw new Error('This merchant QR code is incomplete.');
              }
              setScanResult({
                type: 'merchant',
                merchantId: id,
                displayName: merchant.business_name,
                isActive: true,
              });
              setScanError('');
              return;
            }

            const user = verified?.user || verified?.data?.user || verified;
            if (!user || !user.phone_number) {
              throw new Error('This QR code is not a supported ZimPay account.');
            }
            setScanResult({
              type: 'user',
              phone: user.phone_number,
              displayName: user.display_name || user.phone_number,
            });
            setScanError('');
          } catch (err) {
            const message = err?.message || 'Unable to verify QR code.';
            setScanError(message.includes('QR code') || message.includes('ZimPay account') ? message : 'Unable to verify QR code.');
          } finally {
            setLoading(false);
            setScanning(false);
          }
        },
        {
          returnDetailedScanResult: true,
          highlightScanRegion: true,
          highlightCodeOutline: true,
        }
      );

      scannerRef.current = scanner;
      await scanner.start();

      timeoutRef.current = setTimeout(() => {
        stopScanner();
        setScanning(false);
        setScanError('No valid QR code detected. Try again.');
      }, 8000);
    } catch {
      setScanError('Unable to access camera. Please allow camera permissions.');
      setScanning(false);
    }
  };

  const stopScanner = () => {
    if (scannerRef.current) {
      scannerRef.current.stop();
      scannerRef.current.destroy();
      scannerRef.current = null;
    }

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    setScanning(false);
  };

  const handleRetry = () => {
    if (idempotency.attempted) return;
    setScanError('');
    setSuccess('');
    setError('');
    setAmount('');
    setCurrency('USD');
    setScanResult(null);
    startScanner();
  };

  const handleMerchantLookup = async (event) => {
    event.preventDefault();
    const id = merchantId.trim();
    if (!id) {
      setError('Enter a merchant ID.');
      return;
    }
    if (idempotency.attempted) return;

    stopScanner();
    setLoading(true);
    setError('');
    setScanError('');
    setScanResult(null);
    try {
      const response = await lookupMerchant(id);
      const data = response.data?.data || response.data;
      const merchant = data?.merchant;
      if (!merchant?.merchant_id || !merchant.business_name) {
        throw new Error('The merchant lookup returned incomplete details.');
      }
      setScanResult({
        type: 'merchant',
        merchantId: merchant.merchant_id,
        displayName: merchant.business_name,
        isActive: merchant.is_active !== false,
      });
    } catch (err) {
      setError(err.message || 'Unable to find that merchant.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (idempotency.canStartNew) {
      setError('Start a new operation after correcting the rejected payment.');
      return;
    }
    if (idempotency.needsResume || idempotency.blockedOperation) {
      setError('Resume the pending financial operation before submitting.');
      return;
    }

    if (!scanResult) {
      setError('Scan a payment QR code or look up a merchant by ID.');
      return;
    }
    if (scanResult.isActive === false) {
      setError('This business has paused incoming payments.');
      return;
    }

    const amountValue = Number(amount);
    if (Number.isNaN(amountValue) || amountValue <= 0) {
      setError('Enter a valid amount.');
      return;
    }

    setPendingPayload({
      ...(scanResult.type === 'merchant'
        ? { merchant_id: scanResult.merchantId }
        : { receiver_phone: scanResult.phone }),
      amount: amountValue,
      currency,
    });
    setPinError('');
    setPinModalOpen(true);
  };

  const handleConfirmPin = async (transaction_pin) => {
    if (!pendingPayload) {
      setPinError('Unable to complete payment. Please try again.');
      return;
    }

    setPinLoading(true);
    setPinError('');

    try {
      const payload = {
        ...pendingPayload,
        transaction_pin,
      };
      const idempotencyKey = await idempotency.begin(payload);
      const response = await merchantScanToPay(payload, idempotencyKey);
      const data = response.data?.data || response.data;
      setSuccess(`Payment successful. Reference: ${data.reference || data.transaction?.reference || 'completed'}`);
      idempotency.complete(idempotencyKey);
      setScanResult(null);
      setAmount('');
      setCurrency('USD');
      setPendingPayload(null);
      setPinModalOpen(false);
    } catch (err) {
      idempotency.fail(err);
      setPinError(err.message || 'Unable to complete payment.');
    } finally {
      setPinLoading(false);
    }
  };

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Merchant scan payment</p>
          <h1>Scan to Pay</h1>
          <p className="page-description">
            Pay a customer or another business directly from your merchant wallet.
          </p>
        </div>
      </div>

      {scanError && (
        <Alert type="error" autoDismiss={false} onDismiss={() => setScanError('')}>
          {scanError}
        </Alert>
      )}
      {error && (
        <Alert type="error" autoDismiss={false} onDismiss={() => setError('')}>
          {error}
        </Alert>
      )}
      {success && <Alert type="success">{success}</Alert>}
      <PendingOperationNotice
        needsResume={idempotency.needsResume}
        canStartNew={idempotency.canStartNew}
        blockedOperation={idempotency.blockedOperation}
        onResume={idempotency.resume}
        onStartNew={idempotency.startNew}
      />

      <div className="scan-card">
        <video ref={videoRef} className="scan-video" muted playsInline />
        {(scanning || loading) && (
          <div className="scan-overlay">
            {loading ? 'Verifying recipient...' : 'Scanning for a ZimPay payment QR code...'}
          </div>
        )}
      </div>

      <div className="form-card">
        <form className="merchant-recipient-lookup" onSubmit={handleMerchantLookup}>
          <label className="form-field" htmlFor="merchant-recipient-id">
            <span>Or find a business by Merchant ID</span>
            <input
              id="merchant-recipient-id"
              type="text"
              value={merchantId}
              onChange={(event) => setMerchantId(event.target.value)}
              placeholder="Enter Merchant ID"
              maxLength={20}
              disabled={loading || (idempotency.attempted && !idempotency.needsResume)}
            />
          </label>
          <button
            className="secondary-button"
            type="submit"
            disabled={!merchantId.trim() || loading || (idempotency.attempted && !idempotency.needsResume)}
          >
            Find business
          </button>
        </form>

        {scanResult ? (
          <div className="form-section">
            <h3>Confirm recipient</h3>
            <p>{scanResult.displayName}</p>
            {scanResult.type === 'merchant' ? (
              <>
                <p>Merchant ID {scanResult.merchantId}</p>
                {scanResult.isActive === false && (
                  <Alert type="warning" autoDismiss={false}>
                    This business has paused incoming payments.
                  </Alert>
                )}
              </>
            ) : (
              <p>{scanResult.phone}</p>
            )}
          </div>
        ) : (
          <div className="form-section">
            <p>Scan a ZimPay personal or business QR code, or find a business using its Merchant ID.</p>
          </div>
        )}

        <div className="form-field">
          <label>
            Amount
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              disabled={idempotency.attempted && !idempotency.needsResume}
            />
          </label>
        </div>

        <div className="form-field">
          <label>
            Currency
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              disabled={idempotency.attempted && !idempotency.needsResume}
            >
              <option value="USD">USD</option>
              <option value="ZWL">ZWL</option>
            </select>
          </label>
        </div>

        <div className="form-actions">
          <button className="secondary-button" type="button" onClick={handleRetry} disabled={scanning || loading || idempotency.attempted}>
            Retry Scan
          </button>
          <button className="primary-button" type="button" onClick={handleSubmit} disabled={!scanResult || scanResult.isActive === false || loading || idempotency.needsResume || idempotency.blockedOperation || idempotency.canStartNew || idempotency.attempted}>
            {loading ? 'Preparing payment…' : 'Continue to pay'}
          </button>
        </div>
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
        loading={pinLoading}
      />
    </section>
  );
}

export default MerchantScanToPay;
