import { describeTransaction } from '../utils/transactions';

function MerchantTransactionRow({ transaction }) {
  const item = describeTransaction(transaction);
  const status = String(transaction.status || '').toLowerCase();
  const isSimulated = transaction.simulation && transaction.external_funds_moved === false;
  const direction = item.tone === 'positive'
    ? 'Incoming'
    : item.tone === 'negative'
      ? 'Outgoing'
      : '';

  return (
    <article className="merchant-transaction-row">
      <div className="merchant-transaction-details">
        <div>
          <p className="merchant-transaction-type">
            {item.type}{direction && <span className="merchant-transaction-direction"> · {direction}</span>}
          </p>
          <p className="merchant-transaction-counterparty">{item.counterparty}</p>
          <time className="merchant-transaction-date" dateTime={transaction.created_at || undefined}>
            {item.date}
          </time>
          {transaction.reference && (
            <p className="merchant-transaction-reference">Reference {transaction.reference}</p>
          )}
        </div>
        <div className="merchant-transaction-result">
          <strong className={`merchant-transaction-amount amount ${item.tone}`}>{item.amount}</strong>
          <span className={`status-pill status-${status}`}>{item.status}</span>
        </div>
      </div>
      {isSimulated && (
        <p className="merchant-simulation-note">
          Development simulation only — no external funds moved.
        </p>
      )}
    </article>
  );
}

export default MerchantTransactionRow;
