import { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import QrScanner from 'qr-scanner';
import { verifyQRCode } from '../services/api';
import Alert from '../components/Alert';

function ScanQRCode() {
  const navigate = useNavigate();
  const location = useLocation();
  const scanTarget = location.state?.scanTarget || 'generic';
  const [scanError, setScanError] = useState('');
  const [scanResult, setScanResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const timeoutRef = useRef(null);

  useEffect(() => {
    startScanner();

    return () => {
      stopScanner();
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const startScanner = async () => {
    setScanError('');
    setScanResult(null);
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

          // Stop scanning and clear timeout
          stopScanner();
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
          }

          setLoading(true);

          try {
            const verification = await verifyQRCode({ qr_data: result.data });
            const verified = verification.data?.data;

            if (scanTarget === 'merchant') {
              const merchant = verified?.merchant;
              if (!merchant) {
                throw new Error('This is a personal account. Use Send Money instead');
              }
              navigate(`/pay-merchant?merchant_id=${encodeURIComponent(merchant.merchant_id)}`);
              return;
            }

            const user = verified?.user;
            if (!user) {
              throw new Error('Use Pay Business to pay a business');
            }

            navigate('/send', {
              state: {
                receiver: user.phone_number,
                displayName: user.display_name || user.phone_number || 'User'
              }
            });
            return;
          } catch (err) {
            const message = err?.message || 'Unable to verify QR code.';
            setScanError(message.includes('personal account') || message.includes('business') ? message : 'Unable to verify QR code.');
            setLoading(false);
          }
        },
        {
          returnDetailedScanResult: true,
          highlightScanRegion: true,
          highlightCodeOutline: true
        }
      );

      scannerRef.current = scanner;
      await scanner.start();

      // Set timeout for 5 seconds
      timeoutRef.current = setTimeout(() => {
        stopScanner();
        setScanning(false);
        setScanError('No valid QR code detected. Try again.');
      }, 5000);

    } catch (err) {
      console.error('ScanQRCode: Failed to start scanner', err);
      setScanError('Unable to access camera. Please allow camera permissions.');
      setScanning(false);
    }
  };

  const stopScanner = () => {
    setScanning(false);
    if (scannerRef.current) {
      scannerRef.current.stop();
      scannerRef.current.destroy();
      scannerRef.current = null;
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
  };

  const handleRetry = () => {
    startScanner();
  };

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Scan QR</p>
          <h1>Scan to send money</h1>
        </div>
      </div>

      {scanError && (
        <Alert type="error">
          {scanError}
          {scanError.includes('Try again') && (
            <button className="link-button" onClick={handleRetry}>Retry</button>
          )}
        </Alert>
      )}

      <div className="scan-card">
        <video ref={videoRef} className="scan-video" muted playsInline />
        {scanning && <div className="scan-overlay">Scanning for QR code...</div>}
        {loading && <div className="scan-overlay">Verifying QR code...</div>}
      </div>

      <div className="info-box">
        <h3>{scanTarget === 'merchant' ? 'Scan a merchant QR code' : 'How QR payments work'}</h3>
        <p>
          {scanTarget === 'merchant'
            ? 'Point your camera at a business QR code to open the merchant payment flow.'
            : 'Point your camera at a Zim Pay QR code to send money instantly.'}
        </p>
      </div>
    </section>
  );
}

export default ScanQRCode;
