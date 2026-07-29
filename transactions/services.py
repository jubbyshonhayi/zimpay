import uuid
from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from wallet.models import Wallet
from wallet.services import ensure_merchant_wallets
from merchants.models import LinkedAccount
from .models import Transaction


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
    """Process a wallet transaction between two wallets."""
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Amount must be positive")

    if sender_wallet.balance < amount:
        raise ValueError(f"Insufficient balance. Available: {sender_wallet.balance} {sender_wallet.currency}")

    if sender_wallet.is_frozen:
        raise ValueError("Your wallet is frozen. Cannot complete transaction.")

    if receiver_wallet.is_frozen:
        raise ValueError("Recipient wallet is frozen. Cannot complete transaction.")

    if sender_wallet.currency != receiver_wallet.currency:
        raise ValueError("Wallet currencies must match.")

    print("Transaction started")
    print("Sender:", sender_wallet.id)
    print("Receiver:", receiver_wallet.id)
    print("Type:", transaction_type)

    inferred_sender_type = sender_type or (
        'MERCHANT' if sender_wallet.wallet_type == 'MERCHANT' else 'USER'
    )
    inferred_sender_merchant = sender_merchant or (
        sender_wallet.merchant if sender_wallet.wallet_type == 'MERCHANT' else None
    )
    inferred_receiver_type = receiver_type or (
        'MERCHANT' if receiver_wallet.wallet_type == 'MERCHANT' else 'USER'
    )

    txn = Transaction.objects.create(
        user=user,
        sender_user=user,
        receiver_user=receiver_user,
        sender_wallet=sender_wallet,
        receiver_wallet=receiver_wallet,
        receiver_merchant=receiver_merchant,
        sender_merchant=inferred_sender_merchant,
        sender_type=inferred_sender_type,
        receiver_type=inferred_receiver_type,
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
    if receiver_merchant:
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
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Transfer amount must be positive")

    if sender == receiver:
        raise ValueError("Cannot send money to yourself")

    # Get sender's PERSONAL wallet with lock
    try:
        sender_wallet = Wallet.objects.select_for_update().get(
            user=sender,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"Sender does not have a {currency} personal wallet")

    # Get receiver's PERSONAL wallet with lock
    try:
        receiver_wallet = Wallet.objects.select_for_update().get(
            user=receiver,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"Receiver does not have a {currency} personal wallet")

    if sender_wallet.balance < amount:
        raise ValueError(f"Insufficient balance. Available: {sender_wallet.balance} {currency}")

    if sender_wallet.is_frozen:
        raise ValueError("Your wallet is frozen. Cannot send money.")

    if receiver_wallet.is_frozen:
        raise ValueError("Receiver's wallet is frozen. Cannot send money.")

    # Create transaction record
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

    try:
        wallet = Wallet.objects.select_for_update().get(
            user=user,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} personal wallet")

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
            'linked_account_id': linked_account_id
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

    try:
        wallet = Wallet.objects.select_for_update().get(
            user=user,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} personal wallet")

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
            'linked_account_id': linked_account_id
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
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Payment amount must be positive")

    if payer == merchant.user:
        raise ValueError("Cannot pay yourself")

    # Get payer's PERSONAL wallet with lock
    try:
        payer_wallet = Wallet.objects.select_for_update().get(
            user=payer,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} personal wallet")

    # Ensure the merchant has both merchant wallets available.
    ensure_merchant_wallets(merchant)

    # Get merchant's MERCHANT wallet with lock
    try:
        merchant_wallet = Wallet.objects.select_for_update().get(
            user=merchant.user,
            currency=currency,
            wallet_type='MERCHANT'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"Merchant does not have a {currency} merchant wallet")

    if payer_wallet.balance < amount:
        raise ValueError(f"Insufficient balance. Available: {payer_wallet.balance} {currency}")

    if payer_wallet.is_frozen:
        raise ValueError("Your wallet is frozen. Cannot make payment.")

    if merchant_wallet.is_frozen:
        raise ValueError("Merchant wallet is frozen. Cannot make payment.")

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
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Withdrawal amount must be positive")

    try:
        merchant = merchant_user.merchant
    except:
        raise ValueError("You are not a merchant")

    # Get merchant's MERCHANT wallet with lock
    try:
        merchant_wallet = Wallet.objects.select_for_update().get(
            user=merchant_user,
            currency=currency,
            wallet_type='MERCHANT'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} merchant wallet")

    # Get merchant's PERSONAL wallet with lock
    try:
        personal_wallet = Wallet.objects.select_for_update().get(
            user=merchant_user,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} personal wallet")

    if merchant_wallet.balance < amount:
        raise ValueError(f"Insufficient merchant balance. Available: {merchant_wallet.balance} {currency}")

    if merchant_wallet.is_frozen:
        raise ValueError("Your merchant wallet is frozen. Cannot withdraw.")

    if personal_wallet.is_frozen:
        raise ValueError("Your personal wallet is frozen. Cannot withdraw.")

    txn = Transaction.objects.create(
        user=merchant_user,
        sender_user=merchant_user,
        receiver_user=merchant_user,
        sender_wallet=merchant_wallet,
        receiver_wallet=personal_wallet,
        sender_merchant=merchant,
        sender_type='MERCHANT',
        receiver_type='USER',
        amount=amount,
        currency=currency,
        transaction_type='MERCHANT_TRANSFER_TO_PERSONAL',
        status='PENDING',
        reference=generate_reference(),
    )

    merchant_wallet.balance -= amount
    merchant_wallet.save(update_fields=['balance', 'updated_at'])

    personal_wallet.balance += amount
    personal_wallet.save(update_fields=['balance', 'updated_at'])

    txn.status = 'SUCCESS'
    txn.description = txn.get_display_description()
    txn.save(update_fields=['status', 'description', 'updated_at'])

    return txn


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

    # Ensure merchant wallets exist
    ensure_merchant_wallets(merchant)

    try:
        merchant_wallet = Wallet.objects.select_for_update().get(
            user=merchant_user,
            currency=currency,
            wallet_type='MERCHANT'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} merchant wallet")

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

    ensure_merchant_wallets(merchant)

    try:
        merchant_wallet = Wallet.objects.select_for_update().get(
            user=merchant_user,
            currency=currency,
            wallet_type='MERCHANT'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} merchant wallet")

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
        }
    )

    merchant_wallet.balance -= amount
    merchant_wallet.save(update_fields=['balance', 'updated_at'])

    txn.status = 'SUCCESS'
    txn.description = txn.get_display_description()
    txn.save(update_fields=['status', 'description', 'updated_at'])

    return txn


@transaction.atomic
def merchant_scan_to_pay(merchant_user, receiver_user, amount, currency='USD'):
    """Merchant pays a user (scan-to-pay)."""
    amount = Decimal(str(amount))

    if amount <= Decimal('0'):
        raise ValueError("Amount must be positive")

    try:
        merchant = merchant_user.merchant
    except Exception:
        raise ValueError("You are not a merchant")

    ensure_merchant_wallets(merchant)

    try:
        merchant_wallet = Wallet.objects.select_for_update().get(
            user=merchant_user,
            currency=currency,
            wallet_type='MERCHANT'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"You do not have a {currency} merchant wallet")

    try:
        receiver_wallet = Wallet.objects.select_for_update().get(
            user=receiver_user,
            currency=currency,
            wallet_type='PERSONAL'
        )
    except Wallet.DoesNotExist:
        raise ValueError(f"Receiver does not have a {currency} personal wallet")

    if merchant_wallet.balance < amount:
        raise ValueError(f"Insufficient merchant balance. Available: {merchant_wallet.balance} {currency}")

    if merchant_wallet.is_frozen:
        raise ValueError("Your merchant wallet is frozen. Cannot make payment.")

    if receiver_wallet.is_frozen:
        raise ValueError("Receiver's wallet is frozen. Cannot receive payment.")

    # Perform transfer
    tenant_txn = process_transaction(
        sender_wallet=merchant_wallet,
        receiver_wallet=receiver_wallet,
        amount=amount,
        transaction_type='MERCHANT_PAYMENT',
        user=merchant_user,
        receiver_user=receiver_user,
        sender_merchant=merchant,
        sender_type='MERCHANT',
        receiver_type='USER',
    )

    return tenant_txn
