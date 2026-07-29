from django.db import models
from django.conf import settings
from django.core.validators import MinValueValidator
from decimal import Decimal

User = settings.AUTH_USER_MODEL


class Wallet(models.Model):
    """
    Unified wallet model for both personal and merchant wallets.
    
    - PERSONAL wallets: used for SEND, RECEIVE, DEPOSIT, WITHDRAW
    - MERCHANT wallets: used for MERCHANT_PAYMENT (receiving), MERCHANT_WITHDRAW (sending to personal)
    
    When a user registers: (USD, PERSONAL) + (ZWL, PERSONAL) are created automatically.
    When a user becomes a merchant: (USD, MERCHANT) + (ZWL, MERCHANT) are created automatically.
    """
    CURRENCY_CHOICES = (
        ('USD', 'USD'),
        ('ZWL', 'ZWL'),
    )
    WALLET_TYPE_CHOICES = (
        ('PERSONAL', 'Personal'),
        ('MERCHANT', 'Merchant'),
    )

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='wallets')
    currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES)
    wallet_type = models.CharField(max_length=10, choices=WALLET_TYPE_CHOICES, default='PERSONAL')
    balance = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))]
    )
    is_frozen = models.BooleanField(default=False)
    qr_code = models.CharField(max_length=255, unique=True, null=True, blank=True, help_text="QR code for receiving money")
    total_received = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Total amount ever received (used for merchant wallets)"
    )
    # Only set for MERCHANT wallets
    merchant = models.ForeignKey(
        'merchants.Merchant',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='merchant_wallets'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('user', 'currency', 'wallet_type')
        indexes = [
            models.Index(fields=['user', 'currency', 'wallet_type']),
            models.Index(fields=['user', 'wallet_type']),
            models.Index(fields=['user', '-created_at']),
            models.Index(fields=['wallet_type']),
            models.Index(fields=['qr_code']),
        ]

    def __str__(self):
        prefix = f"{self.user.display_name}'s {self.currency}"
        if self.wallet_type == 'MERCHANT' and hasattr(self, 'merchant') and self.merchant:
            prefix = f"{self.merchant.business_name}'s {self.currency}"
        return f"{prefix} {self.get_wallet_type_display()} Wallet - {self.balance}"