# Financial transaction lock hierarchy

Financial services acquire database locks in this order:

1. **IdempotencyRecord**, when an HTTP operation uses `execute_idempotent()`.
2. **Wallet rows**, all at once and ordered by ascending primary key through
   `wallet.services.lock_wallets_in_pk_order()`.
3. **Merchant rows**, when required, ordered by ascending primary key after all
   wallet rows have been locked.
4. **Transaction writes**, after ownership, status, and balance checks.

A service may skip a level it does not need, but must never acquire a lower
level after a higher one. In particular, do not lock a merchant and then lock a
wallet, or lock one wallet and later acquire another wallet outside the ordered
helper. `execute_idempotent()` owns the outermost idempotency lock; its financial
service callback must not acquire another idempotency record.

`process_transaction()` is the only multi-wallet transaction processor.
`merchant_withdraw()` delegates to it, and all single-wallet financial
services use the same wallet-lock helper. Merchant payment eligibility is read
from locked merchant rows after wallet locks. Merchant settings updates only
modify the merchant row and must not proceed to wallet locking in the same
transaction. Linked-account lookups are not row-locked.

## Audited financial lock sites

- `execute_idempotent()` serializes the operation record before its callback.
- `CancelSendMoneyView` locks or creates the same owner-scoped idempotency record
  inside a transaction. It returns an existing transaction outcome or writes a
  cancellation tombstone only when no transaction is recorded; records with a
  reference but no linked transaction remain unresolved, and retries do not
  invoke the financial callback. It does not acquire wallet or merchant locks.
- `process_transaction()` locks all involved wallets through the shared helper,
  then locks related merchants in primary-key order. Transfer, merchant payment,
  and merchant scan-to-pay use this processor.
- `merchant_withdraw()` delegates to `process_transaction()`.
- Personal deposit/withdrawal and merchant deposit/withdrawal-to-linked-account
  lock their single wallet through the same helper.
- Merchant settings writes take only the merchant row and do not then acquire a
  wallet. Wallet creation helpers are used by creation signals, not financial
  service callbacks.

Wallet provisioning via the user and merchant creation signals is separate
from financial processing. Those helpers create wallets in a stable currency
order and are no longer called from financial services; they must not be called
after a financial service has locked wallet rows. A missing wallet is reported
as an invalid financial account rather than provisioned inside that transaction.

## PostgreSQL integration-test plan

The configured development/test database is SQLite, which does not implement
PostgreSQL row-lock behavior. SQLite test results are not evidence of deadlock
prevention. Run the following in CI or a dedicated integration environment
using `TransactionTestCase`, a PostgreSQL test database matching the deployed
major version, and separate database connections per worker:

1. Synchronize concurrent personal-to-personal transfers immediately before
   each service call. Submit the same wallet pair in opposite sender/receiver
   order, repeat with reversed scheduling, and assert all requests complete
   without PostgreSQL deadlock SQLSTATE `40P01`; verify balances and successful
   transaction rows are atomic.
2. Concurrently run `merchant_withdraw()` against merchant payment activity
   involving the same merchant wallet. Assert completion without `40P01`,
   correct merchant/personal balances, and no partial transaction records.
3. Concurrently submit identical and distinct idempotency keys that contend on
   the same wallets. Verify the idempotency record is acquired before wallet
   rows, identical requests return one transaction, distinct requests complete
   without deadlock, and balances match the committed transactions.
4. Set a bounded PostgreSQL `lock_timeout` for each worker, collect worker
   exceptions and SQLSTATEs, and fail on deadlock, lock timeout, lost update,
   duplicate transaction, or balance/ledger mismatch. Do not treat a timeout
   as proof of deadlock freedom.

This plan must be executed against PostgreSQL before claiming PostgreSQL
deadlock prevention has been empirically verified.
