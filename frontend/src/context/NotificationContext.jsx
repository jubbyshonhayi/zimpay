import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import Alert, { ALERT_DURATIONS } from '../components/Alert';

const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const [notifications, setNotifications] = useState([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id) => {
    setNotifications((current) => current.filter((notification) => notification.id !== id));
  }, []);

  const notify = useCallback((message, options = {}) => {
    const id = ++nextId.current;
    const type = options.type || 'info';
    setNotifications((current) => {
      const next = [
        ...current,
        {
          id,
          message,
          type,
          persistent: options.persistent === true,
          duration: options.duration,
        },
      ];
      const persistentCount = next.filter((notification) => notification.persistent).length;
      const transientLimit = Math.max(0, 4 - persistentCount);
      const retainedTransientIds = new Set(
        transientLimit === 0
          ? []
          : next
            .filter((notification) => !notification.persistent)
            .slice(-transientLimit)
            .map((notification) => notification.id)
      );

      // Keep every persistent notice and only the newest transients that fit the remaining slots.
      return next.filter((notification) => (
        notification.persistent || retainedTransientIds.has(notification.id)
      ));
    });
    return id;
  }, []);

  const value = useMemo(() => ({ notify, dismiss, notifications }), [notify, dismiss, notifications]);

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <div className="notification-region" role="region" aria-label="Notifications">
        {notifications.map((notification) => (
          <Alert
            key={notification.id}
            type={notification.type}
            autoDismiss={!notification.persistent}
            duration={notification.duration ?? ALERT_DURATIONS[notification.type]}
            onDismiss={() => dismiss(notification.id)}
          >
            {notification.message}
          </Alert>
        ))}
      </div>
    </NotificationContext.Provider>
  );
}

export function useNotification() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotification must be used within a NotificationProvider');
  }
  return context;
}
