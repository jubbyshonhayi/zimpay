import json
import logging
import math
from decimal import Decimal

from django.db.models import Q, Sum
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from django.utils import timezone
from django.utils.dateparse import parse_date
from .models import LinkedAccount, Merchant
from .serializers import (
    LinkedAccountSerializer,
    LinkedAccountCreateSerializer,
    MerchantSerializer,
    MerchantCreateSerializer,
    MerchantPaymentSerializer,
    MerchantUpdateSerializer,
    MerchantQRSerializer,
    MerchantWithdrawSerializer,
    MerchantTransferToPersonalSerializer,
    MerchantDepositSerializer,
    MerchantScanSerializer,
)
from transactions.models import Transaction
from transactions.serializers import TransactionSerializer
from transactions.services import (
    execute_idempotent,
    IdempotencyConflict,
    IdempotencyKeyRequired,
    InvalidIdempotencyKey,
    ExternalProviderUnavailable,
    validate_idempotency_key,
)
from core.responses import (
    success_response,
    error_response,
    created_response,
    validation_error_response,
    not_found_response,
)

logger = logging.getLogger('zim_pay.merchants')


def idempotency_key_error_response(request):
    try:
        validate_idempotency_key(request)
    except (IdempotencyKeyRequired, InvalidIdempotencyKey) as exc:
        return error_response(
            message=str(exc),
            status=status.HTTP_400_BAD_REQUEST,
            code='INVALID_IDEMPOTENCY_KEY',
        )
    return None


class LinkedAccountListView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    List all linked accounts for authenticated user.
    
    Returns:
    {
        "success": true,
        "message": "Linked accounts retrieved",
        "data": {
            "linked_accounts": [
                {
                    "id": 1,
                    "provider": "ECOCASH",
                    "account_name": "My EcoCash",
                    "currency": "USD",
                    "is_verified": false
                }
            ],
            "total": 1
        }
    }
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        accounts = LinkedAccount.objects.filter(user=request.user).order_by('-created_at')
        serializer = LinkedAccountSerializer(accounts, many=True)
        return success_response(
            {
                'linked_accounts': serializer.data,
                'total': accounts.count()
            },
            message="Linked accounts retrieved"
        )


class LinkedAccountCreateView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Create a new linked account (link external provider).
    
    Request body:
    {
        "provider": "ECOCASH",
        "account_name": "My EcoCash Account",
        "account_identifier": "+263712345678",
        "currency": "USD"
    }
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = LinkedAccountCreateSerializer(
            data=request.data,
            context={'request': request}
        )
        
        if serializer.is_valid():
            account = serializer.save()
            return created_response(
                LinkedAccountSerializer(account).data,
                message="Linked account created successfully"
            )
        
        return validation_error_response(serializer.errors)


class LinkedAccountDetailView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """Get details of a specific linked account"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, account_id):
        try:
            account = LinkedAccount.objects.get(id=account_id, user=request.user)
            serializer = LinkedAccountSerializer(account)
            return success_response(
                serializer.data,
                message="Linked account retrieved"
            )
        except LinkedAccount.DoesNotExist:
            return not_found_response("Linked account")


class LinkedAccountUpdateView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Update linked account details (name only).
    
    Request body:
    {
        "account_name": "Updated Account Name"
    }
    """
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, account_id):
        try:
            account = LinkedAccount.objects.get(id=account_id, user=request.user)
        except LinkedAccount.DoesNotExist:
            return not_found_response("Linked account")

        # Only allow updating account_name
        if 'account_name' in request.data:
            account_name = request.data.get('account_name', '').strip()
            if not account_name:
                return error_response("Account name cannot be empty")
            account.account_name = account_name
            account.save()
        
        serializer = LinkedAccountSerializer(account)
        return success_response(
            serializer.data,
            message="Linked account updated successfully"
        )


class LinkedAccountDeleteView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """Delete (unlink) a linked account"""
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, account_id):
        try:
            account = LinkedAccount.objects.get(id=account_id, user=request.user)
            account.delete()
            return success_response(
                message="Linked account deleted successfully"
            )
        except LinkedAccount.DoesNotExist:
            return not_found_response("Linked account")


class LinkedAccountsByProviderView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """Get linked accounts filtered by provider"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, provider):
        """
        Get accounts for a specific provider.
        
        URL: /api/linked-accounts/provider/{PROVIDER}/
        Example: /api/linked-accounts/provider/ECOCASH/
        """
        valid_providers = ['ECOCASH', 'BANK', 'ONEMONEY']
        
        if provider.upper() not in valid_providers:
            return error_response(
                f"Invalid provider. Must be one of: {', '.join(valid_providers)}",
                status=status.HTTP_400_BAD_REQUEST
            )
        
        accounts = LinkedAccount.objects.filter(
            user=request.user,
            provider=provider.upper()
        ).order_by('-created_at')
        
        serializer = LinkedAccountSerializer(accounts, many=True)
        return success_response(
            {
                'provider': provider.upper(),
                'linked_accounts': serializer.data,
                'total': accounts.count()
            },
            message=f"{provider} accounts retrieved"
        )


# ============ MERCHANT VIEWS ============

class MerchantCreateView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Create a merchant profile for the authenticated user.
    
    Only one merchant profile per user is allowed.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        # Check if user already has a merchant profile
        if Merchant.objects.filter(user=request.user).exists():
            return error_response(
                "You already have a merchant profile",
                status=status.HTTP_400_BAD_REQUEST
            )

        serializer = MerchantCreateSerializer(
            data=request.data,
            context={'request': request}
        )

        if serializer.is_valid():
            merchant = serializer.save()
            return created_response(
                MerchantSerializer(merchant).data,
                message="Merchant profile created successfully"
            )

        return validation_error_response(serializer.errors)


class MerchantDetailView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get or update merchant details for the authenticated user.
    
    GET: Returns merchant profile if user is a merchant.
    PATCH: Updates merchant profile (business_name, is_active).
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
            serializer = MerchantSerializer(merchant)
            return success_response(
                serializer.data,
                message="Merchant profile retrieved"
            )
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

    def patch(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

        serializer = MerchantUpdateSerializer(
            merchant,
            data=request.data,
            partial=True,
            context={'request': request}
        )

        if serializer.is_valid():
            merchant = serializer.save()
            return success_response(
                MerchantSerializer(merchant).data,
                message="Merchant profile updated successfully"
            )

        return validation_error_response(serializer.errors)


class MerchantLookupView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Lookup a merchant by merchant_id for payment confirmation.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        merchant_id = request.query_params.get('merchant_id')
        if not merchant_id:
            return error_response('Merchant ID is required.', field='recipient', status=status.HTTP_400_BAD_REQUEST, code='INVALID_RECIPIENT')

        try:
            merchant = Merchant.objects.get(merchant_id=merchant_id)
        except Merchant.DoesNotExist:
            return error_response('Recipient not found', field='recipient', status=status.HTTP_404_NOT_FOUND, code='INVALID_RECIPIENT')

        return success_response(
            {
                'merchant': {
                    'merchant_id': merchant.merchant_id,
                    'business_name': merchant.business_name,
                    'is_active': merchant.is_active,
                }
            },
            message='Merchant found'
        )


class MerchantPaymentView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Process payment to a merchant.
    
    Accepts merchant_id or qr_data, amount, and currency.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        key_error = idempotency_key_error_response(request)
        if key_error:
            return key_error
        serializer = MerchantPaymentSerializer(data=request.data)

        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        data = serializer.validated_data
        amount = data['amount']
        currency = data['currency']
        transaction_pin = data['transaction_pin']

        is_valid_pin, pin_message = request.user.verify_transaction_pin(transaction_pin)
        if not is_valid_pin:
            return error_response(pin_message, status=status.HTTP_400_BAD_REQUEST, code='INVALID_PIN')

        # Determine merchant from merchant_id or QR
        merchant = None
        if data.get('merchant_id'):
            try:
                merchant = Merchant.objects.get(
                    merchant_id=data['merchant_id']
                )
            except Merchant.DoesNotExist:
                return error_response(
                    message='Recipient not found',
                    field='recipient',
                    status=status.HTTP_404_NOT_FOUND,
                    code='INVALID_RECIPIENT'
                )
        elif data.get('qr_data'):
            qr_payload = data['qr_data']
            qr_merchant_id = qr_payload.get('id') or qr_payload.get('merchant_id')
            try:
                merchant = Merchant.objects.get(
                    merchant_id=qr_merchant_id
                )
            except Merchant.DoesNotExist:
                return error_response(
                    message='Recipient not found',
                    field='recipient',
                    status=status.HTTP_404_NOT_FOUND,
                    code='INVALID_RECIPIENT'
                )

        if not merchant:
            return error_response(
                message='Recipient not found',
                field='recipient',
                status=status.HTTP_404_NOT_FOUND,
                code='INVALID_RECIPIENT'
            )

        try:
            from transactions.services import pay_merchant
            payload = {
                'merchant_id': merchant.merchant_id,
                'amount': str(amount),
                'currency': currency,
            }
            txn = execute_idempotent(
                request=request,
                operation='pay_merchant',
                payload=payload,
                function=lambda: pay_merchant(request.user, merchant, amount, currency),
            )
            return created_response(
                {
                    'reference': txn.reference,
                    'transaction': TransactionSerializer(txn, context={'request': request}).data
                },
                message="Payment successful"
            )
        except (IdempotencyKeyRequired, InvalidIdempotencyKey) as e:
            return error_response(message=str(e), status=status.HTTP_400_BAD_REQUEST, code='INVALID_IDEMPOTENCY_KEY')
        except IdempotencyConflict as e:
            return error_response(message=str(e), status=status.HTTP_409_CONFLICT, code='IDEMPOTENCY_CONFLICT')
        except ValueError as e:
            message = str(e)
            logger.warning('Merchant payment failed: %s', message, extra={'user_id': request.user.id})
            if 'Insufficient' in message:
                return error_response(message=message, field='amount', code='TRANSACTION_FAILED')
            if 'yourself' in message.lower():
                return error_response(message=message, field='recipient', code='INVALID_RECIPIENT')
            return error_response(message=message, code='TRANSACTION_FAILED')
        except Exception as e:
            logger.error('Merchant payment error: %s', str(e), exc_info=True, extra={'user_id': request.user.id})
            return error_response(
                message="Unable to complete payment",
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class MerchantWithdrawView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Withdraw funds from a merchant wallet to a linked account.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        key_error = idempotency_key_error_response(request)
        if key_error:
            return key_error
        serializer = MerchantWithdrawSerializer(data=request.data)

        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        amount = serializer.validated_data['amount']
        currency = serializer.validated_data['currency']
        linked_account_id = serializer.validated_data.get('linked_account_id')
        transaction_pin = serializer.validated_data['transaction_pin']

        is_valid_pin, pin_message = request.user.verify_transaction_pin(transaction_pin)
        if not is_valid_pin:
            return error_response(pin_message, status=status.HTTP_400_BAD_REQUEST, code='INVALID_PIN')

        try:
            if linked_account_id:
                from transactions.services import merchant_withdraw_to_linked_account
                payload = {
                    'linked_account_id': linked_account_id,
                    'amount': str(amount),
                    'currency': currency,
                }
                txn = execute_idempotent(
                    request=request,
                    operation='merchant_withdraw',
                    payload=payload,
                    function=lambda: merchant_withdraw_to_linked_account(request.user, amount, currency, linked_account_id),
                )
            else:
                from transactions.services import merchant_withdraw
                payload = {'amount': str(amount), 'currency': currency}
                txn = execute_idempotent(
                    request=request,
                    operation='merchant_transfer_to_personal',
                    payload=payload,
                    function=lambda: merchant_withdraw(request.user, amount, currency),
                )
            return created_response(
                {
                    'reference': txn.reference,
                    'transaction': TransactionSerializer(txn, context={'request': request}).data
                },
                message="Withdrawal successful"
            )
        except (IdempotencyKeyRequired, InvalidIdempotencyKey) as e:
            return error_response(message=str(e), status=status.HTTP_400_BAD_REQUEST, code='INVALID_IDEMPOTENCY_KEY')
        except IdempotencyConflict as e:
            return error_response(message=str(e), status=status.HTTP_409_CONFLICT, code='IDEMPOTENCY_CONFLICT')
        except ExternalProviderUnavailable as e:
            return error_response(message=str(e), status=status.HTTP_503_SERVICE_UNAVAILABLE, code='EXTERNAL_PROVIDER_UNAVAILABLE')
        except ValueError as e:
            logger.warning('Merchant withdraw failed: %s', str(e), extra={'user_id': request.user.id})
            return error_response(message=str(e), code='TRANSACTION_FAILED')
        except Exception as e:
            logger.error('Merchant withdraw error: %s', str(e), exc_info=True, extra={'user_id': request.user.id})
            return error_response(
                message="Unable to complete withdrawal",
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )



class MerchantTransferToPersonalView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Transfer funds from merchant wallet to merchant owner's personal wallet.
    Alias of withdraw/transfer-to-personal.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        key_error = idempotency_key_error_response(request)
        if key_error:
            return key_error
        serializer = MerchantTransferToPersonalSerializer(data=request.data)

        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        amount = serializer.validated_data['amount']
        currency = serializer.validated_data['currency']
        transaction_pin = serializer.validated_data['transaction_pin']

        is_valid_pin, pin_message = request.user.verify_transaction_pin(transaction_pin)
        if not is_valid_pin:
            return error_response(pin_message, status=status.HTTP_400_BAD_REQUEST, code='INVALID_PIN')

        try:
            from transactions.services import merchant_withdraw
            payload = {'amount': str(amount), 'currency': currency}
            txn = execute_idempotent(
                request=request,
                operation='merchant_transfer_to_personal',
                payload=payload,
                function=lambda: merchant_withdraw(request.user, amount, currency),
            )
            return created_response(
                {
                    'reference': txn.reference,
                    'transaction': TransactionSerializer(txn, context={'request': request}).data
                },
                message="Transfer successful"
            )
        except (IdempotencyKeyRequired, InvalidIdempotencyKey) as e:
            return error_response(message=str(e), status=status.HTTP_400_BAD_REQUEST, code='INVALID_IDEMPOTENCY_KEY')
        except IdempotencyConflict as e:
            return error_response(message=str(e), status=status.HTTP_409_CONFLICT, code='IDEMPOTENCY_CONFLICT')
        except ValueError as e:
            logger.warning('Merchant transfer failed: %s', str(e), extra={'user_id': request.user.id})
            return error_response(message=str(e), code='TRANSACTION_FAILED')
        except Exception as e:
            logger.error('Merchant transfer error: %s', str(e), exc_info=True, extra={'user_id': request.user.id})
            return error_response(
                message="Unable to complete transfer",
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class MerchantDepositView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Deposit (fund) a merchant wallet.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        key_error = idempotency_key_error_response(request)
        if key_error:
            return key_error
        serializer = MerchantDepositSerializer(data=request.data)
        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        amount = serializer.validated_data['amount']
        currency = serializer.validated_data['currency']
        linked_account_id = serializer.validated_data['linked_account_id']

        try:
            from transactions.services import merchant_deposit
            payload = {
                'linked_account_id': linked_account_id,
                'amount': str(amount),
                'currency': currency,
            }
            txn = execute_idempotent(
                request=request,
                operation='merchant_deposit',
                payload=payload,
                function=lambda: merchant_deposit(request.user, amount, currency, linked_account_id),
            )
            return created_response(
                {
                    'reference': txn.reference,
                    'transaction': TransactionSerializer(txn, context={'request': request}).data
                },
                message="Deposit successful"
            )
        except (IdempotencyKeyRequired, InvalidIdempotencyKey) as e:
            return error_response(message=str(e), status=status.HTTP_400_BAD_REQUEST, code='INVALID_IDEMPOTENCY_KEY')
        except IdempotencyConflict as e:
            return error_response(message=str(e), status=status.HTTP_409_CONFLICT, code='IDEMPOTENCY_CONFLICT')
        except ExternalProviderUnavailable as e:
            return error_response(message=str(e), status=status.HTTP_503_SERVICE_UNAVAILABLE, code='EXTERNAL_PROVIDER_UNAVAILABLE')
        except ValueError as e:
            logger.warning('Merchant deposit failed: %s', str(e), extra={'user_id': request.user.id})
            return error_response(message=str(e), code='TRANSACTION_FAILED')
        except Exception as e:
            logger.error('Merchant deposit error: %s', str(e), exc_info=True, extra={'user_id': request.user.id})
            return error_response(
                message="Unable to complete deposit",
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class MerchantScanToPayView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Merchant scans a user/merchant QR or identifies a merchant by ID to pay from its wallet.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        key_error = idempotency_key_error_response(request)
        if key_error:
            return key_error
        serializer = MerchantScanSerializer(data=request.data)
        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        data = serializer.validated_data
        amount = data['amount']
        currency = data['currency']
        transaction_pin = data['transaction_pin']

        is_valid_pin, pin_message = request.user.verify_transaction_pin(transaction_pin)
        if not is_valid_pin:
            return error_response(pin_message, status=status.HTTP_400_BAD_REQUEST, code='INVALID_PIN')

        recipient = None
        recipient_merchant_id = data.get('merchant_id')
        receiver_phone = data.get('receiver_phone')
        qr_payload = data.get('qr_data')

        if qr_payload:
            if qr_payload['type'].upper() == 'MERCHANT':
                recipient_merchant_id = qr_payload.get('id') or qr_payload.get('merchant_id')
            else:
                receiver_phone = qr_payload.get('phone_number') or qr_payload.get('phone')
                receiver_id = qr_payload.get('user_id') or qr_payload.get('id')

        if recipient_merchant_id:
            try:
                recipient = Merchant.objects.get(merchant_id=recipient_merchant_id)
            except Merchant.DoesNotExist:
                return not_found_response('Merchant recipient')
        else:
            from accounts.models import User

            try:
                if receiver_phone:
                    recipient = User.objects.get(phone_number=receiver_phone)
                elif receiver_id:
                    recipient = User.objects.get(pk=receiver_id)
            except (User.DoesNotExist, TypeError, ValueError):
                return not_found_response('Recipient')

        if recipient is None:
            return not_found_response('Recipient')

        try:
            from transactions.services import merchant_scan_to_pay
            payload = {
                'recipient_id': recipient.merchant_id if isinstance(recipient, Merchant) else recipient.id,
                'recipient_type': 'MERCHANT' if isinstance(recipient, Merchant) else 'USER',
                'amount': str(amount),
                'currency': currency,
            }
            txn = execute_idempotent(
                request=request,
                operation='merchant_scan_to_pay',
                payload=payload,
                function=lambda: merchant_scan_to_pay(request.user, recipient, amount, currency),
            )
            return created_response(
                {
                    'reference': txn.reference,
                    'transaction': TransactionSerializer(txn, context={'request': request}).data
                },
                message="Payment successful"
            )
        except (IdempotencyKeyRequired, InvalidIdempotencyKey) as e:
            return error_response(message=str(e), status=status.HTTP_400_BAD_REQUEST, code='INVALID_IDEMPOTENCY_KEY')
        except IdempotencyConflict as e:
            return error_response(message=str(e), status=status.HTTP_409_CONFLICT, code='IDEMPOTENCY_CONFLICT')
        except ValueError as e:
            logger.warning('Merchant scan payment failed: %s', str(e), extra={'user_id': request.user.id})
            return error_response(message=str(e), code='TRANSACTION_FAILED')
        except Exception as e:
            logger.error('Merchant scan payment error: %s', str(e), exc_info=True, extra={'user_id': request.user.id})
            return error_response(
                message="Unable to complete payment",
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class MerchantTransactionsView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get merchant transaction history for the authenticated merchant user.
    
    Returns only transactions linked to the authenticated merchant's wallets/profile.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

        transactions = Transaction.objects.filter(
            Q(receiver_merchant=merchant) |
            Q(sender_merchant=merchant)
        ).select_related(
            'sender_user',
            'receiver_user',
            'sender_wallet',
            'receiver_wallet',
            'sender_merchant',
            'receiver_merchant',
        ).order_by('-created_at', '-id')

        try:
            page = int(request.query_params.get('page', 1))
            limit = int(request.query_params.get('limit', 20))
        except (TypeError, ValueError):
            return error_response('Page and limit must be integers.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
        if page < 1 or limit < 1 or limit > 100:
            return error_response('Page must be positive and limit must be between 1 and 100.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')

        search = request.query_params.get('search', '').strip()
        if len(search) > 100:
            return error_response('Search must be 100 characters or fewer.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
        if search:
            transactions = transactions.filter(
                Q(reference__icontains=search)
                | Q(sender_user__full_name__icontains=search)
                | Q(sender_user__phone_number__icontains=search)
                | Q(receiver_user__full_name__icontains=search)
                | Q(receiver_user__phone_number__icontains=search)
                | Q(sender_merchant__business_name__icontains=search)
                | Q(sender_merchant__merchant_id__icontains=search)
                | Q(receiver_merchant__business_name__icontains=search)
                | Q(receiver_merchant__merchant_id__icontains=search)
            )

        status_filter = request.query_params.get('status', '').upper()
        valid_statuses = {choice[0] for choice in Transaction.STATUS_CHOICES}
        if status_filter:
            if status_filter not in valid_statuses:
                return error_response('Invalid transaction status.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
            transactions = transactions.filter(status=status_filter)

        type_filter = request.query_params.get('type', '').upper()
        merchant_types = {
            'MERCHANT_PAYMENT',
            'MERCHANT_TO_PERSONAL',
            'MERCHANT_TRANSFER_TO_PERSONAL',
            'MERCHANT_DEPOSIT',
            'MERCHANT_WITHDRAW',
        }
        if type_filter:
            if type_filter not in merchant_types:
                return error_response('Invalid merchant transaction type.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
            transactions = transactions.filter(transaction_type=type_filter)

        direction = request.query_params.get('direction', '').lower()
        if direction == 'incoming':
            transactions = transactions.filter(receiver_merchant=merchant)
        elif direction == 'outgoing':
            transactions = transactions.filter(sender_merchant=merchant)
        elif direction:
            return error_response('Direction must be incoming or outgoing.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')

        for param, lookup in (('date_from', 'gte'), ('date_to', 'lte')):
            value = request.query_params.get(param)
            if value:
                parsed_date = parse_date(value)
                if not parsed_date:
                    return error_response(f'{param} must use YYYY-MM-DD format.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
                transactions = transactions.filter(**{f'created_at__date__{lookup}': parsed_date})
        date_from = request.query_params.get('date_from')
        date_to = request.query_params.get('date_to')
        if date_from and date_to and parse_date(date_from) > parse_date(date_to):
            return error_response('date_from must not be after date_to.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')

        total_count = transactions.count()
        start = (page - 1) * limit
        results = transactions[start:start + limit]

        serializer = TransactionSerializer(results, many=True, context={'request': request})

        return success_response(
            data={
                'transactions': serializer.data,
                'pagination': {
                    'page': page,
                    'limit': limit,
                    'total_count': total_count,
                    'total_pages': math.ceil(total_count / limit),
                },
            },
            message="Merchant transactions retrieved"
        )


class MerchantSummaryView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get merchant summary for the authenticated merchant user.
    
    Earnings are reported by currency; currencies are never combined.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

        payments = Transaction.objects.filter(
            receiver_merchant=merchant,
            transaction_type='MERCHANT_PAYMENT',
            status='SUCCESS'
        )
        current_time = timezone.localtime()
        monthly_payments = payments.filter(
            created_at__year=current_time.year,
            created_at__month=current_time.month,
        )

        def totals_by_currency(queryset):
            totals = {currency: str(Decimal('0.00')) for currency in ('USD', 'ZWL')}
            for row in queryset.values('currency').annotate(total=Sum('amount')):
                totals[row['currency']] = f"{row['total'] or Decimal('0.00'):.2f}"
            return totals

        recent_payments = payments.select_related(
            'sender_user', 'sender_wallet', 'receiver_wallet', 'receiver_merchant'
        ).order_by('-created_at')[:5]

        serializer = TransactionSerializer(recent_payments, many=True, context={'request': request})

        return success_response(
            data={
                'total_received_by_currency': totals_by_currency(payments),
                'monthly_received_by_currency': totals_by_currency(monthly_payments),
                'number_of_payments': payments.count(),
                'recent_payments': serializer.data
            },
            message="Merchant summary retrieved"
        )


class MerchantQRView(APIView):
    """Get merchant QR code payload for the authenticated merchant."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

        qr_data = MerchantQRSerializer(merchant).data
        return success_response(
            {'qr': qr_data},
            message='Merchant QR code payload generated'
        )


class MerchantSettingsView(APIView):
    """Get or update merchant settings for the authenticated merchant."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

        qr_data = {
            "type": "merchant",
            "merchant_id": merchant.merchant_id,
        }
        from core.utils import generate_qr_code
        import json

        qr_image = generate_qr_code(json.dumps(qr_data))
        settings_data = MerchantSerializer(merchant).data
        settings_data["qr_code"] = qr_image
        return success_response(
            settings_data,
            message="Merchant settings retrieved",
        )

    def patch(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

        serializer = MerchantUpdateSerializer(
            merchant,
            data=request.data,
            partial=True,
            context={"request": request},
        )
        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        merchant = serializer.save()
        qr_data = {
            "type": "merchant",
            "merchant_id": merchant.merchant_id,
        }
        from core.utils import generate_qr_code
        import json

        settings_data = MerchantSerializer(merchant).data
        settings_data["qr_code"] = generate_qr_code(json.dumps(qr_data))
        return success_response(
            settings_data,
            message="Merchant settings updated successfully",
        )
