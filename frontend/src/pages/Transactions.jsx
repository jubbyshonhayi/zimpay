import { useEffect, useState } from 'react';
import { getTransactions } from '../services/api';
import Alert from '../components/Alert';
import { describeTransaction } from '../utils/transactions';

function Transactions() {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadTransactions = async () => {
      setLoading(true);
      setError('');

      try {
        const response = await getTransactions();
        const transactionData = response.data?.data || [];
        setTransactions(Array.isArray(transactionData) ? transactionData : []);
      } catch (err) {
        setError(err.message || 'Unable to fetch transactions.');
        setTransactions([]);
      } finally {
        setLoading(false);
      }
    };

    loadTransactions();
  }, []);

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Transaction history</p>
          <h1>Recent activity</h1>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      {loading ? (
        <div className="loader">Loading transactions...</div>
      ) : (
        <div className="transaction-list">
          {transactions.length === 0 ? (
            <div className="empty-state">
              <p>No transactions yet. Send, receive, deposit, or withdraw to populate your history.</p>
            </div>
          ) : (
            transactions.map((txn) => {
              const item = describeTransaction(txn);
              return (
                <article key={txn.reference || txn.id} className="transaction-card">
                  <div className="transaction-row">
                    <div>
                      <p className="transaction-label">Transaction</p>
                      <p className="transaction-value">{item.title}</p>
                    </div>
                    <span className={`status-pill status-${String(txn.status || '').toLowerCase()}`}>
                      {item.status}
                    </span>
                  </div>

                  <div className="transaction-row">
                    <div>
                      <p className="transaction-label">Type</p>
                      <p className="transaction-value">{item.type}</p>
                    </div>
                    <div>
                      <p className="transaction-label">Counterparty</p>
                      <p className="transaction-value">{item.counterparty}</p>
                    </div>
                    <div>
                      <p className="transaction-label">Amount</p>
                      <p className={`transaction-value amount ${item.tone}`}>{item.amount}</p>
                    </div>
                  </div>

                  <div className="transaction-row">
                    <div>
                      <p className="transaction-label">Date</p>
                      <p className="transaction-value">{item.date}</p>
                    </div>
                    <div>
                      <p className="transaction-label">Reference</p>
                      <p className="transaction-value">{txn.reference || 'Not available'}</p>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}

export default Transactions;
