import { useEffect, useState } from 'react';
import { getTransactions } from '../services/api';
import Alert from '../components/Alert';
import { describeTransaction } from '../utils/transactions';

function Transactions() {
  const [transactions, setTransactions] = useState([]);
  const [filters, setFilters] = useState({
    search: '',
    date_from: '',
    date_to: '',
    direction: '',
    type: '',
    currency: '',
    status: '',
    sort: 'newest',
  });
  const [draftFilters, setDraftFilters] = useState(filters);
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
        const response = await getTransactions({ ...filters, page, limit: 20 });
        const data = response.data?.data || {};
        if (active) {
          setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
          setPagination(data.pagination || null);
        }
      } catch (err) {
        if (active) {
          setError(err.message || 'Unable to fetch transactions.');
          setTransactions([]);
          setPagination(null);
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

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setFilters((current) => (
        current.search === draftFilters.search
          ? current
          : { ...current, search: draftFilters.search }
      ));
      setPage(1);
    }, 400);
    return () => window.clearTimeout(timeout);
  }, [draftFilters.search]);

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
    const cleared = {
      search: '',
      date_from: '',
      date_to: '',
      direction: '',
      type: '',
      currency: '',
      status: '',
      sort: 'newest',
    };
    setDraftFilters(cleared);
    setFilters(cleared);
    setPage(1);
  };

  const totalPages = pagination?.total_pages || 0;
  const totalCount = pagination?.total_count || 0;

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Transaction history</p>
          <h1>Personal transactions</h1>
          <p className="page-description">Search, filter and review your account activity.</p>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      <form className="merchant-history-filters personal-history-filters" onSubmit={applyFilters}>
        <label className="form-field merchant-history-search">
          <span>Search</span>
          <input
            type="search"
            name="search"
            maxLength={100}
            placeholder="Name, phone, merchant or reference"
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
            <option value="SEND">Send / receive</option>
            <option value="MERCHANT_PAYMENT">Merchant payment</option>
            <option value="DEPOSIT">Deposit</option>
            <option value="WITHDRAW">Withdrawal</option>
          </select>
        </label>
        <label className="form-field">
          <span>Currency</span>
          <select name="currency" value={draftFilters.currency} onChange={updateDraft}>
            <option value="">All currencies</option>
            <option value="USD">USD</option>
            <option value="ZWL">ZWL</option>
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
        <label className="form-field">
          <span>Sort</span>
          <select name="sort" value={draftFilters.sort} onChange={updateDraft}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
        <div className="merchant-history-filter-actions">
          <button className="primary-button" type="submit">Apply filters</button>
          <button className="secondary-button" type="button" onClick={clearFilters}>Clear</button>
        </div>
      </form>

      <div className="merchant-history-results-heading">
        <h2>All activity</h2>
        {!loading && <span>{totalCount} {totalCount === 1 ? 'result' : 'results'}</span>}
      </div>

      {loading ? (
        <div className="loader">Loading transactions...</div>
      ) : (
        <div className="transaction-list">
          {transactions.length === 0 ? (
            <div className="empty-state">
              <p>{totalCount === 0 ? 'No transactions match these filters.' : 'No transactions on this page.'}</p>
            </div>
          ) : (
            transactions.map((txn) => {
              const item = describeTransaction(txn);
              return (
                <article key={txn.reference || txn.id} className="transaction-card personal-transaction-card">
                  <div className="personal-transaction-main">
                    <div className="personal-transaction-copy">
                      <p className="transaction-value">{item.direction}</p>
                      <p className="transaction-phone">{item.counterparty}</p>
                    </div>
                    <div className="personal-transaction-result">
                      <p className={`transaction-value amount ${item.tone}`}>{item.amount}</p>
                      <span className={`status-pill status-${String(txn.status || '').toLowerCase()}`}>{item.status}</span>
                    </div>
                  </div>
                  <div className="personal-transaction-meta">
                    <div>
                      <p className="transaction-label">Date</p>
                      <p className="transaction-value">{item.date}</p>
                    </div>
                    <div>
                      <p className="transaction-label">Reference</p>
                      <p className="transaction-value">{txn.reference || 'Not available'}</p>
                    </div>
                    <div>
                      <p className="transaction-label">Type</p>
                      <p className="transaction-value">{item.type}</p>
                    </div>
                  </div>
                  {txn.simulation && txn.external_funds_moved === false && (
                    <p className="transaction-simulation-note">
                      Development simulation only — no external funds moved.
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {totalPages > 1 && (
        <nav className="merchant-history-pagination" aria-label="Personal transaction pages">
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

export default Transactions;
