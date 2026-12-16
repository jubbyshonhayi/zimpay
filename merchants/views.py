import json
import logging

from django.db.models import Q
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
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
            {'merchant': MerchantSerializer(merchant).data},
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
    Merchant scans a customer's QR or provides phone to pay the customer from merchant wallet.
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

        # Resolve receiver user from qr_data or phone
        receiver = None
        if data.get('qr_data'):
            import json
            try:
                qr_payload = json.loads(data['qr_data'])
            except Exception:
                return validation_error_response({'qr_data': 'Invalid QR payload'})

            if str(qr_payload.get('type', '')).upper() != 'USER':
                return validation_error_response({'qr_data': 'QR must be for a user'})

            receiver_phone = qr_payload.get('id') or qr_payload.get('phone')
        else:
            receiver_phone = data.get('receiver_phone')

        if not receiver_phone:
            return validation_error_response({'receiver_phone': 'Receiver phone required'})

        try:
            from accounts.models import User
            receiver = User.objects.get(phone_number=receiver_phone)
        except Exception:
            return not_found_response('Receiver')

        try:
            from transactions.services import merchant_scan_to_pay
            payload = {
                'receiver_id': receiver.id,
                'amount': str(amount),
                'currency': currency,
            }
            txn = execute_idempotent(
                request=request,
                operation='merchant_scan_to_pay',
                payload=payload,
                function=lambda: merchant_scan_to_pay(request.user, receiver, amount, currency),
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
    
    Returns only MERCHANT_PAYMENT transactions where merchant.owner == current user.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

        # Merchant history only: incoming merchant payments, merchant deposits,
        # merchant linked-account withdrawals, transfers to personal, and scan-to-pay.
        transactions = Transaction.objects.filter(
            Q(receiver_merchant=merchant) |
            Q(sender_merchant=merchant)
        ).order_by('-created_at')

        # Pagination
        try:
            limit = int(request.query_params.get('limit', 50))
        except (TypeError, ValueError):
            limit = 50
        limit = max(1, min(limit, 100))

        total_count = transactions.count()
        transactions = transactions[:limit]

        serializer = TransactionSerializer(transactions, many=True, context={'request': request})

        if total_count == 0:
            return success_response(
                data=[],
                message="No merchant transactions found"
            )

        return success_response(
            data=serializer.data,
            message="Merchant transactions retrieved"
        )


class MerchantSummaryView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get merchant summary for the authenticated merchant user.
    
    Returns:
    - total_received
    - number_of_payments
    - recent 5 payments
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            merchant = Merchant.objects.get(user=request.user)
        except Merchant.DoesNotExist:
            return not_found_response("Merchant profile")

        # Get summary data
        total_received = merchant.get_total_revenue()
        number_of_payments = Transaction.objects.filter(
            receiver_merchant=merchant,
            transaction_type='MERCHANT_PAYMENT',
            status='SUCCESS'
        ).count()

        # Get recent 5 payments
        recent_payments = Transaction.objects.filter(
            receiver_merchant=merchant,
            transaction_type='MERCHANT_PAYMENT',
            status='SUCCESS'
        ).order_by('-created_at')[:5]

        serializer = TransactionSerializer(recent_payments, many=True, context={'request': request})

        return success_response(
            data={
                'total_received': str(total_received),
                'number_of_payments': number_of_payments,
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
