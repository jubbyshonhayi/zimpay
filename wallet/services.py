from decimal import Decimal
from django.db import transaction
from .models import Wallet


def lock_wallets_in_pk_order(wallet_queryset):
    """Lock a wallet queryset in the global ascending-primary-key order."""
    return list(wallet_queryset.select_for_update().order_by('pk'))


def get_user_personal_wallets(user):
    """Return all PERSONAL wallets for the given user."""
    return user.wallets.filter(wallet_type='PERSONAL').order_by('currency')


def get_personal_wallet_by_currency(user, currency):
    """Return a specific PERSONAL wallet for the user, if available."""
    return Wallet.objects.filter(user=user, currency=currency, wallet_type='PERSONAL').first()


def get_merchant_wallet_by_currency(merchant, currency):
    """Return a specific MERCHANT wallet for a merchant, if available."""
    return Wallet.objects.filter(merchant=merchant, currency=currency, wallet_type='MERCHANT').first()


def ensure_default_personal_wallets(user):
    """Ensure every user has USD and ZWL PERSONAL wallets."""
    with transaction.atomic():
        Wallet.objects.get_or_create(user=user, currency='USD', wallet_type='PERSONAL', defaults={'balance': Decimal('0.00')})
        Wallet.objects.get_or_create(user=user, currency='ZWL', wallet_type='PERSONAL', defaults={'balance': Decimal('0.00')})


def ensure_merchant_wallets(merchant):
    """Provision merchant wallets during creation, outside financial transactions."""
    with transaction.atomic():
        Wallet.objects.get_or_create(
            user=merchant.user,
            currency='USD',
            wallet_type='MERCHANT',
            defaults={'balance': Decimal('0.00'), 'merchant': merchant, 'total_received': Decimal('0.00')}
        )
        Wallet.objects.get_or_create(
            user=merchant.user,
            currency='ZWL',
            wallet_type='MERCHANT',
            defaults={'balance': Decimal('0.00'), 'merchant': merchant, 'total_received': Decimal('0.00')}
        )