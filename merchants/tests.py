from decimal import Decimal

from django.test import TestCase
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.models import User
from merchants.models import Merchant, LinkedAccount
from wallet.models import Wallet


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
        )

        token, _ = Token.objects.get_or_create(user=self.merchant_user)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token.key}')

    def test_merchant_scan_to_pay_creates_transaction(self):
        response = self.client.post(
            '/api/merchant/scan-to-pay/',
            {
                'receiver_phone': self.receiver_user.phone_number,
                'amount': '10.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertTrue(response.json()['success'])
        self.assertIn('reference', response.json()['data'])

        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('90.00'))

    def test_merchant_scan_to_pay_requires_transaction_pin(self):
        response = self.client.post(
            '/api/merchant/scan-to-pay/',
            {
                'receiver_phone': self.receiver_user.phone_number,
                'amount': '10.00',
                'currency': 'USD',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.json()['success'])

    def test_merchant_transfer_to_personal_creates_transaction(self):
        response = self.client.post(
            '/api/merchant/transfer-to-personal/',
            {
                'amount': '5.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertTrue(response.json()['success'])
        self.assertEqual(response.json()['data']['transaction']['transaction_type'], 'MERCHANT_TRANSFER_TO_PERSONAL')

        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('95.00'))

    def test_merchant_deposit_creates_transaction(self):
        response = self.client.post(
            '/api/merchant/deposit/',
            {
                'linked_account_id': self.linked_account.id,
                'amount': '20.00',
                'currency': 'USD',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertTrue(response.json()['success'])
        self.assertEqual(response.json()['data']['transaction']['transaction_type'], 'MERCHANT_DEPOSIT')

        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('120.00'))

    def test_merchant_withdraw_to_linked_account_creates_transaction(self):
        response = self.client.post(
            '/api/merchants/withdraw/',
            {
                'linked_account_id': self.linked_account.id,
                'amount': '3.00',
                'currency': 'USD',
                'transaction_pin': '1234',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201, response.json())
        self.assertTrue(response.json()['success'])
        self.assertEqual(response.json()['data']['transaction']['transaction_type'], 'MERCHANT_WITHDRAW')

        self.merchant_wallet.refresh_from_db()
        self.assertEqual(self.merchant_wallet.balance, Decimal('97.00'))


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
