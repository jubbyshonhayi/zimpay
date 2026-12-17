from decimal import Decimal

from django.test import TestCase

from accounts.models import User
from merchants.models import Merchant
from transactions.models import IdempotencyRecord, Transaction
from transactions.services import merchant_withdraw, process_transaction, request_hash
from wallet.models import Wallet
from wallet.services import lock_wallets_in_pk_order
from rest_framework.test import APIClient


class PersonalTransactionHistoryTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            phone_number='+263770000201',
            password='TestPass123!',
            full_name='History Owner',
        )
        self.other = User.objects.create_user(
            phone_number='+263770000202',
            password='TestPass123!',
            full_name='Other Person',
        )
        self.third = User.objects.create_user(
            phone_number='+263770000203',
            password='TestPass123!',
            full_name='Third Person',
        )
        self.client.force_authenticate(user=self.user)
        sender_wallet = Wallet.objects.get(user=self.user, currency='USD', wallet_type='PERSONAL')
        receiver_wallet = Wallet.objects.get(user=self.other, currency='USD', wallet_type='PERSONAL')
        third_wallet = Wallet.objects.get(user=self.third, currency='USD', wallet_type='PERSONAL')
        zwl_wallet = Wallet.objects.get(user=self.other, currency='ZWL', wallet_type='PERSONAL')

        self.sent = Transaction.objects.create(
            sender_user=self.user,
            receiver_user=self.other,
            sender_wallet=sender_wallet,
            receiver_wallet=receiver_wallet,
            sender_type='USER',
            receiver_type='USER',
            amount=Decimal('12.50'),
            currency='USD',
            transaction_type='SEND',
            status='SUCCESS',
            reference='TXN-SEARCH-001',
        )
        self.received = Transaction.objects.create(
            sender_user=self.other,
            receiver_user=self.user,
            sender_wallet=zwl_wallet,
            receiver_wallet=Wallet.objects.get(user=self.user, currency='ZWL', wallet_type='PERSONAL'),
            sender_type='USER',
            receiver_type='USER',
            amount=Decimal('8.00'),
            currency='ZWL',
            transaction_type='SEND',
            status='PENDING',
            reference='TXN-RECEIVE-002',
        )
        self.private = Transaction.objects.create(
            sender_user=self.other,
            receiver_user=self.third,
            sender_wallet=receiver_wallet,
            receiver_wallet=third_wallet,
            sender_type='USER',
            receiver_type='USER',
            amount=Decimal('99.00'),
            currency='USD',
            transaction_type='SEND',
            status='SUCCESS',
            reference='TXN-PRIVATE-003',
        )

    def get_history(self, **params):
        return self.client.get('/api/transactions/', params)

    def history_payload(self, response):
        return response.json()['data']

    def test_search_and_combined_filters(self):
        response = self.get_history(search='Other Person', currency='ZWL', direction='incoming', status='PENDING')
        self.assertEqual(response.status_code, 200)
        payload = self.history_payload(response)
        references = [item['reference'] for item in payload['transactions']]
        self.assertEqual(references, [self.received.reference])
        self.assertEqual(payload['pagination']['total_count'], 1)

    def test_search_reference_and_user_isolation(self):
        response = self.get_history(search='TXN')
        self.assertEqual(response.status_code, 200)
        references = {
            item['reference']
            for item in self.history_payload(response)['transactions']
        }
        self.assertIn(self.sent.reference, references)
        self.assertIn(self.received.reference, references)
        self.assertNotIn(self.private.reference, references)

    def test_sorting_and_pagination(self):
        response = self.get_history(sort='oldest', limit=1, page=1)
        payload = self.history_payload(response)
        self.assertEqual(payload['pagination']['total_count'], 2)
        self.assertEqual(payload['pagination']['total_pages'], 2)
        self.assertEqual(len(payload['transactions']), 1)

        invalid = self.get_history(page='bad')
        self.assertEqual(invalid.status_code, 400)

    def test_date_range_and_invalid_filter_validation(self):
        today = self.sent.created_at.strftime('%Y-%m-%d')
        response = self.get_history(date_from=today, date_to=today)
        self.assertEqual(response.status_code, 200)

        invalid_range = self.get_history(date_from='2026-12-31', date_to='2026-01-01')
        self.assertEqual(invalid_range.status_code, 400)
        invalid_currency = self.get_history(currency='GBP')
        self.assertEqual(invalid_currency.status_code, 400)


class SendMoneyAmountAPITests(TestCase):
    def setUp(self):
        self.sender = User.objects.create_user(
            phone_number='+263770000301',
            password='TestPass123!',
            full_name='Transfer Sender',
        )
        self.receiver = User.objects.create_user(
            phone_number='+263770000302',
            password='TestPass123!',
            full_name='Transfer Receiver',
        )
        self.sender.set_transaction_pin('1234')
        self.sender_wallet = Wallet.objects.get(
            user=self.sender,
            currency='USD',
            wallet_type='PERSONAL',
        )
        self.receiver_wallet = Wallet.objects.get(
            user=self.receiver,
            currency='USD',
            wallet_type='PERSONAL',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.sender)

    def post_send(self, amount, key, pin='1234'):
        return self.client.post(
            '/api/send/',
            {
                'receiver_phone': self.receiver.phone_number,
                'amount': amount,
                'currency': 'USD',
                'transaction_pin': pin,
            },
            format='json',
            HTTP_IDEMPOTENCY_KEY=key,
        )

    def reconcile_send(self, key, client=None):
        return (client or self.client).post(
            '/api/send/cancel/',
            {},
            format='json',
            HTTP_IDEMPOTENCY_KEY=key,
        )

    def test_positive_amount_with_zero_balance_returns_insufficient_balance_without_mutation(self):
        response = self.post_send('12.34', 'zero-balance-send')

        self.assertEqual(response.status_code, 400, response.json())
        self.assertIn('Insufficient balance', response.json()['message'])
        self.assertEqual(response.json()['message'], 'Insufficient balance. Available: 0.00 USD')
        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('0.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('0.00'))
        self.assertFalse(Transaction.objects.filter(status='SUCCESS').exists())
        self.assertEqual(Transaction.objects.count(), 0)

    def test_zero_negative_and_malformed_amounts_are_rejected(self):
        for index, amount in enumerate(('', '0', '0.00', '-1.00', 'NaN', 'Infinity', 'invalid')):
            with self.subTest(amount=amount):
                response = self.post_send(amount, f'invalid-amount-{index}')
                self.assertEqual(response.status_code, 400, response.json())

        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('0.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('0.00'))
        self.assertEqual(Transaction.objects.count(), 0)

    def test_successful_transfer_preserves_decimal_amount_and_is_idempotent(self):
        self.sender_wallet.balance = Decimal('20.00')
        self.sender_wallet.save(update_fields=['balance'])

        first = self.post_send('12.34', 'successful-send')
        second = self.post_send('12.34', 'successful-send')

        self.assertEqual(first.status_code, 201, first.json())
        self.assertEqual(second.status_code, 201, second.json())
        self.assertEqual(first.json()['data']['reference'], second.json()['data']['reference'])
        self.assertEqual(first.json()['data']['transaction']['amount'], '12.34')
        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('7.66'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('12.34'))
        self.assertEqual(Transaction.objects.count(), 1)

    def test_invalid_pin_does_not_create_transaction_or_change_balances(self):
        response = self.post_send('12.34', 'invalid-pin-send', pin='9999')

        self.assertEqual(response.status_code, 400, response.json())
        self.assertEqual(response.json()['code'], 'INVALID_PIN')
        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('0.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('0.00'))
        self.assertEqual(Transaction.objects.count(), 0)

    def test_insufficient_balance_retry_reuses_key_without_duplicate_transaction(self):
        rejected = self.post_send('12.34', 'retry-after-balance')
        self.assertEqual(rejected.status_code, 400, rejected.json())
        self.assertEqual(Transaction.objects.count(), 0)

        self.sender_wallet.balance = Decimal('20.00')
        self.sender_wallet.save(update_fields=['balance'])
        retried = self.post_send('12.34', 'retry-after-balance')

        self.assertEqual(retried.status_code, 201, retried.json())
        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('7.66'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('12.34'))
        self.assertEqual(Transaction.objects.count(), 1)

    def test_cancel_before_dispatch_creates_tombstone_that_blocks_late_transfer(self):
        cancelled = self.reconcile_send('cancel-before-dispatch')

        self.assertEqual(cancelled.status_code, 200, cancelled.json())
        self.assertEqual(cancelled.json()['data']['status'], 'cancelled')
        repeated_reconciliation = self.reconcile_send('cancel-before-dispatch')
        self.assertEqual(repeated_reconciliation.status_code, 200, repeated_reconciliation.json())
        self.assertEqual(repeated_reconciliation.json()['data']['status'], 'cancelled')

        late_request = self.post_send('99.99', 'cancel-before-dispatch')
        self.assertEqual(late_request.status_code, 409, late_request.json())
        self.assertEqual(late_request.json()['code'], 'OPERATION_CANCELLED')
        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('0.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('0.00'))
        self.assertEqual(Transaction.objects.count(), 0)

    def test_cancellation_requires_an_idempotency_key(self):
        response = self.client.post('/api/send/cancel/', {}, format='json')

        self.assertEqual(response.status_code, 400, response.json())
        self.assertEqual(response.json()['code'], 'INVALID_IDEMPOTENCY_KEY')
        self.assertEqual(IdempotencyRecord.objects.count(), 0)

    def test_unresolvable_record_is_not_marked_cancelled(self):
        record = IdempotencyRecord.objects.create(
            user=self.sender,
            operation='send_money',
            key='unknown-status-key',
            request_hash=request_hash(
                'send_money',
                {
                    'receiver_id': self.receiver.id,
                    'amount': '12.34',
                    'currency': 'USD',
                },
            ),
            response_data={'reference': 'TXN-MISSING'},
        )

        response = self.reconcile_send('unknown-status-key')

        self.assertEqual(response.status_code, 409, response.json())
        self.assertEqual(response.json()['code'], 'OPERATION_STATUS_UNKNOWN')
        record.refresh_from_db()
        self.assertIsNone(record.cancelled_at)

        retry = self.post_send('12.34', 'unknown-status-key')
        self.assertEqual(retry.status_code, 409, retry.json())
        self.assertEqual(retry.json()['code'], 'OPERATION_STATUS_UNKNOWN')
        self.assertEqual(Transaction.objects.count(), 0)
        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('0.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('0.00'))

    def test_cancellation_reconciliation_reports_completed_transfer_without_reversing_it(self):
        self.sender_wallet.balance = Decimal('20.00')
        self.sender_wallet.save(update_fields=['balance'])
        sent = self.post_send('12.34', 'completed-before-cancel')
        self.assertEqual(sent.status_code, 201, sent.json())

        reconciled = self.reconcile_send('completed-before-cancel')
        repeated_reconciliation = self.reconcile_send('completed-before-cancel')

        self.assertEqual(reconciled.status_code, 200, reconciled.json())
        self.assertEqual(reconciled.json()['data']['status'], 'completed')
        self.assertEqual(repeated_reconciliation.status_code, 200, repeated_reconciliation.json())
        self.assertEqual(repeated_reconciliation.json()['data']['status'], 'completed')
        self.assertEqual(
            reconciled.json()['data']['reference'],
            sent.json()['data']['reference'],
        )
        self.assertIsNone(
            IdempotencyRecord.objects.get(
                user=self.sender,
                operation='send_money',
                key='completed-before-cancel',
            ).cancelled_at
        )
        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('7.66'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('12.34'))
        self.assertEqual(Transaction.objects.count(), 1)

    def test_cancellation_status_is_scoped_to_authenticated_owner(self):
        self.sender_wallet.balance = Decimal('20.00')
        self.sender_wallet.save(update_fields=['balance'])
        sent = self.post_send('12.34', 'owner-scoped-cancel')
        self.assertEqual(sent.status_code, 201, sent.json())

        other = User.objects.create_user(
            phone_number='+263770000303',
            password='TestPass123!',
            full_name='Other Transfer User',
        )
        other_client = APIClient()
        other_client.force_authenticate(user=other)
        other_cancel = self.reconcile_send('owner-scoped-cancel', client=other_client)
        self.assertEqual(other_cancel.status_code, 200, other_cancel.json())
        self.assertEqual(other_cancel.json()['data']['status'], 'cancelled')

        owner_status = self.reconcile_send('owner-scoped-cancel')
        self.assertEqual(owner_status.status_code, 200, owner_status.json())
        self.assertEqual(owner_status.json()['data']['status'], 'completed')
        self.assertEqual(owner_status.json()['data']['reference'], sent.json()['data']['reference'])


class ProcessTransactionIntegrityTests(TestCase):
    def setUp(self):
        self.sender = User.objects.create_user(
            phone_number='+263770000101',
            password='TestPass123!',
            full_name='Personal Sender',
        )
        self.receiver = User.objects.create_user(
            phone_number='+263770000102',
            password='TestPass123!',
            full_name='Personal Receiver',
        )
        self.merchant_owner = User.objects.create_user(
            phone_number='+263770000103',
            password='TestPass123!',
            full_name='Merchant One Owner',
        )
        self.other_merchant_owner = User.objects.create_user(
            phone_number='+263770000104',
            password='TestPass123!',
            full_name='Merchant Two Owner',
        )
        self.merchant = Merchant.objects.create(
            user=self.merchant_owner,
            business_name='Merchant One',
        )
        self.other_merchant = Merchant.objects.create(
            user=self.other_merchant_owner,
            business_name='Merchant Two',
        )

        self.sender_wallet = self.personal_wallet(self.sender)
        self.sender_wallet.balance = Decimal('100.00')
        self.sender_wallet.save(update_fields=['balance'])

        self.receiver_wallet = self.personal_wallet(self.receiver)
        self.receiver_wallet.balance = Decimal('10.00')
        self.receiver_wallet.save(update_fields=['balance'])

        self.merchant_wallet = self.merchant_wallet_for(self.merchant)
        self.merchant_wallet.balance = Decimal('20.00')
        self.merchant_wallet.save(update_fields=['balance'])

        self.other_merchant_wallet = self.merchant_wallet_for(self.other_merchant)
        self.other_merchant_wallet.balance = Decimal('30.00')
        self.other_merchant_wallet.save(update_fields=['balance'])

    def personal_wallet(self, user):
        return Wallet.objects.get(
            user=user,
            currency='USD',
            wallet_type='PERSONAL',
        )

    def merchant_wallet_for(self, merchant):
        return Wallet.objects.get(
            user=merchant.user,
            currency='USD',
            wallet_type='MERCHANT',
        )

    def test_wallet_lock_helper_returns_rows_in_primary_key_order(self):
        wallets = lock_wallets_in_pk_order(
            Wallet.objects.filter(pk__in=[self.receiver_wallet.pk, self.sender_wallet.pk])
        )

        self.assertEqual(
            [wallet.pk for wallet in wallets],
            sorted([self.receiver_wallet.pk, self.sender_wallet.pk]),
        )

    def assert_rejected_without_balance_changes(
        self,
        *,
        sender_wallet,
        receiver_wallet,
        user,
        expected_message=None,
        **context,
    ):
        sender_balance = sender_wallet.balance
        receiver_balance = receiver_wallet.balance
        sender_total_received = sender_wallet.total_received
        receiver_total_received = receiver_wallet.total_received

        if expected_message is None:
            error_assertion = self.assertRaises(ValueError)
        else:
            error_assertion = self.assertRaisesMessage(ValueError, expected_message)
        with error_assertion:
            process_transaction(
                sender_wallet=sender_wallet,
                receiver_wallet=receiver_wallet,
                amount=Decimal('5.00'),
                transaction_type='MERCHANT_PAYMENT',
                user=user,
                **context,
            )

        sender_wallet.refresh_from_db()
        receiver_wallet.refresh_from_db()
        self.assertEqual(sender_wallet.balance, sender_balance)
        self.assertEqual(receiver_wallet.balance, receiver_balance)
        self.assertEqual(sender_wallet.total_received, sender_total_received)
        self.assertEqual(receiver_wallet.total_received, receiver_total_received)
        self.assertEqual(Transaction.objects.count(), 0)

    def test_personal_to_personal_derives_receiver_and_records_user_types(self):
        txn = process_transaction(
            sender_wallet=self.sender_wallet,
            receiver_wallet=self.receiver_wallet,
            amount=Decimal('5.00'),
            transaction_type='SEND',
            user=self.sender,
        )

        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('95.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('15.00'))
        self.assertEqual(txn.sender_user_id, self.sender.pk)
        self.assertEqual(txn.receiver_user_id, self.receiver.pk)
        self.assertEqual(txn.sender_type, 'USER')
        self.assertEqual(txn.receiver_type, 'USER')
        self.assertIsNone(txn.sender_merchant_id)
        self.assertIsNone(txn.receiver_merchant_id)
        self.assertEqual(txn.status, 'SUCCESS')

    def test_personal_to_merchant_derives_merchant_and_updates_total_received(self):
        txn = process_transaction(
            sender_wallet=self.sender_wallet,
            receiver_wallet=self.merchant_wallet,
            amount=Decimal('7.00'),
            transaction_type='MERCHANT_PAYMENT',
            user=self.sender,
        )

        self.sender_wallet.refresh_from_db()
        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('93.00'))
        self.assertEqual(self.merchant_wallet.balance, Decimal('27.00'))
        self.assertEqual(self.merchant_wallet.total_received, Decimal('7.00'))
        self.assertEqual(txn.sender_type, 'USER')
        self.assertEqual(txn.receiver_type, 'MERCHANT')
        self.assertIsNone(txn.sender_merchant_id)
        self.assertEqual(txn.receiver_merchant_id, self.merchant.pk)
        self.assertIsNone(txn.receiver_user_id)

    def test_personal_payment_to_paused_merchant_is_rejected(self):
        self.merchant.is_active = False
        self.merchant.save(update_fields=['is_active'])

        self.assert_rejected_without_balance_changes(
            sender_wallet=self.sender_wallet,
            receiver_wallet=self.merchant_wallet,
            user=self.sender,
            expected_message="currently paused",
        )

    def test_merchant_payment_to_paused_merchant_is_rejected(self):
        self.other_merchant.is_active = False
        self.other_merchant.save(update_fields=['is_active'])

        self.assert_rejected_without_balance_changes(
            sender_wallet=self.merchant_wallet,
            receiver_wallet=self.other_merchant_wallet,
            user=self.merchant_owner,
            expected_message="currently paused",
        )

    def test_merchant_to_personal_derives_sender_merchant_and_receiver_user(self):
        txn = process_transaction(
            sender_wallet=self.merchant_wallet,
            receiver_wallet=self.receiver_wallet,
            amount=Decimal('6.00'),
            transaction_type='MERCHANT_PAYMENT',
            user=self.merchant_owner,
        )

        self.merchant_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('14.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('16.00'))
        self.assertEqual(self.merchant_wallet.total_received, Decimal('0.00'))
        self.assertEqual(txn.sender_user_id, self.merchant_owner.pk)
        self.assertEqual(txn.receiver_user_id, self.receiver.pk)
        self.assertEqual(txn.sender_type, 'MERCHANT')
        self.assertEqual(txn.receiver_type, 'USER')
        self.assertEqual(txn.sender_merchant_id, self.merchant.pk)
        self.assertIsNone(txn.receiver_merchant_id)

    def test_merchant_withdraw_uses_ordered_shared_transaction_processing(self):
        personal_wallet = self.personal_wallet(self.merchant_owner)
        txn = merchant_withdraw(
            self.merchant_owner,
            Decimal('5.00'),
            currency='USD',
        )

        self.merchant_wallet.refresh_from_db()
        personal_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('15.00'))
        self.assertEqual(personal_wallet.balance, Decimal('5.00'))
        self.assertEqual(txn.transaction_type, 'MERCHANT_TRANSFER_TO_PERSONAL')
        self.assertEqual(txn.sender_wallet_id, self.merchant_wallet.pk)
        self.assertEqual(txn.receiver_wallet_id, personal_wallet.pk)
        self.assertEqual(txn.sender_merchant_id, self.merchant.pk)
        self.assertEqual(txn.status, 'SUCCESS')

    def test_merchant_sender_is_checked_without_optional_context(self):
        self.assert_rejected_without_balance_changes(
            sender_wallet=self.merchant_wallet,
            receiver_wallet=self.receiver_wallet,
            user=self.other_merchant_owner,
        )

    def test_merchant_receiver_relationship_is_checked_without_optional_context(self):
        malformed_wallet = Wallet.objects.create(
            user=self.receiver,
            merchant=self.merchant,
            currency='USD',
            wallet_type='MERCHANT',
            balance=Decimal('15.00'),
        )
        self.assert_rejected_without_balance_changes(
            sender_wallet=self.sender_wallet,
            receiver_wallet=malformed_wallet,
            user=self.sender,
        )

    def test_incorrect_merchant_context_is_rejected(self):
        with self.subTest(context='receiver'):
            self.assert_rejected_without_balance_changes(
                sender_wallet=self.sender_wallet,
                receiver_wallet=self.merchant_wallet,
                user=self.sender,
                receiver_merchant=self.other_merchant,
            )

        with self.subTest(context='sender'):
            self.assert_rejected_without_balance_changes(
                sender_wallet=self.merchant_wallet,
                receiver_wallet=self.receiver_wallet,
                user=self.merchant_owner,
                sender_merchant=self.other_merchant,
            )

    def test_incorrect_personal_receiver_is_rejected(self):
        self.assert_rejected_without_balance_changes(
            sender_wallet=self.sender_wallet,
            receiver_wallet=self.receiver_wallet,
            user=self.sender,
            receiver_user=self.other_merchant_owner,
        )

    def test_explicit_types_must_match_wallet_relationships(self):
        with self.assertRaisesMessage(ValueError, 'Sender type'):
            process_transaction(
                sender_wallet=self.merchant_wallet,
                receiver_wallet=self.receiver_wallet,
                amount=Decimal('5.00'),
                transaction_type='MERCHANT_PAYMENT',
                user=self.merchant_owner,
                sender_type='USER',
            )

        self.merchant_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('20.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('10.00'))
        self.assertEqual(Transaction.objects.count(), 0)

    def test_insufficient_balance_does_not_create_transaction_or_change_balances(self):
        self.sender_wallet.balance = Decimal('2.00')
        self.sender_wallet.save(update_fields=['balance'])

        with self.assertRaisesMessage(ValueError, 'Insufficient balance'):
            process_transaction(
                sender_wallet=self.sender_wallet,
                receiver_wallet=self.receiver_wallet,
                amount=Decimal('5.00'),
                transaction_type='SEND',
                user=self.sender,
            )

        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('2.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('10.00'))
        self.assertEqual(Transaction.objects.count(), 0)

    def test_non_positive_and_non_numeric_amounts_are_rejected_without_changes(self):
        for amount in (Decimal('0'), Decimal('NaN'), 'not-a-number'):
            with self.subTest(amount=amount):
                with self.assertRaises(ValueError):
                    process_transaction(
                        sender_wallet=self.sender_wallet,
                        receiver_wallet=self.receiver_wallet,
                        amount=amount,
                        transaction_type='SEND',
                        user=self.sender,
                    )

        self.sender_wallet.refresh_from_db()
        self.receiver_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('100.00'))
        self.assertEqual(self.receiver_wallet.balance, Decimal('10.00'))
        self.assertEqual(Transaction.objects.count(), 0)

    def test_invalid_wallet_types_are_rejected(self):
        for wallet in (self.sender_wallet, self.receiver_wallet):
            with self.subTest(wallet=wallet.pk):
                original_type = wallet.wallet_type
                wallet.wallet_type = 'INVALID'
                wallet.save(update_fields=['wallet_type'])
                try:
                    self.assert_rejected_without_balance_changes(
                        sender_wallet=self.sender_wallet,
                        receiver_wallet=self.receiver_wallet,
                        user=self.sender,
                    )
                finally:
                    wallet.wallet_type = original_type
                    wallet.save(update_fields=['wallet_type'])

    def test_same_wallet_is_rejected_without_balance_changes(self):
        with self.assertRaisesMessage(ValueError, 'same wallet'):
            process_transaction(
                sender_wallet=self.sender_wallet,
                receiver_wallet=self.sender_wallet,
                amount=Decimal('5.00'),
                transaction_type='SEND',
                user=self.sender,
                receiver_user=self.sender,
            )

        self.sender_wallet.refresh_from_db()
        self.assertEqual(self.sender_wallet.balance, Decimal('100.00'))
        self.assertEqual(Transaction.objects.count(), 0)
