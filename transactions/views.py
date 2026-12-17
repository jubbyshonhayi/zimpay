import logging
import math

from django.db import transaction
from django.db.models import Q
from django.utils.dateparse import parse_date
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from accounts.models import User
from .services import (
    transfer_money,
    deposit_money,
    withdraw_money,
    execute_idempotent,
    IdempotencyConflict,
    IdempotencyOperationCancelled,
    IdempotencyOperationUnresolved,
    IdempotencyKeyRequired,
    InvalidIdempotencyKey,
    ExternalProviderUnavailable,
    validate_idempotency_key,
    lock_or_create_idempotency_record,
    request_hash,
)
from .serializers import (
    TransactionSerializer,
    SendMoneySerializer,
    DepositSerializer,
    WithdrawSerializer
)
from .models import Transaction
from core.responses import (
    success_response,
    error_response,
    created_response,
    validation_error_response,
    not_found_response,
)

logger = logging.getLogger('zim_pay.transactions')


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


class SendMoneyView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Send money to another user.
    
    Request body:
    {
        "receiver_phone": "+263712345678",
        "amount": "100.00",
        "currency": "USD"
    }
    
    Returns:
    {
        "success": true,
        "message": "Transfer successful",
        "data": {
            "reference": "TXN-...",
            "transaction": {...}
        }
    }
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        key_error = idempotency_key_error_response(request)
        if key_error:
            return key_error
        serializer = SendMoneySerializer(
            data=request.data,
            context={'request': request}
        )
        
        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        amount = serializer.validated_data.get('amount')
        currency = serializer.validated_data.get('currency')
        transaction_pin = serializer.validated_data.get('transaction_pin')

        is_valid_pin, pin_message = request.user.verify_transaction_pin(transaction_pin)
        if not is_valid_pin:
            return error_response(pin_message, status=status.HTTP_400_BAD_REQUEST, code='INVALID_PIN')

        # Determine receiver from phone or QR
        if serializer.validated_data.get('receiver_phone'):
            receiver_phone = serializer.validated_data.get('receiver_phone')
            try:
                receiver = User.objects.get(phone_number=receiver_phone)
            except User.DoesNotExist:
                return error_response(
                    message="Recipient not found",
                    field='recipient',
                    status=status.HTTP_404_NOT_FOUND,
                    code='INVALID_RECIPIENT'
                )
        else:
            qr_payload = serializer.validated_data.get('qr_data')
            try:
                receiver = User.objects.get(id=qr_payload['id'])
            except User.DoesNotExist:
                return error_response(
                    message="Recipient not found",
                    field='recipient',
                    status=status.HTTP_404_NOT_FOUND,
                    code='INVALID_RECIPIENT'
                )

        try:
            payload = {
                'receiver_id': receiver.id,
                'amount': str(amount),
                'currency': currency,
            }
            txn = execute_idempotent(
                request=request,
                operation='send_money',
                payload=payload,
                function=lambda: transfer_money(request.user, receiver, amount, currency),
            )
            return created_response(
                {
                    'reference': txn.reference,
                    'transaction': TransactionSerializer(txn, context={'request': request}).data
                },
                message="Transfer successful"
            )
        except (IdempotencyKeyRequired, InvalidIdempotencyKey) as e:
            return error_response(
                message=str(e),
                status=status.HTTP_400_BAD_REQUEST,
                code='INVALID_IDEMPOTENCY_KEY',
            )
        except IdempotencyOperationCancelled as e:
            return error_response(
                message=str(e),
                status=status.HTTP_409_CONFLICT,
                code='OPERATION_CANCELLED',
            )
        except IdempotencyOperationUnresolved as e:
            return error_response(
                message=str(e),
                status=status.HTTP_409_CONFLICT,
                code='OPERATION_STATUS_UNKNOWN',
            )
        except IdempotencyConflict as e:
            return error_response(
                message=str(e),
                status=status.HTTP_409_CONFLICT,
                code='IDEMPOTENCY_CONFLICT',
            )
        except ValueError as e:
            message = str(e)
            logger.warning('Transfer failed: %s', message, extra={'user_id': request.user.id})
            field = 'amount' if 'Insufficient' in message else 'recipient' if 'yourself' in message.lower() else None
            return error_response(
                message=message,
                field=field,
                code='INVALID_RECIPIENT' if field == 'recipient' else 'TRANSACTION_FAILED'
            )
        except Exception as e:
            logger.error('Transfer error: %s', str(e), exc_info=True, extra={'user_id': request.user.id})
            return error_response(
                message="Unable to complete transfer",
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class CancelSendMoneyView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        try:
            key = validate_idempotency_key(request)
        except (IdempotencyKeyRequired, InvalidIdempotencyKey) as exc:
            return error_response(
                message=str(exc),
                status=status.HTTP_400_BAD_REQUEST,
                code='INVALID_IDEMPOTENCY_KEY',
            )

        with transaction.atomic():
            record = lock_or_create_idempotency_record(
                user=request.user,
                operation='send_money',
                key=key,
                payload_hash=request_hash('send_money', {'cancelled': True}),
                cancelled_at=timezone.now(),
            )
            if record.transaction_id:
                txn = record.transaction
                operation_status = {
                    'SUCCESS': 'completed',
                    'FAILED': 'rejected',
                }.get(txn.status, 'pending')
                result = {
                    'status': operation_status,
                    'reference': txn.reference,
                    'transaction': TransactionSerializer(
                        txn,
                        context={'request': request},
                    ).data,
                }
            elif record.cancelled_at:
                result = {'status': 'cancelled'}
            elif record.response_data.get('reference'):
                result = {'status': 'unknown'}
            else:
                record.cancelled_at = timezone.now()
                record.save(update_fields=['cancelled_at'])
                result = {'status': 'cancelled'}

        if result['status'] == 'unknown':
            return error_response(
                message='Transfer status cannot be confirmed yet. The operation remains protected.',
                status=status.HTTP_409_CONFLICT,
                code='OPERATION_STATUS_UNKNOWN',
            )
        return success_response(
            data=result,
            message='Transfer status checked',
        )


class DepositMoneyView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Deposit (add) money to wallet from a linked account.
    
    Request body:
    {
        "linked_account_id": 1,
        "amount": "100.00",
        "currency": "USD"
    }
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        key_error = idempotency_key_error_response(request)
        if key_error:
            return key_error
        serializer = DepositSerializer(data=request.data)
        
        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        try:
            payload = {
                'linked_account_id': serializer.validated_data.get('linked_account_id'),
                'amount': str(serializer.validated_data.get('amount')),
                'currency': serializer.validated_data.get('currency'),
            }
            txn = execute_idempotent(
                request=request,
                operation='deposit',
                payload=payload,
                function=lambda: deposit_money(
                    user=request.user,
                    amount=payload['amount'],
                    currency=payload['currency'],
                    linked_account_id=payload['linked_account_id'],
                ),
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
            logger.warning('Deposit failed: %s', str(e), extra={'user_id': request.user.id})
            return error_response(message=str(e), code='TRANSACTION_FAILED')
        except Exception as e:
            logger.error('Deposit error: %s', str(e), exc_info=True, extra={'user_id': request.user.id})
            return error_response(
                message="Unable to process deposit",
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class WithdrawMoneyView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Withdraw money from wallet to a linked account.
    
    Request body:
    {
        "linked_account_id": 1,
        "amount": "100.00",
        "currency": "USD"
    }
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        key_error = idempotency_key_error_response(request)
        if key_error:
            return key_error
        serializer = WithdrawSerializer(data=request.data)
        
        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        transaction_pin = serializer.validated_data.get('transaction_pin')
        is_valid_pin, pin_message = request.user.verify_transaction_pin(transaction_pin)
        if not is_valid_pin:
            return error_response(pin_message, status=status.HTTP_400_BAD_REQUEST, code='INVALID_PIN')

        try:
            payload = {
                'linked_account_id': serializer.validated_data.get('linked_account_id'),
                'amount': str(serializer.validated_data.get('amount')),
                'currency': serializer.validated_data.get('currency'),
            }
            txn = execute_idempotent(
                request=request,
                operation='withdraw',
                payload=payload,
                function=lambda: withdraw_money(
                    user=request.user,
                    amount=payload['amount'],
                    currency=payload['currency'],
                    linked_account_id=payload['linked_account_id'],
                ),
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
            logger.warning('Withdrawal failed: %s', str(e), extra={'user_id': request.user.id})
            return error_response(message=str(e), code='TRANSACTION_FAILED')
        except Exception as e:
            logger.error('Withdrawal error: %s', str(e), exc_info=True, extra={'user_id': request.user.id})
            return error_response(
                message="Unable to process withdrawal",
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class TransactionListView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get personal transaction history for current user.
    
    Shows P2P (sent/received), P2M (payments made), plus DEPOSIT and WITHDRAW.
    
    Query parameters:
    - type: SEND, DEPOSIT, WITHDRAW, MERCHANT_PAYMENT (optional)
    - currency: USD, ZWL (optional)
    - status: PENDING, SUCCESS, FAILED (optional)
    - limit: number of results (default: 50)
    
    Returns:
    {
        "success": true,
        "message": "Transactions retrieved",
        "data": [
            {...transaction...},
            ...
        ]
    }
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        # Personal history: SEND (as sender or receiver), DEPOSIT, WITHDRAW, MERCHANT_PAYMENT (as payer)
        transactions = Transaction.objects.filter(
            Q(transaction_type='SEND', sender_user=request.user) |
            Q(transaction_type='SEND', receiver_user=request.user) |
            Q(transaction_type='DEPOSIT', receiver_user=request.user) |
            Q(transaction_type='WITHDRAW', sender_user=request.user) |
            Q(transaction_type='MERCHANT_PAYMENT', sender_user=request.user, sender_type='USER') |
            Q(transaction_type='MERCHANT_PAYMENT', receiver_user=request.user)
        ).select_related(
            'sender_user',
            'receiver_user',
            'sender_wallet',
            'receiver_wallet',
            'sender_merchant',
            'receiver_merchant',
        ).distinct()
        
        # Optional filters
        txn_type = request.query_params.get('type')
        if txn_type:
            txn_type = txn_type.upper()
            if txn_type not in {'SEND', 'DEPOSIT', 'WITHDRAW', 'MERCHANT_PAYMENT'}:
                return error_response(
                    message='Wrong transaction type for personal history',
                    field='type',
                    status=status.HTTP_400_BAD_REQUEST,
                    code='INVALID_TRANSACTION_TYPE'
                )
            transactions = transactions.filter(transaction_type=txn_type)
        
        currency = request.query_params.get('currency')
        if currency:
            currency = currency.upper()
            if currency not in {'USD', 'ZWL'}:
                return error_response('Currency must be USD or ZWL.', field='currency', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
            transactions = transactions.filter(currency=currency)
        
        txn_status = request.query_params.get('status')
        if txn_status:
            txn_status = txn_status.upper()
            if txn_status not in {'PENDING', 'SUCCESS', 'FAILED'}:
                return error_response('Invalid transaction status.', field='status', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
            transactions = transactions.filter(status=txn_status)

        direction = request.query_params.get('direction', '').lower()
        if direction == 'incoming':
            transactions = transactions.filter(
                Q(transaction_type='SEND', receiver_user=request.user)
                | Q(transaction_type='DEPOSIT', receiver_user=request.user)
                | Q(transaction_type='MERCHANT_PAYMENT', receiver_user=request.user)
            )
        elif direction == 'outgoing':
            transactions = transactions.filter(
                Q(transaction_type='SEND', sender_user=request.user)
                | Q(transaction_type='WITHDRAW', sender_user=request.user)
                | Q(transaction_type='MERCHANT_PAYMENT', sender_user=request.user)
            )
        elif direction:
            return error_response('Direction must be incoming or outgoing.', field='direction', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')

        for param, lookup in (('date_from', 'gte'), ('date_to', 'lte')):
            value = request.query_params.get(param)
            if value:
                parsed_date = parse_date(value)
                if not parsed_date:
                    return error_response(f'{param} must use YYYY-MM-DD format.', field=param, status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
                transactions = transactions.filter(**{f'created_at__date__{lookup}': parsed_date})

        date_from = request.query_params.get('date_from')
        date_to = request.query_params.get('date_to')
        if date_from and date_to:
            parsed_from = parse_date(date_from)
            parsed_to = parse_date(date_to)
            if parsed_from and parsed_to and parsed_from > parsed_to:
                return error_response('date_from must not be after date_to.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')

        search = request.query_params.get('search', '').strip()
        if len(search) > 100:
            return error_response('Search must be 100 characters or fewer.', field='search', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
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

        try:
            page = int(request.query_params.get('page', 1))
            limit = int(request.query_params.get('limit', 20))
        except (TypeError, ValueError):
            return error_response('Page and limit must be integers.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
        if page < 1 or limit < 1 or limit > 100:
            return error_response('Page must be positive and limit must be between 1 and 100.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')

        sort = request.query_params.get('sort', 'newest').lower()
        if sort not in {'newest', 'oldest'}:
            return error_response('Sort must be newest or oldest.', field='sort', status=status.HTTP_400_BAD_REQUEST, code='INVALID_FILTER')
        transactions = transactions.order_by('created_at' if sort == 'oldest' else '-created_at', 'id' if sort == 'oldest' else '-id')
        total_count = transactions.count()
        start = (page - 1) * limit
        transactions = transactions[start:start + limit]

        serializer = TransactionSerializer(transactions, many=True, context={'request': request})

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
            message="Transactions retrieved"
        )


class TransactionDetailView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """Get details of a specific transaction by reference"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, reference):
        try:
            transaction = Transaction.objects.get(
                Q(reference=reference),
                Q(sender_user=request.user) | Q(receiver_user=request.user)
            )
            serializer = TransactionSerializer(transaction, context={'request': request})
            return success_response(
                data=serializer.data,
                message="Transaction retrieved"
            )
        except Transaction.DoesNotExist:
            return not_found_response("Transaction")


