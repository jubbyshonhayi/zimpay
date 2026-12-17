import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Alert from '../components/Alert';
import MerchantTransactionRow from '../components/MerchantTransactionRow';
import { getMerchantTransactions } from '../services/api';

const emptyFilters = {
  search: '',
  date_from: '',
  date_to: '',
  type: '',
  status: '',
  direction: '',
};

function MerchantTransactions() {
  const [transactions, setTransactions] = useState([]);
  const [filters, setFilters] = useState(emptyFilters);
  const [draftFilters, setDraftFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    const loadTransactions = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await getMerchantTransactions({
          ...filters,
          page,
          limit: 20,
        });
        const data = response.data?.data || response.data;
        if (active) {
          setTransactions(Array.isArray(data?.transactions) ? data.transactions : []);
          setPagination(data?.pagination || null);
        }
      } catch (err) {
        if (active) {
          setTransactions([]);
          setPagination(null);
          setError(err.message || 'Unable to load merchant transactions.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadTransactions();
    return () => {
      active = false;
    };
  }, [filters, page]);

  const updateDraft = (event) => {
    const { name, value } = event.target;
    setDraftFilters((current) => ({ ...current, [name]: value }));
  };

  const applyFilters = (event) => {
    event.preventDefault();
    setPage(1);
    setFilters({ ...draftFilters });
  };

  const clearFilters = () => {
    setDraftFilters({ ...emptyFilters });
    setFilters({ ...emptyFilters });
    setPage(1);
  };

  const totalPages = pagination?.total_pages || 0;
  const totalCount = pagination?.total_count || 0;

  return (
    <section className="page-card merchant-history-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Business activity</p>
          <h1>Merchant transactions</h1>
          <p className="page-description">Search and review transactions linked to your merchant account.</p>
        </div>
        <Link className="secondary-button" to="/merchant-dashboard">Business overview</Link>
      </header>

      {error && <Alert type="error" onDismiss={() => setError('')}>{error}</Alert>}

      <form className="merchant-history-filters" onSubmit={applyFilters}>
        <label className="form-field merchant-history-search">
          <span>Search</span>
          <input
            type="search"
            name="search"
            maxLength={100}
            placeholder="Counterparty or reference"
            value={draftFilters.search}
            onChange={updateDraft}
          />
        </label>
        <label className="form-field">
          <span>From</span>
          <input type="date" name="date_from" value={draftFilters.date_from} onChange={updateDraft} />
        </label>
        <label className="form-field">
          <span>To</span>
          <input type="date" name="date_to" value={draftFilters.date_to} onChange={updateDraft} />
        </label>
        <label className="form-field">
          <span>Direction</span>
          <select name="direction" value={draftFilters.direction} onChange={updateDraft}>
            <option value="">All directions</option>
            <option value="incoming">Incoming</option>
            <option value="outgoing">Outgoing</option>
          </select>
        </label>
        <label className="form-field">
          <span>Transaction type</span>
          <select name="type" value={draftFilters.type} onChange={updateDraft}>
            <option value="">All types</option>
            <option value="MERCHANT_PAYMENT">Business payment</option>
            <option value="MERCHANT_DEPOSIT">Deposit</option>
            <option value="MERCHANT_WITHDRAW">Withdrawal</option>
            <option value="MERCHANT_TRANSFER_TO_PERSONAL">Transfer to personal</option>
            <option value="MERCHANT_TO_PERSONAL">Legacy transfer to personal</option>
          </select>
        </label>
        <label className="form-field">
          <span>Status</span>
          <select name="status" value={draftFilters.status} onChange={updateDraft}>
            <option value="">All statuses</option>
            <option value="SUCCESS">Successful</option>
            <option value="PENDING">Pending</option>
            <option value="FAILED">Failed</option>
          </select>
        </label>
        <div className="merchant-history-filter-actions">
          <button className="primary-button" type="submit">Apply filters</button>
          <button className="secondary-button" type="button" onClick={clearFilters}>Clear</button>
        </div>
      </form>

      <div className="merchant-history-results-heading">
        <h2>All transactions</h2>
        {!loading && <span>{totalCount} {totalCount === 1 ? 'result' : 'results'}</span>}
      </div>

      {loading ? (
        <div className="loader">Loading merchant transactions...</div>
      ) : transactions.length === 0 ? (
        <div className="empty-state">
          <p>{totalCount === 0 ? 'No merchant transactions match these filters.' : 'No transactions on this page.'}</p>
        </div>
      ) : (
        <div className="merchant-transaction-list">
          {transactions.map((transaction) => (
            <MerchantTransactionRow key={transaction.reference || transaction.id} transaction={transaction} />
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <nav className="merchant-history-pagination" aria-label="Merchant transaction pages">
          <button
            className="secondary-button"
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={loading || page <= 1}
          >
            Previous
          </button>
          <span>Page {page} of {totalPages}</span>
          <button
            className="secondary-button"
            type="button"
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            disabled={loading || page >= totalPages}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

export default MerchantTransactions;
