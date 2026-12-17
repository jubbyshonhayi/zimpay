import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authLogin, authRegister, fetchCurrentUser } from '../services/api';
import { useNotification } from './NotificationContext';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const { notify } = useNotification();

  // Safe parsing function for localStorage values
  const safeParseJSON = (value) => {
    if (!value || value === 'undefined' || value === 'null') {
      return null;
    }
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };

  // Safe initialization of user state
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem('zimPayUser');
    return safeParseJSON(stored);
  });

  // Safe initialization of token state
  const [token, setToken] = useState(() => {
    const stored = localStorage.getItem('zimPayToken');
    // Treat "undefined" or null as no token
    return stored && stored !== 'undefined' ? stored : null;
  });

  const [loading, setLoading] = useState(Boolean(token));

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    const loadUser = async () => {
      try {
        const response = await fetchCurrentUser();
        const responseData = response.data;
        const userData = responseData?.data?.user || responseData?.user;

        if (!userData || typeof userData !== 'object') {
          logout();
          return;
        }

        const normalizedUser = {
          ...userData,
          full_name: userData.full_name || userData.phone_number || 'User',
          display_name: userData.display_name || userData.full_name || userData.phone_number || 'User',
          pin_set: userData.pin_set ?? false
        };

        setUser(normalizedUser);
        localStorage.setItem('zimPayUser', JSON.stringify(normalizedUser));
      } catch {
        logout();
      } finally {
        setLoading(false);
      }
    };

    loadUser();
  }, [token]);

  const setAuthState = (authToken, currentUser) => {
    if (!authToken || !currentUser) {
      return;
    }

    localStorage.setItem('zimPayToken', authToken);
    localStorage.setItem('zimPayUser', JSON.stringify(currentUser));
    setToken(authToken);
    setUser(currentUser);
  };

  const login = async ({ phone_number, password }) => {
    if (!phone_number || !password) {
      throw new Error('Phone number and password are required');
    }

    try {
      const payload = { phone_number, password };
      const response = await authLogin(payload);
      
      // Backend returns: {success, message, data: {token, user}}
      const responseData = response.data;
      const isSuccess = responseData?.status === 'success' || responseData?.success === true;

      if (!isSuccess || !responseData?.data) {
        throw new Error(responseData?.message || 'Invalid response from login API');
      }

      const { token: authToken, user: userData } = responseData.data;

      if (!authToken || !userData) {
        throw new Error('Invalid response from login API: missing token or user');
      }

      // Ensure full_name and display_name exist (backward compatibility for old users)
      const userData_safe = {
        ...userData,
        full_name: userData.full_name || userData.phone_number || 'User',
        display_name: userData.display_name || userData.full_name || userData.phone_number || 'User',
        pin_set: userData.pin_set ?? false
      };

      setAuthState(authToken, userData_safe);
      return userData_safe;
    } catch (error) {
      throw error;
    }
  };

  const register = async (payload) => {
    if (!payload || !payload.phone_number || !payload.password || !payload.full_name) {
      throw new Error('All registration fields are required');
    }

    try {
      const response = await authRegister(payload);
      
      // Backend returns: {success, message, data: {token, user}}
      const responseData = response.data;
      const isSuccess = responseData?.status === 'success' || responseData?.success === true;

      if (!isSuccess || !responseData?.data) {
        throw new Error(responseData?.message || 'Invalid response from register API');
      }

      const { token: authToken, user: userData } = responseData.data;

      if (!authToken || !userData) {
        throw new Error('Invalid response from register API: missing token or user');
      }

      // Ensure full_name and display_name exist
      const userData_safe = {
        ...userData,
        full_name: userData.full_name || payload.full_name || 'User',
        display_name: userData.display_name || userData.full_name || payload.full_name || userData.phone_number || 'User',
        pin_set: userData.pin_set ?? false
      };

      setAuthState(authToken, userData_safe);
      return userData_safe;
    } catch (error) {
      throw error;
    }
  };

  const updateUser = (updates) => {
    if (!user) return;
    const updatedUser = {
      ...user,
      ...updates
    };
    setUser(updatedUser);
    localStorage.setItem('zimPayUser', JSON.stringify(updatedUser));
  };

  const logout = () => {
    // Clear all auth-related data from localStorage
    localStorage.removeItem('zimPayToken');
    localStorage.removeItem('zimPayUser');

    // Reset state
    setToken(null);
    setUser(null);

    notify('You have been signed out.', { type: 'success' });
    navigate('/login');
  };

  const value = useMemo(
    () => ({ user, token, loading, login, register, logout, updateUser }),
    [user, token, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
