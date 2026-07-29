from django.db import models
from django.conf import settings
import uuid

class Merchant(models.Model):
    """
    Merchant profile for users who want to accept business payments.
    When created, MerchantWallet instances are automatically created.
    """
    CATEGORY_CHOICES = (
        ('RETAIL', 'Retail'),
        ('FOOD', 'Food & Beverage'),
        ('SERVICES', 'Services'),
        ('TECHNOLOGY', 'Technology'),
        ('HEALTHCARE', 'Healthcare'),
        ('EDUCATION', 'Education'),
        ('OTHER', 'Other'),
    )

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='merchant')
    business_name = models.CharField(max_length=255)
    merchant_id = models.CharField(max_length=20, unique=True, db_index=True)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, blank=True, null=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=['merchant_id']),
            models.Index(fields=['user']),
        ]

    def __str__(self):
        return f"{self.business_name} ({self.merchant_id})"

    def save(self, *args, **kwargs):
        if not self.merchant_id:
            # Generate unique merchant ID
            while True:
                merchant_id = f"M{uuid.uuid4().hex[:8].upper()}"
                if not Merchant.objects.filter(merchant_id=merchant_id).exists():
                    self.merchant_id = merchant_id
                    break
        super().save(*args, **kwargs)

    def get_total_revenue(self):
        """Calculate total revenue across all merchant wallets"""
        from decimal import Decimal
        total = Decimal('0.00')
        from wallet.models import Wallet
        for wallet in Wallet.objects.filter(user=self.user, wallet_type='MERCHANT'):
            total += wallet.total_received
        return total


class LinkedAccount(models.Model):
    """
    Represents an external account linked to a user's personal wallet.
    This could be EcoCash, Bank, OneMoney, etc.
    
    Currently uses mock implementation - designed for extensibility.
    """
    PROVIDER_CHOICES = (
        ('ECOCASH', 'EcoCash'),
        ('BANK', 'Bank Account'),
        ('ONEMONEY', 'OneMoney'),
    )

    CURRENCY_CHOICES = (
        ('USD', 'USD'),
        ('ZWL', 'ZWL'),
    )

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='linked_accounts')
    provider = models.CharField(max_length=20, choices=PROVIDER_CHOICES)
    account_name = models.CharField(max_length=255, help_text="Name associated with the account")
    
    # Flexible field for account identifier (phone for EcoCash, account number for Bank, etc.)
    account_identifier = models.CharField(
        max_length=100, 
        help_text="Phone number, account number, or other provider-specific identifier"
    )
    
    currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, default='USD')
    is_verified = models.BooleanField(default=False, help_text="Whether the account has been verified")
    
    # Metadata for provider-specific fields (stored as JSON for extensibility)
    metadata = models.JSONField(default=dict, blank=True, help_text="Provider-specific metadata")
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('user', 'provider', 'account_identifier')
        indexes = [
            models.Index(fields=['user', 'provider']),
            models.Index(fields=['user', '-created_at']),
        ]

    def __str__(self):
        return f"{self.user.phone_number} - {self.get_provider_display()} - {self.account_identifier}"





