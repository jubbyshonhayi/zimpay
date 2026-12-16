import { useEffect, useRef } from 'react';

const durations = {
  success: 3000,
  info: 3500,
  warning: 4500,
  error: 5000,
};

function Alert({ type = 'info', children, onDismiss }) {
  const timerRef = useRef(null);
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (typeof onDismissRef.current !== 'function') return undefined;

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => onDismissRef.current(), durations[type] || durations.info);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [children, type]);

  return (
    <div className={`alert alert-${type}`} role={type === 'error' ? 'alert' : 'status'} aria-live={type === 'error' ? 'assertive' : 'polite'}>
      {children}
    </div>
  );
}

export default Alert;
