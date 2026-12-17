import json
from decimal import Decimal
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.test import override_settings
from django.test import RequestFactory
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.models import User
from merchants.models import Merchant, LinkedAccount
from wallet.models import Wallet
from transactions.models import IdempotencyRecord, Transaction
from transactions.services import execute_idempotent, process_transaction, request_hash


@override_settings(DEBUG=True, ZIMPAY_ALLOW_DEPOSIT_WITHDRAWAL_SIMULATION=True)
class MerchantMoneyMovementTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.merchant_user = User.objects.create_user(
            phone_number='+263778000001',
            password='TestPass123!',
            full_name='Merchant Owner',
        )
        self.merchant_user.set_transaction_pin('1234')
        self.merchant = Merchant.objects.create(
            user=self.merchant_user,
            business_name='Test Merchant',
            category='OTHER',
        )
        self.receiver_user = User.objects.create_user(
            phone_number='+263778000002',
            password='TestPass123!',
            full_name='Receiver User',
        )

        self.merchant_wallet = Wallet.objects.get(
            user=self.merchant_user,
            currency='USD',
            wallet_type='MERCHANT',
        )
        self.merchant_wallet.balance = Decimal('100.00')
        self.merchant_wallet.save(update_fields=['balance'])

        self.linked_account = LinkedAccount.objects.create(
            user=self.merchant_user,
            provider='ECOCASH',
            account_name='My EcoCash',
            account_identifier='+263778000003',
            currency='USD',
            is_verified=True,
        )

        token, _ = Token.objects.get_or_create(user=self.merchant_user)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token.key}')

    def post_financial(self, path, payload, key):
        return self.client.post(
            path,
            payload,
            format='json',
            HTTP_IDEMPOTENCY_KEY=key,
        )

    def create_recipient_merchant(self, phone, business_name):
        user = User.objects.create_user(
            phone_number=phone,
            password='TestPass123!',
            full_name=f'{business_name} Owner',
        )
        merchant = Merchant.objects.create(user=user, business_name=business_name, category='OTHER')
        return user, merchant

    def test_merchant_scan_to_pay_creates_transaction(self):
        response = self.post_financial(
            '/api/merchant/scan-to-pay/',
            {
                'receiver_phone': self.receiver_user.phone_number,
                'amount': '10.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'scan-to-pay-1',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertTrue(response.json()['success'])
        self.assertIn('reference', response.json()['data'])

        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('90.00'))

    def test_merchant_scan_to_pay_accepts_merchant_id_and_is_idempotent(self):
        recipient_user, recipient_merchant = self.create_recipient_merchant(
            '+263778000004',
            'Supplier Business',
        )
        response = self.post_financial(
            '/api/merchant/scan-to-pay/',
            {
                'merchant_id': recipient_merchant.merchant_id,
                'amount': '10.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'merchant-to-merchant-1',
        )
        retry = self.post_financial(
            '/api/merchant/scan-to-pay/',
            {
                'merchant_id': recipient_merchant.merchant_id,
                'amount': '10.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'merchant-to-merchant-1',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertEqual(retry.status_code, 201, retry.json())
        txn = response.json()['data']['transaction']
        self.assertEqual(txn['sender_merchant_id'], self.merchant.merchant_id)
        self.assertEqual(txn['receiver_merchant_id'], recipient_merchant.merchant_id)
        self.assertEqual(txn['receiver_type'], 'MERCHANT')
        self.assertIsNone(txn['receiver_phone'])
        self.assertEqual(retry.json()['data']['reference'], response.json()['data']['reference'])

        self.merchant_wallet.refresh_from_db()
        recipient_wallet = Wallet.objects.get(
            user=recipient_user,
            currency='USD',
            wallet_type='MERCHANT',
        )
        self.assertEqual(self.merchant_wallet.balance, Decimal('90.00'))
        self.assertEqual(recipient_wallet.balance, Decimal('10.00'))

        recipient_token, _ = Token.objects.get_or_create(user=recipient_user)
        recipient_client = APIClient()
        recipient_client.credentials(HTTP_AUTHORIZATION=f'Bearer {recipient_token.key}')
        recipient_history = recipient_client.get('/api/merchants/transactions/')
        self.assertEqual(recipient_history.status_code, 200, recipient_history.json())
        received_transaction = recipient_history.json()['data']['transactions'][0]
        self.assertEqual(received_transaction['display_type'], 'Received')
        self.assertEqual(received_transaction['counterparty_name'], self.merchant.business_name)
        self.assertIsNone(received_transaction['sender_phone'])
        self.assertIsNone(received_transaction['receiver_phone'])

    def test_merchant_qr_payload_can_be_paid_by_another_merchant(self):
        _, recipient_merchant = self.create_recipient_merchant(
            '+263778000007',
            'QR Supplier',
        )
        response = self.post_financial(
            '/api/merchant/scan-to-pay/',
            {
                'qr_data': json.dumps({
                    'type': 'merchant',
                    'id': recipient_merchant.merchant_id,
                    'merchant_id': recipient_merchant.merchant_id,
                    'business_name': recipient_merchant.business_name,
                }),
                'amount': '3.50',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'merchant-qr-payment',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertEqual(
            response.json()['data']['transaction']['receiver_merchant_id'],
            recipient_merchant.merchant_id,
        )
    def test_merchant_cannot_pay_its_own_merchant_id(self):
        response = self.post_financial(
            '/api/merchant/scan-to-pay/',
            {
                'merchant_id': self.merchant.merchant_id,
                'amount': '10.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'merchant-self-payment',
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('own merchant account', response.json()['message'])
        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('100.00'))
        self.assertEqual(Transaction.objects.count(), 0)

    def test_paused_recipient_cannot_receive_but_paused_sender_can_pay(self):
        recipient_user, recipient_merchant = self.create_recipient_merchant(
            '+263778000005',
            'Paused Supplier',
        )
        recipient_merchant.is_active = False
        recipient_merchant.save(update_fields=['is_active'])
        paused_response = self.post_financial(
            '/api/merchant/scan-to-pay/',
            {
                'merchant_id': recipient_merchant.merchant_id,
                'amount': '10.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'paused-merchant-recipient',
        )
        self.assertEqual(paused_response.status_code, 400)
        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('100.00'))

        recipient_merchant.is_active = True
        recipient_merchant.save(update_fields=['is_active'])
        self.merchant.is_active = False
        self.merchant.save(update_fields=['is_active'])
        outgoing_response = self.post_financial(
            '/api/merchant/scan-to-pay/',
            {
                'merchant_id': recipient_merchant.merchant_id,
                'amount': '10.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'paused-merchant-sender',
        )
        self.assertEqual(outgoing_response.status_code, 201, outgoing_response.json())

    def test_merchant_history_is_scoped_paginated_and_filterable(self):
        for index in range(3):
            response = self.post_financial(
                '/api/merchant/scan-to-pay/',
                {
                    'receiver_phone': self.receiver_user.phone_number,
                    'amount': '1.00',
                    'currency': 'USD',
                    'transaction_pin': '1234',
                },
                f'merchant-history-{index}',
            )
            self.assertEqual(response.status_code, 201, response.json())

        response = self.client.get(
            '/api/merchants/transactions/',
            {'page': 1, 'limit': 2, 'direction': 'outgoing', 'status': 'SUCCESS', 'search': 'Receiver User'},
        )

        self.assertEqual(response.status_code, 200, response.json())
        history = response.json()['data']
        self.assertEqual(len(history['transactions']), 2)
        self.assertEqual(history['pagination']['total_count'], 3)
        self.assertEqual(history['pagination']['total_pages'], 2)
        self.assertTrue(all(txn['counterparty_name'] == 'Receiver User' for txn in history['transactions']))

        other_user, other_merchant = self.create_recipient_merchant(
            '+263778000006',
            'Other Merchant',
        )
        other_token, _ = Token.objects.get_or_create(user=other_user)
        other_client = APIClient()
        other_client.credentials(HTTP_AUTHORIZATION=f'Bearer {other_token.key}')
        other_history = other_client.get('/api/merchants/transactions/')
        self.assertEqual(other_history.status_code, 200, other_history.json())
        self.assertEqual(other_history.json()['data']['pagination']['total_count'], 0)

    def test_merchant_summary_reports_cumulative_and_monthly_totals_per_currency(self):
        personal_wallets = {
            currency: Wallet.objects.get(
                user=self.receiver_user,
                currency=currency,
                wallet_type='PERSONAL',
            )
            for currency in ('USD', 'ZWL')
        }
        for wallet in personal_wallets.values():
            wallet.balance = Decimal('100.00')
            wallet.save(update_fields=['balance'])

        prior_month_transaction = process_transaction(
            sender_wallet=personal_wallets['USD'],
            receiver_wallet=self.merchant_wallet,
            amount=Decimal('5.00'),
            transaction_type='MERCHANT_PAYMENT',
            user=self.receiver_user,
        )
        Transaction.objects.filter(pk=prior_month_transaction.pk).update(
            created_at=timezone.now() - timedelta(days=40)
        )
        process_transaction(
            sender_wallet=personal_wallets['USD'],
            receiver_wallet=self.merchant_wallet,
            amount=Decimal('10.00'),
            transaction_type='MERCHANT_PAYMENT',
            user=self.receiver_user,
        )
        zwl_merchant_wallet = Wallet.objects.get(
            user=self.merchant_user,
            currency='ZWL',
            wallet_type='MERCHANT',
        )
        process_transaction(
            sender_wallet=personal_wallets['ZWL'],
            receiver_wallet=zwl_merchant_wallet,
            amount=Decimal('25.00'),
            transaction_type='MERCHANT_PAYMENT',
            user=self.receiver_user,
        )

        response = self.client.get('/api/merchants/summary/')
        self.assertEqual(response.status_code, 200, response.json())
        summary = response.json()['data']
        self.assertEqual(summary['total_received_by_currency'], {'USD': '15.00', 'ZWL': '25.00'})
        self.assertEqual(summary['monthly_received_by_currency'], {'USD': '10.00', 'ZWL': '25.00'})
        self.assertEqual(summary['number_of_payments'], 3)

    def test_merchant_lookup_does_not_expose_wallet_balances_or_revenue(self):
        response = self.client.get(
            '/api/merchants/lookup/',
            {'merchant_id': self.merchant.merchant_id},
        )

        self.assertEqual(response.status_code, 200, response.json())
        merchant_data = response.json()['data']['merchant']
        self.assertEqual(
            set(merchant_data),
            {'merchant_id', 'business_name', 'is_active'},
        )

    def test_merchant_scan_to_pay_requires_transaction_pin(self):
        response = self.client.post(
            '/api/merchant/scan-to-pay/',
            {
                'receiver_phone': self.receiver_user.phone_number,
                'amount': '10.00',
                'currency': 'USD',
            },
            format='json',
            HTTP_IDEMPOTENCY_KEY='scan-to-pay-missing-pin',
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.json()['success'])

    def test_merchant_transfer_to_personal_creates_transaction(self):
        response = self.post_financial(
            '/api/merchant/transfer-to-personal/',
            {
                'amount': '5.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'merchant-transfer-1',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertTrue(response.json()['success'])
        self.assertEqual(response.json()['data']['transaction']['transaction_type'], 'MERCHANT_TRANSFER_TO_PERSONAL')

        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('95.00'))

    def test_merchant_deposit_creates_transaction(self):
        response = self.post_financial(
            '/api/merchant/deposit/',
            {
                'linked_account_id': self.linked_account.id,
                'amount': '20.00',
                'currency': 'USD',
            },
            'merchant-deposit-1',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertTrue(response.json()['success'])
        self.assertEqual(response.json()['data']['transaction']['transaction_type'], 'MERCHANT_DEPOSIT')
        self.assertTrue(response.json()['data']['transaction']['simulation'])
        self.assertFalse(response.json()['data']['transaction']['external_funds_moved'])

        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('120.00'))

    def test_merchant_withdraw_to_linked_account_creates_transaction(self):
        response = self.post_financial(
            '/api/merchants/withdraw/',
            {
                'linked_account_id': self.linked_account.id,
                'amount': '3.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'merchant-withdraw-1',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertTrue(response.json()['success'])
        self.assertEqual(response.json()['data']['transaction']['transaction_type'], 'MERCHANT_WITHDRAW')
        self.assertTrue(response.json()['data']['transaction']['simulation'])
        self.assertFalse(response.json()['data']['transaction']['external_funds_moved'])

        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('97.00'))

    def test_merchant_payment_idempotency_reuses_successful_result(self):
        payer = User.objects.create_user(
            phone_number='+263778000005',
            password='TestPass123!',
            full_name='Idempotent Payer',
        )
        payer.set_transaction_pin('1234')
        payer_wallet = Wallet.objects.get(
            user=payer,
            currency='USD',
            wallet_type='PERSONAL',
        )
        payer_wallet.balance = Decimal('50.00')
        payer_wallet.save(update_fields=['balance'])

        token, _ = Token.objects.get_or_create(user=payer)
        client = APIClient()
        client.credentials(
            HTTP_AUTHORIZATION=f'Bearer {token.key}',
            HTTP_IDEMPOTENCY_KEY='payment-key-1',
        )
        payload = {
            'merchant_id': self.merchant.merchant_id,
            'amount': '10.00',
            'currency': 'USD',
            'transaction_pin': '1234',
        }

        first = client.post(
            '/api/payments/merchant/',
            payload,
            format='json',
            HTTP_IDEMPOTENCY_KEY='payment-key-1',
        )
        second = client.post(
            '/api/payments/merchant/',
            payload,
            format='json',
            HTTP_IDEMPOTENCY_KEY='payment-key-1',
        )

        self.assertEqual(first.status_code, 201, first.json())
        self.assertEqual(second.status_code, 201, second.json())
        self.assertEqual(
            first.json()['data']['reference'],
            second.json()['data']['reference'],
        )
        conflict = client.post(
            '/api/payments/merchant/',
            {**payload, 'amount': '11.00'},
            format='json',
            HTTP_IDEMPOTENCY_KEY='payment-key-1',
        )
        self.assertEqual(conflict.status_code, 409, conflict.json())
        payer_wallet.refresh_from_db()
        self.assertEqual(payer_wallet.balance, Decimal('40.00'))

        other_payer = User.objects.create_user(
            phone_number='+263778000006',
            password='TestPass123!',
            full_name='Other Payer',
        )
        other_payer.set_transaction_pin('1234')
        other_wallet = Wallet.objects.get(
            user=other_payer,
            currency='USD',
            wallet_type='PERSONAL',
        )
        other_wallet.balance = Decimal('20.00')
        other_wallet.save(update_fields=['balance'])
        other_token, _ = Token.objects.get_or_create(user=other_payer)
        other_client = APIClient()
        other_client.credentials(HTTP_AUTHORIZATION=f'Bearer {other_token.key}')
        other_response = other_client.post(
            '/api/payments/merchant/',
            payload,
            format='json',
            HTTP_IDEMPOTENCY_KEY='payment-key-1',
        )
        self.assertEqual(other_response.status_code, 201, other_response.json())
        self.assertNotEqual(
            first.json()['data']['reference'],
            other_response.json()['data']['reference'],
        )
        other_wallet.refresh_from_db()
        self.assertEqual(other_wallet.balance, Decimal('10.00'))

    def test_all_money_moving_endpoints_reject_missing_idempotency_key(self):
        requests = (
            ('/api/send/', {
                'receiver_phone': self.receiver_user.phone_number,
                'amount': '1.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            }),
            ('/api/deposit/', {
                'linked_account_id': self.linked_account.id,
                'amount': '1.00',
                'currency': 'USD',
            }),
            ('/api/withdraw/', {
                'linked_account_id': self.linked_account.id,
                'amount': '1.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            }),
            ('/api/payments/merchant/', {
                'merchant_id': self.merchant.merchant_id,
                'amount': '1.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            }),
            ('/api/merchant/scan-to-pay/', {
                'receiver_phone': self.receiver_user.phone_number,
                'amount': '1.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            }),
            ('/api/merchant/deposit/', {
                'linked_account_id': self.linked_account.id,
                'amount': '1.00',
                'currency': 'USD',
            }),
            ('/api/merchants/withdraw/', {
                'linked_account_id': self.linked_account.id,
                'amount': '1.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            }),
            ('/api/merchants/withdraw/', {
                'amount': '1.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            }),
            ('/api/merchant/transfer-to-personal/', {
                'amount': '1.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            }),
        )

        for path, payload in requests:
            with self.subTest(path=path):
                response = self.client.post(path, payload, format='json')
                self.assertEqual(response.status_code, 400, response.json())
                self.assertIn('Idempotency-Key', response.json()['message'])

        self.assertEqual(IdempotencyRecord.objects.count(), 0)
        self.assertEqual(Transaction.objects.count(), 0)

    def test_failed_financial_operation_rolls_back_idempotency_record(self):
        response = self.post_financial(
            '/api/send/',
            {
                'receiver_phone': self.receiver_user.phone_number,
                'amount': '1.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            'failed-send-1',
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(
            IdempotencyRecord.objects.filter(
                user=self.merchant_user,
                operation='send_money',
                key='failed-send-1',
            ).exists()
        )

    def test_idempotency_unique_conflict_uses_savepoint_and_returns_existing_transaction(self):
        sender_wallet = Wallet.objects.get(
            user=self.merchant_user,
            currency='USD',
            wallet_type='PERSONAL',
        )
        receiver_wallet = Wallet.objects.get(
            user=self.receiver_user,
            currency='USD',
            wallet_type='PERSONAL',
        )
        txn = Transaction.objects.create(
            user=self.merchant_user,
            sender_user=self.merchant_user,
            receiver_user=self.receiver_user,
            sender_wallet=sender_wallet,
            receiver_wallet=receiver_wallet,
            amount=Decimal('1.00'),
            currency='USD',
            transaction_type='SEND',
            status='SUCCESS',
            reference='TXN-SAVEPOINT-TEST',
        )
        payload = {'amount': '1.00', 'currency': 'USD'}
        record = IdempotencyRecord.objects.create(
            user=self.merchant_user,
            operation='savepoint-test',
            key='savepoint-key',
            request_hash=request_hash('savepoint-test', payload),
            transaction=txn,
        )
        request = RequestFactory().post(
            '/test/',
            HTTP_IDEMPOTENCY_KEY='savepoint-key',
        )
        request.user = self.merchant_user

        locked_queryset = IdempotencyRecord.objects.select_for_update()
        with patch.object(
            IdempotencyRecord.objects,
            'select_for_update',
            return_value=locked_queryset,
        ):
            with patch.object(
                locked_queryset,
                'get',
                side_effect=[IdempotencyRecord.DoesNotExist, record],
            ):
                result = execute_idempotent(
                    request=request,
                    operation='savepoint-test',
                    payload=payload,
                    function=lambda: self.fail('Duplicate request must not execute again'),
                )

        self.assertEqual(result.pk, txn.pk)
        self.assertTrue(
            IdempotencyRecord.objects.filter(
                user=self.merchant_user,
                operation='savepoint-test',
                key='savepoint-key',
            ).exists()
        )

    def test_paused_merchant_rejects_payment_without_debit(self):
        payer = User.objects.create_user(
            phone_number='+263778000004',
            password='TestPass123!',
            full_name='Payer User',
        )
        payer.set_transaction_pin('1234')
        payer_wallet = Wallet.objects.get(
            user=payer,
            currency='USD',
            wallet_type='PERSONAL',
        )
        payer_wallet.balance = Decimal('50.00')
        payer_wallet.save(update_fields=['balance'])

        token, _ = Token.objects.get_or_create(user=payer)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {token.key}')

        self.merchant.is_active = False
        self.merchant.save(update_fields=['is_active'])

        response = client.post(
            '/api/payments/merchant/',
            {
                'merchant_id': self.merchant.merchant_id,
                'amount': '10.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            format='json',
            HTTP_IDEMPOTENCY_KEY='paused-merchant-payment',
        )

        self.assertEqual(response.status_code, 400)
        payer_wallet.refresh_from_db()
        self.assertEqual(payer_wallet.balance, Decimal('50.00'))
        self.assertFalse(
            Transaction.objects.filter(
                sender_wallet=payer_wallet,
                transaction_type='MERCHANT_PAYMENT',
                status='SUCCESS',
            ).exists()
        )


class MerchantSettingsTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            phone_number='+263778000011',
            password='TestPass123!',
            full_name='Settings Owner',
        )
        token, _ = Token.objects.get_or_create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token.key}')

    def test_merchant_registration_initializes_settings_and_status(self):
        create_response = self.client.post(
            '/api/merchants/create/',
            {'business_name': 'Fresh Business', 'category': 'RETAIL'},
            format='json',
        )
        self.assertEqual(create_response.status_code, 201, create_response.json())

        merchant = Merchant.objects.get(user=self.user)
        self.assertTrue(merchant.is_active)

        settings_response = self.client.get('/api/merchant/settings/')
        self.assertEqual(settings_response.status_code, 200, settings_response.json())
        data = settings_response.json()['data']
        self.assertEqual(data['merchant_id'], merchant.merchant_id)
        self.assertEqual(data['business_name'], 'Fresh Business')
        self.assertTrue(data['is_active'])
        self.assertTrue(data['qr_code'].startswith('data:image/png;base64,'))

    def test_merchant_settings_can_be_saved_and_payments_paused(self):
        merchant = Merchant.objects.create(
            user=self.user,
            business_name='Before Name',
            category='OTHER',
        )

        response = self.client.patch(
            '/api/merchant/settings/',
            {'business_name': 'After Name', 'is_active': False},
            format='json',
        )
        self.assertEqual(response.status_code, 200, response.json())
        self.assertFalse(response.json()['data']['is_active'])

        merchant.refresh_from_db()
        self.assertEqual(merchant.business_name, 'After Name')
        self.assertFalse(merchant.is_active)
