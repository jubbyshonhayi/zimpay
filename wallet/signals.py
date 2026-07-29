from django.db.models.signals import post_save
from django.dispatch import receiver
from django.contrib.auth import get_user_model
from decimal import Decimal
from .models import Wallet
from .services import ensure_default_personal_wallets

User = get_user_model()


@receiver(post_save, sender=User)
def create_user_personal_wallets(sender, instance, created, **kwargs):
    """
    Create USD and ZWL PERSONAL wallets for new users.
    """
    if created:
        ensure_default_personal_wallets(instance)