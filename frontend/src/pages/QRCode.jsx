import { useEffect, useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import { getMyQRCode } from '../services/api';
import Alert from '../components/Alert';

function QRCodePage() {
  const [qrValue, setQrValue] = useState('');
  const [displayName, setDisplayName] = useState('User');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const qrRef = useRef(null);

  useEffect(() => {
    const loadQr = async () => {
      setLoading(true);
      setError('');

      try {
        const response = await getMyQRCode();
        const payload = response?.data?.data?.qr || response?.data?.qr || response?.data || {};
        const phone = payload?.phone_number || payload?.phone || '';
        const fullName = payload?.full_name || payload?.display_name || '';

        if (!phone || payload?.type !== 'USER') {
          throw new Error('Invalid QR data');
        }

        const safeName = fullName || phone;
        setDisplayName(safeName);
        setPhoneNumber(phone);
        setQrValue(JSON.stringify(payload));
      } catch (err) {
        setError('Failed to load QR code. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    loadQr();
  }, []);

  const handleDownload = () => {
    setError('');
    if (!qrRef.current) {
      setError('QR code is not ready for download.');
      return;
    }

    const svg = qrRef.current.querySelector('svg');
    if (!svg) {
      setError('QR code is not ready for download.');
      return;
    }

    const serializer = new XMLSerializer();
    const svgString = '<?xml version="1.0" encoding="UTF-8"?>' + serializer.serializeToString(svg);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const image = new Image();

    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');

      if (!context) {
        setError('Unable to generate QR image.');
        URL.revokeObjectURL(url);
        return;
      }

      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      URL.revokeObjectURL(url);

      canvas.toBlob((blobResult) => {
        if (!blobResult) {
          setError('Unable to generate QR image.');
          return;
        }

        const link = document.createElement('a');
        link.href = URL.createObjectURL(blobResult);
        link.download = `zim-pay-qr-${phoneNumber || 'user'}.png`;
        link.click();
        URL.revokeObjectURL(link.href);
      }, 'image/png');
    };

    image.onerror = () => {
      setError('Unable to prepare the QR image for download.');
      URL.revokeObjectURL(url);
    };

    image.src = url;
  };

  const handleShare = async () => {
    setError('');
    setShareMessage('');

    if (!qrRef.current) {
      setError('QR code is not ready for sharing.');
      return;
    }

    const svg = qrRef.current.querySelector('svg');
    if (!svg) {
      setError('QR code is not ready for sharing.');
      return;
    }

    const serializer = new XMLSerializer();
    const svgString = '<?xml version="1.0" encoding="UTF-8"?>' + serializer.serializeToString(svg);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const image = new Image();

    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');

      if (!context) {
        setError('Unable to generate QR image for sharing.');
        URL.revokeObjectURL(url);
        return;
      }

      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      URL.revokeObjectURL(url);

      canvas.toBlob(async (blobResult) => {
        if (!blobResult) {
          setError('Unable to generate QR image for sharing.');
          return;
        }

        const file = new File([blobResult], `zim-pay-qr-${phoneNumber || 'user'}.png`, { type: 'image/png' });

        if (navigator.share) {
          try {
            await navigator.share({
              title: 'Zim Pay QR Code',
              text: `Send money to ${displayName} using this QR code`,
              files: [file]
            });
            setShareMessage('QR code shared successfully!');
          } catch (err) {
            if (err.name !== 'AbortError') {
              setError('Unable to share QR code.');
            }
          }
        } else {
          setError('Share is not supported on this device. Please download instead.');
        }
      }, 'image/png');
    };

    image.onerror = () => {
      setError('Unable to prepare the QR image for sharing.');
      URL.revokeObjectURL(url);
    };

    image.src = url;
  };

  const QRComponent = QRCode?.default || QRCode;

  if (loading) {
    return (
      <section className="page-card receive-page">
        <div className="page-header">
          <div>
            <p className="eyebrow">Receive money</p>
            <h1>My QR code</h1>
          </div>
        </div>
        <div className="loader" role="status">Loading your QR code…</div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="page-card receive-page">
        <div className="page-header">
          <div>
            <p className="eyebrow">Receive money</p>
            <h1>My QR code</h1>
          </div>
        </div>
        <Alert type="error" autoDismiss={false}>{error}</Alert>
      </section>
    );
  }

  if (!qrValue) {
    return (
      <section className="page-card receive-page">
        <div className="page-header">
          <div>
            <p className="eyebrow">Receive money</p>
            <h1>My QR code</h1>
          </div>
        </div>
        <Alert type="error" autoDismiss={false}>No QR data available. Please refresh the page.</Alert>
      </section>
    );
  }

  return (
    <section className="page-card receive-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">Receive money</p>
          <h1>My QR code</h1>
          <p className="page-description">Let another Zim Pay user scan this code to send money to your personal wallet.</p>
        </div>
      </div>

      <div className="qr-card" ref={qrRef}>
        <h2 className="qr-title">Your personal payment code</h2>
        <div className="qr-box" role="img" aria-label={`Personal payment QR code for ${displayName}`}>
          <QRComponent value={qrValue} size={260} bgColor="#ffffff" fgColor="#000000" />
        </div>
        <div className="qr-details">
          <p className="qr-label">Name</p>
          <p className="qr-value">{displayName}</p>
          <p className="qr-label">Phone</p>
          <p className="qr-value">{phoneNumber}</p>
        </div>
      </div>

      <div className="qr-actions">
        <button className="primary-button" type="button" onClick={handleDownload}>
          Download QR
        </button>
        <button className="secondary-button" type="button" onClick={handleShare}>
          Share QR
        </button>
      </div>

      {shareMessage && <Alert type="success">{shareMessage}</Alert>}

      <div className="info-box">
        <h3>Share your QR code</h3>
        <p>Let others scan this code to send you money instantly.</p>
      </div>
    </section>
  );
}

export default QRCodePage;
