import { useEffect, useRef, useState } from 'react';

export const ALERT_DURATIONS = Object.freeze({
  success: 4000,
  info: 5000,
  warning: 6000,
  error: 8000,
});

function Alert({
  type = 'info',
  children,
  onDismiss,
  duration,
  autoDismiss = true,
  dismissible = Boolean(onDismiss),
}) {
  const [visible, setVisible] = useState(true);
  const timerRef = useRef(null);
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    setVisible(true);
    if (!autoDismiss) return undefined;

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setVisible(false);
      onDismissRef.current?.();
    }, duration ?? ALERT_DURATIONS[type] ?? ALERT_DURATIONS.info);
    return () => {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [autoDismiss, children, duration, type]);

  const dismiss = () => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    setVisible(false);
    onDismissRef.current?.();
  };

  if (!visible) return null;

  return (
    <div className={`alert alert-${type}`} role={type === 'error' ? 'alert' : 'status'} aria-live={type === 'error' ? 'assertive' : 'polite'}>
      <div className="alert-content">{children}</div>
      {dismissible && (
        <button
          className="alert-dismiss"
          type="button"
          aria-label="Dismiss notification"
          onClick={dismiss}
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export default Alert;
