import axios from 'axios';
import { requireIdempotencyKey } from '../utils/idempotency';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000';

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json'
  }
});

function withIdempotency(config, idempotencyKey) {
  const key = requireIdempotencyKey(idempotencyKey);
  config.headers = {
    ...(config.headers || {}),
    'Idempotency-Key': key,
  };
  return config;
}

api.interceptors.request.use((config) => {
  config = config || {};
  config.headers = config.headers || {};

  const token = localStorage.getItem('zimPayToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (response) => {
    return response;
  },
  (error) => {
    const response = error.response;
    const request = error.request;

    if (response?.status === 401) {
      localStorage.removeItem('zimPayToken');
      localStorage.removeItem('zimPayUser');
    }

    let message = 'An unexpected error occurred.';

    if (response?.data) {
      const data = response.data;
      if (data.message) {
        message = data.message;
      } else if (data.detail) {
        message = data.detail;
      } else if (data.error) {
        message = data.error;
      } else if (data.errors) {
        const errors = data.errors;
        if (typeof errors === 'string') {
          message = errors;
        } else if (Array.isArray(errors)) {
          message = errors.join(', ');
        } else {
          message = Object.values(errors)
            .flat()
            .join(', ');
        }
      }
    } else if (request) {
      message = 'Cannot connect to server. Please check your network or backend service.';
    } else if (error.message) {
      message = error.message;
    }

    return Promise.reject({
      status: response?.status,
      message,
      data: response?.data
    });
  }
);

// ============ AUTH ENDPOINTS ============

export function authLogin(payload) {
  return api.post('/api/auth/login/', payload);
}

export function authRegister(payload) {
  return api.post('/api/auth/register/', payload);
}

export function fetchCurrentUser() {
  return api.get('/api/auth/me/');
}

export function setTransactionPin(payload) {
  return api.post('/api/auth/pin/set/', payload);
}

export function changeTransactionPin(payload) {
  return api.post('/api/auth/pin/change/', payload);
}

export function authLogout() {
  return api.post('/api/auth/logout/');
}

export function getMyQRCode() {
  return api.get('/api/users/me/qr/');
}

export function verifyQRCode(payload) {
  return api.post('/api/qr/lookup/', payload);
}

// ============ WALLET ENDPOINTS ============

export function getPersonalWallets() {
  return api.get('/api/wallets/personal/');
}

export function getUserWallets() {
  return api.get('/api/wallets/all/');
}

export function getPersonalWalletByCurrency(currency) {
  return api.get(`/api/wallets/personal/${currency}/`);
}

export function getPersonalWalletBalance(currency) {
  return api.get(`/api/wallets/personal/${currency}/balance/`);
}

// ============ TRANSACTION ENDPOINTS ============

export function sendMoney(payload, idempotencyKey) {
  return api.post('/api/send/', payload, withIdempotency({}, idempotencyKey));
}

export function reconcileSendMoney(idempotencyKey) {
  return api.post('/api/send/cancel/', {}, withIdempotency({}, idempotencyKey));
}

export function lookupUser(phone) {
  return api.get('/api/users/lookup/', { params: { phone } });
}

export function depositMoney(payload, idempotencyKey) {
  return api.post('/api/deposit/', payload, withIdempotency({}, idempotencyKey));
}

export function withdrawMoney(payload, idempotencyKey) {
  return api.post('/api/withdraw/', payload, withIdempotency({}, idempotencyKey));
}

export function getTransactions(params = {}) {
  return api.get('/api/transactions/', { params });
}

export function getTransactionDetail(reference) {
  return api.get(`/api/transactions/${reference}/`);
}

// ============ LINKED ACCOUNTS ENDPOINTS ============

export function getLinkedAccounts() {
  return api.get('/api/linked-accounts/');
}

export function createLinkedAccount(payload) {
  return api.post('/api/linked-accounts/create/', payload);
}

export function getLinkedAccountDetail(accountId) {
  return api.get(`/api/linked-accounts/${accountId}/`);
}

export function updateLinkedAccount(accountId, payload) {
  return api.patch(`/api/linked-accounts/${accountId}/update/`, payload);
}

export function deleteLinkedAccount(accountId) {
  return api.delete(`/api/linked-accounts/${accountId}/delete/`);
}

export function getLinkedAccountsByProvider(provider) {
  return api.get(`/api/linked-accounts/provider/${provider}/`);
}

// ============ MERCHANT ENDPOINTS ============

export function createMerchant(payload) {
  return api.post('/api/merchants/create/', payload);
}

export function getMyMerchant() {
  return api.get('/api/merchants/me/');
}

export function payMerchant(payload, idempotencyKey) {
  return api.post('/api/payments/merchant/', payload, withIdempotency({}, idempotencyKey));
}

export function merchantWithdraw(payload, idempotencyKey) {
  return api.post('/api/merchants/withdraw/', payload, withIdempotency({}, idempotencyKey));
}

export function getMerchantSummary() {
  return api.get('/api/merchants/summary/');
}

export function getMerchantTransactions(params = {}) {
  return api.get('/api/merchants/transactions/', { params });
}

export function lookupMerchant(merchantId) {
  return api.get('/api/merchants/lookup/', { params: { merchant_id: merchantId } });
}

export function getMyMerchantQR() {
  return api.get('/api/merchants/qr/');
}

export function getMerchantSettings() {
  return api.get('/api/merchant/settings/');
}

export function updateMerchant(payload) {
  return api.patch('/api/merchant/settings/', payload);
}

export function merchantScanToPay(payload, idempotencyKey) {
  return api.post('/api/merchant/scan-to-pay/', payload, withIdempotency({}, idempotencyKey));
}

export function merchantDeposit(payload, idempotencyKey) {
  return api.post('/api/merchant/deposit/', payload, withIdempotency({}, idempotencyKey));
}

export function merchantTransferToPersonal(payload, idempotencyKey) {
  return api.post('/api/merchant/transfer-to-personal/', payload, withIdempotency({}, idempotencyKey));
}
