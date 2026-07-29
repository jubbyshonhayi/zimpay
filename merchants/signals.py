from django.db.models.signals import post_save
from django.dispatch import receiver
from .models import Merchant
from wallet.services import ensure_merchant_wallets


@receiver(post_save, sender=Merchant)
def create_merchant_wallets(sender, instance, created, **kwargs):
    """
    Create USD and ZWL MERCHANT wallets when a Merchant is created.
    """
    if created:
        ensure_merchant_wallets(instance)