import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getLinkedAccounts,
  createLinkedAccount,
  deleteLinkedAccount,
  updateLinkedAccount
} from '../services/api';
import Alert from '../components/Alert';

function LinkedAccounts() {
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const [formData, setFormData] = useState({
    provider: 'ECOCASH',
    accountName: '',
    accountIdentifier: '',
    currency: 'USD'
  });

  useEffect(() => {
    loadAccounts();
  }, []);

  const loadAccounts = async () => {
    setLoading(true);
    try {
      const res = await getLinkedAccounts();
      // Handle new standardized response format
      const linkedData = res.data.data?.linked_accounts || 
                         res.data.linked_accounts || 
                         res.data || [];
      setAccounts(Array.isArray(linkedData) ? linkedData : []);
    } catch (err) {
      setError('Unable to load linked accounts');
    } finally {
      setLoading(false);
    }
  };

  const handleFormChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!formData.accountName.trim() || !formData.accountIdentifier.trim()) {
      setError('All fields are required');
      return;
    }

    setLoading(true);

    try {
      const payload = {
        provider: formData.provider,
        account_name: formData.accountName.trim(),
        account_identifier: formData.accountIdentifier.trim(),
        currency: formData.currency
      };
      await createLinkedAccount(payload);
      setSuccess(`${formData.provider} account linked successfully!`);
      setFormData({
        provider: 'ECOCASH',
        accountName: '',
        accountIdentifier: '',
        currency: 'USD'
      });
      await loadAccounts();
    } catch (err) {
      setError(err.message || 'Unable to link account');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAccount = async (accountId) => {
    if (window.confirm('Are you sure you want to unlink this account?')) {
      try {
        await deleteLinkedAccount(accountId);
        setSuccess('Account unlinked successfully');
        await loadAccounts();
      } catch (err) {
        setError('Unable to unlink account');
      }
    }
  };

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Linked Accounts</p>
          <h1>Manage your linked accounts</h1>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {success && <Alert type="success">{success}</Alert>}

      {/* Existing Accounts */}
      <div className="linked-accounts-list">
        <h2>Your Linked Accounts</h2>
        
        {accounts.length === 0 ? (
          <p className="empty-state">No linked accounts yet. Add one below.</p>
        ) : (
          <div className="accounts-grid">
            {accounts.map((account) => (
              <div key={account.id} className="account-card">
                <div className="account-header">
                  <h3>{account.provider_display}</h3>
                  <span className={`status ${account.is_verified ? 'verified' : 'unverified'}`}>
                    {account.is_verified ? '✓ Verified' : 'Pending'}
                  </span>
                </div>
                <div className="account-details">
                  <p><strong>Name:</strong> {account.account_name}</p>
                  <p><strong>Identifier:</strong> {account.account_identifier}</p>
                  <p><strong>Currency:</strong> {account.currency_display}</p>
                  <p><strong>Added:</strong> {new Date(account.created_at).toLocaleDateString()}</p>
                </div>
                <div className="account-actions">
                  <button
                    className="danger-button"
                    onClick={() => handleDeleteAccount(account.id)}
                    disabled={loading}
                  >
                    Unlink
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create New Account Form */}
      <div className="add-account-form">
        <h2>Link New Account</h2>
        
        <form onSubmit={handleCreateAccount} className="form-grid">
          <label className="form-field">
            <span>Provider</span>
            <select
              name="provider"
              value={formData.provider}
              onChange={handleFormChange}
              disabled={loading}
            >
              <option value="ECOCASH">EcoCash</option>
              <option value="BANK">Bank Account</option>
              <option value="ONEMONEY">OneMoney</option>
            </select>
          </label>

          <label className="form-field">
            <span>Account Name</span>
            <input
              type="text"
              name="accountName"
              placeholder="My EcoCash Account"
              value={formData.accountName}
              onChange={handleFormChange}
              disabled={loading}
            />
          </label>

          <label className="form-field">
            <span>Account Identifier</span>
            <input
              type="text"
              name="accountIdentifier"
              placeholder="+263712345678 or Account Number"
              value={formData.accountIdentifier}
              onChange={handleFormChange}
              disabled={loading}
            />
          </label>

          <label className="form-field">
            <span>Currency</span>
            <select
              name="currency"
              value={formData.currency}
              onChange={handleFormChange}
              disabled={loading}
            >
              <option value="USD">USD</option>
              <option value="ZWL">ZWL</option>
            </select>
          </label>

          <button
            className="primary-button"
            type="submit"
            disabled={loading}
          >
            {loading ? 'Linking...' : 'Link Account'}
          </button>
        </form>
      </div>

      <div className="info-box">
        <h3>Why Link Accounts?</h3>
        <p>
          Link your external accounts (EcoCash, Bank, OneMoney) to easily deposit and withdraw money
          from your Zim Pay wallet. Your linked accounts are kept secure and separate from your wallet.
        </p>
      </div>
    </section>
  );
}

export default LinkedAccounts;
