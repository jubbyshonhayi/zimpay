"""Financial services use the lock hierarchy documented in LOCKING.md."""

import uuid
import hashlib
import json
from decimal import Decimal
from decimal import InvalidOperation
from django.db import transaction
from django.db import IntegrityError
from django.conf import settings
from django.utils import timezone
from wallet.models import Wallet
from wallet.services import lock_wallets_in_pk_order
from merchants.models import LinkedAccount, Merchant
from .models import Transaction, IdempotencyRecord


class IdempotencyConflict(ValueError):
    pass


class IdempotencyKeyRequired(ValueError):
    pass


class InvalidIdempotencyKey(ValueError):
    pass


class IdempotencyOperationCancelled(ValueError):
    pass


class IdempotencyOperationUnresolved(IdempotencyConflict):
    pass


class ExternalProviderUnavailable(RuntimeError):
    pass


def validate_idempotency_key(request):
    key = request.headers.get('Idempotency-Key', '').strip()
    if not key:
        raise IdempotencyKeyRequired("Idempotency-Key header is required")
    if len(key) > 128:
        raise InvalidIdempotencyKey("Idempotency-Key must be at most 128 characters")
    return key


def request_hash(operation, payload):
    canonical = json.dumps(
        {'operation': operation, 'payload': payload},
        sort_keys=True,
        separators=(',', ':'),
        default=str,
    )
    return hashlib.sha256(canonical.encode('utf-8')).hexdigest()


def lock_or_create_idempotency_record(*, user, operation, key, payload_hash, cancelled_at=None):
    try:
        return IdempotencyRecord.objects.select_for_update().get(
            user=user,
            operation=operation,
            key=key,
        )
    except IdempotencyRecord.DoesNotExist:
        try:
            with transaction.atomic():
                return IdempotencyRecord.objects.create(
                    user=user,
                    operation=operation,
                    key=key,
                    request_hash=payload_hash,
                    cancelled_at=cancelled_at,
                )
        except IntegrityError:
            return IdempotencyRecord.objects.select_for_update().get(
                user=user,
                operation=operation,
                key=key,
            )


def execute_idempotent(*, request, operation, payload, function):
    """Lock the idempotency record before invoking any wallet operation."""
    idempotency_key = validate_idempotency_key(request)
    payload_hash = request_hash(operation, payload)
    with transaction.atomic():
        record = lock_or_create_idempotency_record(
            user=request.user,
            operation=operation,
            key=idempotency_key,
            payload_hash=payload_hash,
        )

        if record.cancelled_at:
            raise IdempotencyOperationCancelled("This transfer was cancelled before it was processed.")
        if record.request_hash != payload_hash:
            raise IdempotencyConflict(
                "This Idempotency-Key was already used with different request data"
            )
        if record.transaction_id:
            return record.transaction

        if (record.response_data or {}).get('reference'):
            raise IdempotencyOperationUnresolved(
                "The operation status cannot be confirmed yet; the idempotency key remains protected."
            )

        txn = function()
        record.transaction = txn
        record.response_data = {
            'reference': txn.reference,
        }
        record.save(update_fields=['transaction', 'response_data'])
        return txn


def generate_reference():
    """Generate a unique transaction reference"""
    return f"TXN-{timezone.now().strftime('%Y%m%d%H%M%S')}-{str(uuid.uuid4())[:8].upper()}"


@transaction.atomic
def process_transaction(
    sender_wallet,
    receiver_wallet,
    amount,
    transaction_type,
    user,
    receiver_user=None,
    receiver_merchant=None,
    sender_merchant=None,
    sender_type=None,
    receiver_type=None,
    metadata=None
):
    """Lock wallets then merchants in the global order and process atomically."""
    if not isinstance(sender_wallet, Wallet) or not isinstance(receiver_wallet, Wallet):
        raise ValueError("Sender and receiver must be wallets")
    if sender_wallet.pk is None or receiver_wallet.pk is None:
        raise ValueError("Sender and receiver wallets must exist")
    if user is None or user.pk is None:
        raise ValueError("A valid sender user is required")

    wallet_ids = {sender_wallet.pk, receiver_wallet.pk}
    locked_wallets = {
        wallet.pk: wallet
        for wallet in lock_wallets_in_pk_order(
            Wallet.objects.filter(pk__in=wallet_ids)
        )
    }
    if len(locked_wallets) != len(wallet_ids):
        raise ValueError("Sender or receiver wallet no longer exists")

    sender_wallet = locked_wallets[sender_wallet.pk]
    receiver_wallet = locked_wallets[receiver_wallet.pk]
    if sender_wallet.pk == receiver_wallet.pk:
        raise ValueError("Cannot transfer money between the same wallet")

    sender_is_merchant = sender_wallet.wallet_type == 'MERCHANT'
    receiver_is_merchant = receiver_wallet.wallet_type == 'MERCHANT'
    if sender_wallet.wallet_type not in {'PERSONAL', 'MERCHANT'}:
        raise ValueError("Invalid sender wallet type")
    if receiver_wallet.wallet_type not in {'PERSONAL', 'MERCHANT'}:
        raise ValueError("Invalid receiver wallet type")

    merchant_ids = {
        merchant_id
        for merchant_id in (sender_wallet.merchant_id, receiver_wallet.merchant_id)
        if merchant_id is not None
    }
    # Lock related merchants only after every wallet, in ascending primary-key order.
    locked_merchants = {
        merchant.pk: merchant
        for merchant in Merchant.objects.select_for_update().filter(
            pk__in=merchant_ids
        ).order_by('pk')
    }

    actual_sender_merchant = None
    if sender_is_merchant:
        actual_sender_merchant = locked_merchants.get(sender_wallet.merchant_id)
        if (
            actual_sender_merchant is None
            or actual_sender_merchant.user_id != sender_wallet.user_id
            or actual_sender_merchant.user_id != user.pk
        ):
            raise ValueError("Merchant sender wallet does not belong to the authenticated user")
        if sender_merchant is not None:
            if (
                not isinstance(sender_merchant, Merchant)
                or sender_merchant.pk != actual_sender_merchant.pk
            ):
                raise ValueError("Sender merchant context does not match the sender wallet")
    else:
        if sender_wallet.user_id != user.pk:
            raise ValueError("Sender wallet does not belong to the authenticated user")
        if sender_wallet.merchant_id is not None or sender_merchant is not None:
            raise ValueError("Personal sender wallet cannot have merchant context")
        actual_sender_merchant = None

    actual_receiver_merchant = None
    actual_receiver_user = None
    if receiver_is_merchant:
        actual_receiver_merchant = locked_merchants.get(receiver_wallet.merchant_id)
        if (
            actual_receiver_merchant is None
            or actual_receiver_merchant.user_id != receiver_wallet.user_id
        ):
            raise ValueError("Merchant receiver wallet has an invalid merchant owner")
        if receiver_merchant is not None:
            if (
                not isinstance(receiver_merchant, Merchant)
                or receiver_merchant.pk != actual_receiver_merchant.pk
            ):
                raise ValueError("Receiver merchant context does not match the receiver wallet")
        if receiver_user is not None:
            raise ValueError("Merchant receiver wallet cannot have personal receiver context")
    else:
        actual_receiver_user = receiver_wallet.user
        if receiver_merchant is not None or receiver_wallet.merchant_id is not None:
            raise ValueError("Personal receiver wallet cannot have merchant context")
        if receiver_user is not None and getattr(receiver_user, 'pk', None) != actual_receiver_user.pk:
            raise ValueError("Receiver wallet does not belong to the intended receiver")

    actual_sender_type = 'MERCHANT' if sender_is_merchant else 'USER'
    actual_receiver_type = 'MERCHANT' if receiver_is_merchant else 'USER'
    if sender_type is not None and sender_type != actual_sender_type:
        raise ValueError("Sender type does not match the sender wallet")
    if receiver_type is not None and receiver_type != actual_receiver_type:
        raise ValueError("Receiver type does not match the receiver wallet")

    if (
        transaction_type == 'MERCHANT_PAYMENT'
        and receiver_is_merchant
        and not actual_receiver_merchant.is_active
    ):
        raise ValueError("This merchant is currently paused and cannot accept payments")

    if sender_wallet.currency != receiver_wallet.currency:
        raise ValueError("Wallet currencies must match.")

    try:
        amount = Decimal(str(amount))
    except (InvalidOperation, TypeError, ValueError):
        raise ValueError("Amount must be a valid number")
    if not amount.is_finite() or amount <= Decimal('0'):
        raise ValueError("Amount must be positive")

    is_merchant_withdrawal = transaction_type in {
        'MERCHANT_TO_PERSONAL',
        'MERCHANT_TRANSFER_TO_PERSONAL',
    }
    if sender_wallet.is_frozen:
        message = (
            "Your merchant wallet is frozen. Cannot withdraw."
            if is_merchant_withdrawal
            else "Your wallet is frozen. Cannot complete transaction."
        )
        raise ValueError(message)
    if receiver_wallet.is_frozen:
        message = (
            "Your personal wallet is frozen. Cannot withdraw."
            if is_merchant_withdrawal
            else "Recipient wallet is frozen. Cannot complete transaction."
        )
        raise ValueError(message)
    if sender_wallet.balance < amount:
        if is_merchant_withdrawal:
            raise ValueError(
                f"Insufficient merchant balance. Available: {sender_wallet.balance} {sender_wallet.currency}"
            )
        raise ValueError(
            f"Insufficient balance. Available: {sender_wallet.balance} {sender_wallet.currency}"
        )

    txn = Transaction.objects.create(
        user=user,
        sender_user=user,
        receiver_user=actual_receiver_user,
        sender_wallet=sender_wallet,
        receiver_wallet=receiver_wallet,
        receiver_merchant=actual_receiver_merchant,
        sender_merchant=actual_sender_merchant,
        sender_type=actual_sender_type,
        receiver_type=actual_receiver_type,
        amount=amount,
        currency=sender_wallet.currency,
        transaction_type=transaction_type,
        status='PENDING',
        reference=generate_reference(),
        metadata=metadata or {}
    )

    sender_wallet.balance -= amount
    sender_wallet.save(update_fields=['balance', 'updated_at'])

    receiver_wallet.balance += amount
    if actual_receiver_merchant is not None:
        receiver_wallet.total_received += amount
        receiver_wallet.save(update_fields=['balance', 'total_received', 'updated_at'])
    else:
        receiver_wallet.save(update_fields=['balance', 'updated_at'])

    txn.status = 'SUCCESS'
    txn.description = txn.get_display_description()
    txn.save(update_fields=['status', 'description', 'updated_at'])

    return txn


@transaction.atomic
def transfer_money(sender, receiver, amount, currency='USD'):
    """
    Transfer money between two user's PERSONAL wallets (SEND).
    """
    if sender == receiver:
        raise ValueError("Cannot send money to yourself")

    # process_transaction owns the ordered wallet locks and balance checks.
    try:
        sender_wallet = Wallet.objects.get(
            user=sender,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"Sender does not have a {currency} personal wallet")

    try:
        receiver_wallet = Wallet.objects.get(
            user=receiver,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"Receiver does not have a {currency} personal wallet")

    txn = process_transaction(
        sender_wallet=sender_wallet,
        receiver_wallet=receiver_wallet,
        amount=amount,
        transaction_type='SEND',
        user=sender,
        receiver_user=receiver,
    )

    return txn


@transaction.atomic
def deposit_money(user, amount, currency, linked_account_id):
    """
    Deposit money to a user's PERSONAL wallet from a linked account.
    """
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Deposit amount must be positive")

    try:
        linked_account = LinkedAccount.objects.get(
            id=linked_account_id,
            user=user
        )
    except LinkedAccount.DoesNotExist:
        raise ValueError("Linked account not found or does not belong to you")

    if linked_account.currency != currency:
        raise ValueError(
            f"Linked account currency ({linked_account.currency}) "
            f"does not match deposit currency ({currency})"
        )
    if not linked_account.is_verified:
        raise ValueError("Linked account must be verified before it can be used")

    if not (
        getattr(settings, 'ZIMPAY_ALLOW_DEPOSIT_WITHDRAWAL_SIMULATION', False)
        and getattr(settings, 'DEBUG', False)
    ):
        raise ExternalProviderUnavailable(
            "External deposit provider is unavailable; no external funds have moved"
        )

    wallets = lock_wallets_in_pk_order(
        Wallet.objects.filter(
            user=user,
            currency=currency,
            wallet_type='PERSONAL',
        )
    )
    if not wallets:
        raise ValueError(f"You do not have a {currency} personal wallet")
    wallet = wallets[0]

    if wallet.is_frozen:
        raise ValueError("This wallet is frozen. Cannot deposit funds.")

    txn = Transaction.objects.create(
        user=user,
        receiver_user=user,
        receiver_wallet=wallet,
        amount=amount,
        currency=currency,
        transaction_type='DEPOSIT',
        status='PENDING',
        reference=generate_reference(),
        metadata={
            'provider': linked_account.provider,
            'account_identifier': linked_account.account_identifier,
            'linked_account_id': linked_account_id,
            'simulation': True,
            'external_funds_moved': False,
        }
    )

    wallet.balance += amount
    wallet.save(update_fields=['balance', 'updated_at'])

    txn.status = 'SUCCESS'
    txn.description = txn.get_display_description()
    txn.save(update_fields=['status', 'description', 'updated_at'])

    return txn


@transaction.atomic
def withdraw_money(user, amount, currency, linked_account_id):
    """
    Withdraw money from a user's PERSONAL wallet to a linked account.
    """
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Withdrawal amount must be positive")

    try:
        linked_account = LinkedAccount.objects.get(
            id=linked_account_id,
            user=user
        )
    except LinkedAccount.DoesNotExist:
        raise ValueError("Linked account not found or does not belong to you")

    if linked_account.currency != currency:
        raise ValueError(
            f"Linked account currency ({linked_account.currency}) "
            f"does not match withdrawal currency ({currency})"
        )
    if not linked_account.is_verified:
        raise ValueError("Linked account must be verified before it can be used")
    if not (
        getattr(settings, 'ZIMPAY_ALLOW_DEPOSIT_WITHDRAWAL_SIMULATION', False)
        and getattr(settings, 'DEBUG', False)
    ):
        raise ExternalProviderUnavailable(
            "External withdrawal provider is unavailable; no external payout has been made"
        )

    wallets = lock_wallets_in_pk_order(
        Wallet.objects.filter(
            user=user,
            currency=currency,
            wallet_type='PERSONAL',
        )
    )
    if not wallets:
        raise ValueError(f"You do not have a {currency} personal wallet")
    wallet = wallets[0]

    if wallet.balance < amount:
        raise ValueError(f"Insufficient balance. Available: {wallet.balance} {currency}")

    if wallet.is_frozen:
        raise ValueError("Your wallet is frozen. Cannot withdraw.")

    txn = Transaction.objects.create(
        user=user,
        sender_user=user,
        sender_wallet=wallet,
        amount=amount,
        currency=currency,
        transaction_type='WITHDRAW',
        status='PENDING',
        reference=generate_reference(),
        metadata={
            'provider': linked_account.provider,
            'account_identifier': linked_account.account_identifier,
            'linked_account_id': linked_account_id,
            'simulation': True,
            'external_funds_moved': False,
        }
    )

    wallet.balance -= amount
    wallet.save(update_fields=['balance', 'updated_at'])

    txn.status = 'SUCCESS'
    txn.description = txn.get_display_description()
    txn.save(update_fields=['status', 'description', 'updated_at'])

    return txn


@transaction.atomic
def pay_merchant(payer, merchant, amount, currency='USD'):
    """
    Process payment from user's PERSONAL wallet to a merchant's MERCHANT wallet.
    """
    if payer == merchant.user:
        raise ValueError("Cannot pay yourself")

    try:
        payer_wallet = Wallet.objects.get(
            user=payer,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} personal wallet")

    # process_transaction owns the ordered wallet locks and balance checks.
    try:
        merchant_wallet = Wallet.objects.get(
            user=merchant.user,
            currency=currency,
            wallet_type='MERCHANT'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"Merchant does not have a {currency} merchant wallet")

    txn = process_transaction(
        sender_wallet=payer_wallet,
        receiver_wallet=merchant_wallet,
        amount=amount,
        transaction_type='MERCHANT_PAYMENT',
        user=payer,
        receiver_merchant=merchant,
    )

    return txn


@transaction.atomic
def merchant_withdraw(merchant_user, amount, currency='USD'):
    """
    Merchant withdraws money from their MERCHANT wallet to their PERSONAL wallet.
    """
    try:
        merchant = merchant_user.merchant
    except Merchant.DoesNotExist:
        raise ValueError("You are not a merchant")

    try:
        merchant_wallet = Wallet.objects.get(
            user=merchant_user,
            currency=currency,
            wallet_type='MERCHANT'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} merchant wallet")

    try:
        personal_wallet = Wallet.objects.get(
            user=merchant_user,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} personal wallet")

    return process_transaction(
        sender_wallet=merchant_wallet,
        receiver_wallet=personal_wallet,
        amount=amount,
        transaction_type='MERCHANT_TRANSFER_TO_PERSONAL',
        user=merchant_user,
        receiver_user=merchant_user,
        sender_merchant=merchant,
    )


@transaction.atomic
def merchant_deposit(merchant_user, amount, currency='USD', linked_account_id=None):
    """Add funds to a merchant wallet from a linked account."""
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Deposit amount must be positive")

    try:
        merchant = merchant_user.merchant
    except Exception:
        raise ValueError("You are not a merchant")

    if linked_account_id is None:
        raise ValueError("Linked account is required")

    try:
        linked_account = LinkedAccount.objects.get(
            id=linked_account_id,
            user=merchant_user
        )
    except LinkedAccount.DoesNotExist:
        raise ValueError("Linked account not found or does not belong to you")

    if linked_account.currency != currency:
        raise ValueError(
            f"Linked account currency ({linked_account.currency}) "
            f"does not match deposit currency ({currency})"
        )
    if not linked_account.is_verified:
        raise ValueError("Linked account must be verified before it can be used")
    if not (
        getattr(settings, 'ZIMPAY_ALLOW_DEPOSIT_WITHDRAWAL_SIMULATION', False)
        and getattr(settings, 'DEBUG', False)
    ):
        raise ExternalProviderUnavailable(
            "External deposit provider is unavailable; no external funds have moved"
        )

    merchant_wallets = lock_wallets_in_pk_order(
        Wallet.objects.filter(
            user=merchant_user,
            currency=currency,
            wallet_type='MERCHANT',
        )
    )
    if not merchant_wallets:
        raise ValueError(f"You do not have a {currency} merchant wallet")
    merchant_wallet = merchant_wallets[0]

    if merchant_wallet.is_frozen:
        raise ValueError("Your merchant wallet is frozen. Cannot deposit.")

    # Credit merchant wallet
    txn = Transaction.objects.create(
        user=merchant_user,
        receiver_user=merchant_user,
        receiver_merchant=merchant,
        receiver_wallet=merchant_wallet,
        amount=amount,
        currency=currency,
        transaction_type='MERCHANT_DEPOSIT',
        receiver_type='MERCHANT',
        status='PENDING',
        reference=generate_reference(),
        metadata={
            'provider': linked_account.provider,
            'account_identifier': linked_account.account_identifier,
            'linked_account_id': linked_account_id,
            'simulation': True,
            'external_funds_moved': False,
        }
    )

    merchant_wallet.balance += amount
    merchant_wallet.save(update_fields=['balance', 'updated_at'])

    txn.status = 'SUCCESS'
    txn.description = txn.get_display_description()
    txn.save(update_fields=['status', 'description', 'updated_at'])

    return txn


@transaction.atomic
def merchant_withdraw_to_linked_account(merchant_user, amount, currency='USD', linked_account_id=None):
    """Withdraw funds from a merchant wallet to a linked account."""
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Withdrawal amount must be positive")

    try:
        merchant = merchant_user.merchant
    except Exception:
        raise ValueError("You are not a merchant")

    if linked_account_id is None:
        raise ValueError("Linked account is required")

    try:
        linked_account = LinkedAccount.objects.get(
            id=linked_account_id,
            user=merchant_user
        )
    except LinkedAccount.DoesNotExist:
        raise ValueError("Linked account not found or does not belong to you")

    if linked_account.currency != currency:
        raise ValueError(
            f"Linked account currency ({linked_account.currency}) "
            f"does not match withdrawal currency ({currency})"
        )
    if not linked_account.is_verified:
        raise ValueError("Linked account must be verified before it can be used")
    if not (
        getattr(settings, 'ZIMPAY_ALLOW_DEPOSIT_WITHDRAWAL_SIMULATION', False)
        and getattr(settings, 'DEBUG', False)
    ):
        raise ExternalProviderUnavailable(
            "External withdrawal provider is unavailable; no external payout has been made"
        )

    merchant_wallets = lock_wallets_in_pk_order(
        Wallet.objects.filter(
            user=merchant_user,
            currency=currency,
            wallet_type='MERCHANT',
        )
    )
    if not merchant_wallets:
        raise ValueError(f"You do not have a {currency} merchant wallet")
    merchant_wallet = merchant_wallets[0]

    if merchant_wallet.balance < amount:
        raise ValueError(f"Insufficient merchant balance. Available: {merchant_wallet.balance} {currency}")

    if merchant_wallet.is_frozen:
        raise ValueError("Your merchant wallet is frozen. Cannot withdraw.")

    txn = Transaction.objects.create(
        user=merchant_user,
        sender_user=merchant_user,
        sender_wallet=merchant_wallet,
        sender_merchant=merchant,
        sender_type='MERCHANT',
        amount=amount,
        currency=currency,
        transaction_type='MERCHANT_WITHDRAW',
        status='PENDING',
        reference=generate_reference(),
        metadata={
            'provider': linked_account.provider,
            'account_identifier': linked_account.account_identifier,
            'linked_account_id': linked_account_id,
            'simulation': True,
            'external_funds_moved': False,
        }
    )

    merchant_wallet.balance -= amount
    merchant_wallet.save(update_fields=['balance', 'updated_at'])

    txn.status = 'SUCCESS'
    txn.description = txn.get_display_description()
    txn.save(update_fields=['status', 'description', 'updated_at'])

    return txn


@transaction.atomic
def merchant_scan_to_pay(merchant_user, recipient, amount, currency='USD'):
    """Merchant pays a personal user or another merchant through the central transaction service."""

    try:
        merchant = merchant_user.merchant
    except Merchant.DoesNotExist:
        raise ValueError("You are not a merchant")

    if isinstance(recipient, Merchant):
        if recipient.user_id == merchant_user.id:
            raise ValueError("Cannot pay your own merchant account")
        if recipient.id == merchant.id:
            raise ValueError("Cannot pay your own merchant account")
        recipient_merchant = recipient
        receiver_user = None
        recipient_wallet_type = 'MERCHANT'
    else:
        from accounts.models import User

        if not isinstance(recipient, User):
            raise ValueError("Recipient must be a user or merchant")
        if recipient.id == merchant_user.id:
            raise ValueError("Cannot pay yourself; use transfer to personal wallet")
        recipient_merchant = None
        receiver_user = recipient
        recipient_wallet_type = 'PERSONAL'

    try:
        merchant_wallet = Wallet.objects.get(
            user=merchant_user,
            currency=currency,
            wallet_type='MERCHANT'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} merchant wallet")

    try:
        receiver_wallet = Wallet.objects.get(
            user=recipient.user if recipient_merchant else receiver_user,
            currency=currency,
            wallet_type=recipient_wallet_type
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"Receiver does not have a {currency} {recipient_wallet_type.lower()} wallet")

    txn = process_transaction(
        sender_wallet=merchant_wallet,
        receiver_wallet=receiver_wallet,
        amount=amount,
        transaction_type='MERCHANT_PAYMENT',
        user=merchant_user,
        receiver_user=receiver_user,
        receiver_merchant=recipient_merchant,
    )

    return txn
