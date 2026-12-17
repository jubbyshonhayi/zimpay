from django.db import models
from django.conf import settings
from wallet.models import Wallet

User = settings.AUTH_USER_MODEL


class IdempotencyRecord(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='idempotency_records',
    )
    operation = models.CharField(max_length=64)
    key = models.CharField(max_length=128)
    request_hash = models.CharField(max_length=64)
    transaction = models.OneToOneField(
        'Transaction',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='idempotency_record',
    )
    response_data = models.JSONField(default=dict, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=('user', 'operation', 'key'),
                name='uniq_user_operation_idempotency_key',
            )
        ]


class Transaction(models.Model):
    STATUS_CHOICES = (
        ('PENDING', 'Pending'),
        ('SUCCESS', 'Success'),
        ('FAILED', 'Failed'),
    )

    TYPE_CHOICES = (
        ('TRANSFER', 'Transfer'),
        ('SEND', 'Send Money'),
        ('RECEIVE', 'Receive Money'),
        ('DEPOSIT', 'Deposit'),
        ('WITHDRAW', 'Withdraw'),
        ('WITHDRAWAL', 'Withdrawal'),
        ('MERCHANT_PAYMENT', 'Merchant Payment'),
        ('MERCHANT_TO_PERSONAL', 'Transfer to Personal'),
        ('MERCHANT_TRANSFER_TO_PERSONAL', 'Transfer to Personal'),
        ('MERCHANT_DEPOSIT', 'Merchant Deposit'),
        ('MERCHANT_WITHDRAW', 'Merchant Withdraw'),
    )

    CURRENCY_CHOICES = (
        ('USD', 'USD'),
        ('ZWL', 'ZWL'),
    )

    # User references for queries and accountability
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='transactions',
        null=True,
        blank=True,
        help_text="Primary user associated with this transaction"
    )
    sender_user = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name='sent_money_transactions',
        null=True,
        blank=True,
        help_text="User who initiated the transaction"
    )
    receiver_user = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name='received_money_transactions',
        null=True,
        blank=True,
        help_text="User who receives the transaction"
    )

    # Unified wallet references using Wallet model with wallet_type
    sender_wallet = models.ForeignKey(
        Wallet,
        on_delete=models.PROTECT,
        related_name='outgoing_transactions',
        null=True,
        blank=True,
        help_text="Wallet money is sent FROM"
    )
    receiver_wallet = models.ForeignKey(
        Wallet,
        on_delete=models.PROTECT,
        related_name='incoming_transactions',
        null=True,
        blank=True,
        help_text="Wallet money is sent TO"
    )

    # Merchant reference for merchant payments
    receiver_merchant = models.ForeignKey(
        'merchants.Merchant',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='transactions',
        help_text="Merchant associated with this transaction (for MERCHANT_PAYMENT only)"
    )

    sender_merchant = models.ForeignKey(
        'merchants.Merchant',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sender_transactions',
        help_text="Merchant associated with this transaction when funds are sent from a merchant wallet"
    )

    sender_type = models.CharField(
        max_length=20,
        choices=(('USER', 'User'), ('MERCHANT', 'Merchant')),
        null=True,
        blank=True,
        help_text='Type of sender (USER or MERCHANT)'
    )

    receiver_type = models.CharField(
        max_length=20,
        choices=(('USER', 'User'), ('MERCHANT', 'Merchant')),
        null=True,
        blank=True,
        help_text='Type of receiver (USER or MERCHANT)'
    )

    # Transaction details
    amount = models.DecimalField(max_digits=15, decimal_places=2)
    currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES)
    transaction_type = models.CharField(max_length=50, choices=TYPE_CHOICES)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='PENDING')

    
    description = models.CharField(
        max_length=255,
        blank=True,
        help_text="Human-readable description"
    )

    # Unique identifier for tracking
    reference = models.CharField(max_length=100, unique=True, db_index=True)

    # Metadata for extensibility (e.g., provider info for deposits)
    metadata = models.JSONField(default=dict, blank=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', '-created_at']),
            models.Index(fields=['sender_user', '-created_at']),
            models.Index(fields=['reference']),
            models.Index(fields=['status', '-created_at']),
        ]

    def __str__(self):
        return f"{self.reference} - {self.get_transaction_type_display()} - {self.status}"

    def get_receiver_name(self):
        """Return a readable receiver name for admin/UI."""
        if self.receiver_merchant:
            return getattr(self.receiver_merchant, 'business_name', 'Unknown')
        if self.receiver_user:
            return getattr(self.receiver_user, 'display_name', str(self.receiver_user))
        if self.receiver_wallet and getattr(self.receiver_wallet, 'user', None):
            return getattr(self.receiver_wallet.user, 'display_name', str(self.receiver_wallet.user))
        return 'Unknown'

    def get_sender_name(self):
        """Return a readable sender name for admin/UI."""
        if self.sender_user:
            return getattr(self.sender_user, 'display_name', str(self.sender_user))
        if self.sender_wallet and getattr(self.sender_wallet, 'merchant', None):
            return getattr(self.sender_wallet.merchant, 'business_name', 'Unknown')
        if self.sender_wallet and getattr(self.sender_wallet, 'user', None):
            return getattr(self.sender_wallet.user, 'display_name', str(self.sender_wallet.user))
        return 'Unknown'

    def get_sender_display_name(self):
        """Return sender display name for UI, including merchant business name when appropriate."""
        if self.sender_merchant:
            return self.sender_merchant.business_name
        if self.sender_user:
            return self.sender_user.display_name
        if self.sender_wallet and self.sender_wallet.wallet_type == 'MERCHANT' and self.sender_wallet.merchant:
            return self.sender_wallet.merchant.business_name
        if self.sender_wallet and self.sender_wallet.user:
            return self.sender_wallet.user.display_name
        return None

    def get_sender_display_phone(self):
        """Return sender display phone for UI, including merchant owner phone when appropriate."""
        if self.sender_merchant or (
            self.sender_wallet and self.sender_wallet.wallet_type == 'MERCHANT'
        ):
            return None
        if self.sender_user and getattr(self.sender_user, 'phone_number', None):
            return self.sender_user.phone_number
        if self.sender_wallet and self.sender_wallet.user and getattr(self.sender_wallet.user, 'phone_number', None):
            return self.sender_wallet.user.phone_number
        return None

    def get_receiver_display_name(self):
        """Return receiver display name for UI, including merchant business name when appropriate."""
        if self.receiver_merchant:
            return self.receiver_merchant.business_name
        if self.receiver_user:
            return self.receiver_user.display_name
        if self.receiver_wallet and self.receiver_wallet.wallet_type == 'MERCHANT' and self.receiver_wallet.merchant:
            return self.receiver_wallet.merchant.business_name
        if self.receiver_wallet and self.receiver_wallet.user:
            return self.receiver_wallet.user.display_name
        return None

    def get_receiver_display_phone(self):
        """Return receiver display phone for UI, using merchant owner phone where available."""
        if self.receiver_merchant or (
            self.receiver_wallet and self.receiver_wallet.wallet_type == 'MERCHANT'
        ):
            return None
        if self.receiver_user and getattr(self.receiver_user, 'phone_number', None):
            return self.receiver_user.phone_number
        if self.receiver_wallet and self.receiver_wallet.user and getattr(self.receiver_wallet.user, 'phone_number', None):
            return self.receiver_wallet.user.phone_number
        return None

    def get_display_description(self):
        """Generate human-readable transaction description"""
        if self.transaction_type == 'SEND':
            receiver_name = self.receiver_user.display_name if self.receiver_user else 'Unknown'
            return f"Sent {self.currency} {self.amount} → {receiver_name}"

        elif self.transaction_type == 'DEPOSIT':
            if self.receiver_wallet and self.receiver_wallet.wallet_type == 'MERCHANT':
                merchant_name = self.receiver_merchant.business_name if self.receiver_merchant else 'Merchant'
                return f"Merchant deposit {self.currency} {self.amount} → {merchant_name}"
            return f"Deposited {self.currency} {self.amount}"

        elif self.transaction_type in ('WITHDRAW', 'WITHDRAWAL'):
            return f"Withdrew {self.currency} {self.amount}"

        elif self.transaction_type == 'TRANSFER':
            receiver_name = self.receiver_user.display_name if self.receiver_user else 'Unknown'
            return f"Transferred {self.currency} {self.amount} → {receiver_name}"

        elif self.transaction_type == 'MERCHANT_PAYMENT':
            if self.sender_merchant and self.receiver_user:
                return f"Merchant paid {self.currency} {self.amount} → {self.receiver_user.display_name}"
            merchant_name = self.receiver_merchant.business_name if self.receiver_merchant else 'Unknown'
            return f"Paid {self.currency} {self.amount} → {merchant_name}"

        elif self.transaction_type == 'MERCHANT_DEPOSIT':
            merchant_name = self.receiver_merchant.business_name if self.receiver_merchant else 'Merchant'
            return f"Merchant deposit {self.currency} {self.amount} → {merchant_name}"

        elif self.transaction_type == 'MERCHANT_WITHDRAW':
            return f"Merchant withdraw {self.currency} {self.amount}"

        elif self.transaction_type in ('MERCHANT_TO_PERSONAL', 'MERCHANT_TRANSFER_TO_PERSONAL'):
            return f"Transfer to personal {self.currency} {self.amount}"

        return f"{self.get_transaction_type_display()}: {self.currency} {self.amount}"

    def clean(self):
        """Validate transaction consistency"""
        from django.core.exceptions import ValidationError
        from decimal import Decimal

        if self.amount <= Decimal('0'):
            raise ValidationError("Transaction amount must be positive")

        if self.transaction_type == 'SEND':
            if not self.sender_user or not self.receiver_user:
                raise ValidationError("SEND transactions must have sender_user and receiver_user")
            if not self.sender_wallet or not self.receiver_wallet:
                raise ValidationError("SEND transactions must have both wallets")
            if self.sender_wallet.wallet_type != 'PERSONAL' or self.receiver_wallet.wallet_type != 'PERSONAL':
                raise ValidationError("SEND transactions must use PERSONAL wallets")
            if self.sender_wallet.user != self.sender_user:
                raise ValidationError("Sender wallet must belong to sender_user")
            if self.receiver_wallet.user != self.receiver_user:
                raise ValidationError("Receiver wallet must belong to receiver_user")
            if self.sender_wallet.user == self.receiver_wallet.user:
                raise ValidationError("Cannot send money to yourself")
            if self.sender_wallet.currency != self.receiver_wallet.currency:
                raise ValidationError("Cross-currency transfers are not allowed")
            if self.receiver_merchant:
                raise ValidationError("SEND transactions cannot have merchant references")

        elif self.transaction_type == 'DEPOSIT':
            if not self.receiver_wallet:
                raise ValidationError("DEPOSIT transactions must have a receiver wallet")
            if self.receiver_wallet.wallet_type == 'PERSONAL':
                if not self.receiver_user:
                    raise ValidationError("DEPOSIT transactions to personal wallets must have receiver_user")
                if self.receiver_wallet.user != self.receiver_user:
                    raise ValidationError("Receiver wallet must belong to receiver_user")
            elif self.receiver_wallet.wallet_type == 'MERCHANT':
                if not self.receiver_merchant:
                    raise ValidationError("DEPOSIT transactions to merchant wallets must have receiver_merchant")
                if self.receiver_wallet.user != self.receiver_merchant.user:
                    raise ValidationError("Receiver wallet must belong to receiver_merchant user")
            else:
                raise ValidationError("DEPOSIT transactions must use PERSONAL or MERCHANT wallets")
            if self.sender_wallet or self.sender_user:
                raise ValidationError("DEPOSIT transactions cannot have sender references")

        elif self.transaction_type in ('WITHDRAW', 'WITHDRAWAL'):
            if not self.sender_user:
                raise ValidationError("WITHDRAW transactions must have sender_user")
            if not self.sender_wallet:
                raise ValidationError("WITHDRAW transactions must have sender wallet")
            if self.sender_wallet.wallet_type not in ('PERSONAL', 'MERCHANT'):
                raise ValidationError("WITHDRAW transactions must use PERSONAL or MERCHANT wallets")
            if self.receiver_wallet or self.receiver_user or self.receiver_merchant:
                raise ValidationError("WITHDRAW transactions cannot have receiver or merchant references")
            if self.sender_wallet.wallet_type == 'MERCHANT' and not self.sender_merchant:
                raise ValidationError("Withdrawals from merchant wallets must include sender_merchant")

        elif self.transaction_type == 'TRANSFER':
            if not self.sender_user or not self.receiver_user:
                raise ValidationError("TRANSFER transactions must have sender_user and receiver_user")
            if not self.sender_wallet or not self.receiver_wallet:
                raise ValidationError("TRANSFER transactions must have sender and receiver wallets")
            if self.sender_wallet.currency != self.receiver_wallet.currency:
                raise ValidationError("Cross-currency transfers are not allowed")
            if self.sender_wallet.wallet_type == 'PERSONAL' and self.receiver_wallet.wallet_type != 'PERSONAL':
                raise ValidationError("Personal transfers must send to personal wallets")
            if self.sender_wallet.wallet_type == 'MERCHANT' and self.receiver_wallet.wallet_type != 'PERSONAL':
                raise ValidationError("Merchant transfers must send to personal wallets")
            if self.sender_wallet.user != self.sender_user:
                raise ValidationError("Sender wallet must belong to sender_user")
            if self.receiver_wallet.user != self.receiver_user:
                raise ValidationError("Receiver wallet must belong to receiver_user")
            if self.sender_wallet.wallet_type == 'MERCHANT' and not self.sender_merchant:
                raise ValidationError("Transfers from merchant wallets must include sender_merchant")
            if self.sender_wallet.wallet_type == 'PERSONAL' and self.sender_user == self.receiver_user:
                raise ValidationError("Cannot send money to yourself")

        elif self.transaction_type == 'MERCHANT_PAYMENT':
            if not self.sender_user:
                raise ValidationError("MERCHANT_PAYMENT must have sender_user")
            if not self.sender_wallet or not self.receiver_wallet:
                raise ValidationError("MERCHANT_PAYMENT must have sender and receiver wallets")
            if self.sender_wallet.wallet_type == 'PERSONAL':
                if self.receiver_wallet.wallet_type != 'MERCHANT':
                    raise ValidationError("MERCHANT_PAYMENT receiver wallet must be MERCHANT when sending from a personal wallet")
                if not self.receiver_merchant:
                    raise ValidationError("MERCHANT_PAYMENT must have receiver_merchant")
                if self.receiver_wallet.merchant_id != self.receiver_merchant.pk:
                    raise ValidationError("Receiver wallet must belong to receiver_merchant")
                if self.receiver_user:
                    raise ValidationError("MERCHANT_PAYMENT cannot have personal receiver references")
                if self.sender_wallet.user != self.sender_user:
                    raise ValidationError("Sender wallet must belong to sender_user")
                if self.sender_wallet.wallet_type == 'PERSONAL' and self.receiver_wallet.user == self.sender_user:
                    raise ValidationError("Cannot pay your own merchant account")
            elif self.sender_wallet.wallet_type == 'MERCHANT':
                if not self.sender_merchant:
                    raise ValidationError("MERCHANT_PAYMENT from a merchant wallet must include sender_merchant")
                if self.sender_wallet.user != self.sender_user:
                    raise ValidationError("Sender wallet must belong to sender_user")
                if self.sender_merchant.user != self.sender_user:
                    raise ValidationError("Sender merchant must belong to sender_user")
                if self.sender_wallet.merchant_id != self.sender_merchant.pk:
                    raise ValidationError("Sender wallet must belong to sender_merchant")
                if self.receiver_wallet.wallet_type == 'PERSONAL':
                    if not self.receiver_user:
                        raise ValidationError("MERCHANT_PAYMENT to a personal wallet must have receiver_user")
                    if self.receiver_merchant:
                        raise ValidationError("MERCHANT_PAYMENT to a personal wallet cannot have receiver_merchant")
                    if self.receiver_wallet.user != self.receiver_user:
                        raise ValidationError("Receiver wallet must belong to receiver_user")
                elif self.receiver_wallet.wallet_type == 'MERCHANT':
                    if not self.receiver_merchant:
                        raise ValidationError("MERCHANT_PAYMENT to a merchant wallet must include receiver_merchant")
                    if self.receiver_user:
                        raise ValidationError("MERCHANT_PAYMENT to a merchant wallet cannot have receiver_user")
                    if self.receiver_wallet.user != self.receiver_merchant.user:
                        raise ValidationError("Receiver wallet must belong to receiver_merchant")
                    if self.receiver_wallet.merchant_id != self.receiver_merchant.pk:
                        raise ValidationError("Receiver wallet must belong to receiver_merchant")
                    if self.sender_merchant == self.receiver_merchant:
                        raise ValidationError("Cannot pay your own merchant account")
                else:
                    raise ValidationError("MERCHANT_PAYMENT receiver wallet must be PERSONAL or MERCHANT")
            else:
                raise ValidationError("MERCHANT_PAYMENT sender wallet must be PERSONAL or MERCHANT")
            if self.sender_wallet.currency != self.receiver_wallet.currency:
                raise ValidationError("Cross-currency merchant payments are not allowed")

        elif self.transaction_type == 'MERCHANT_DEPOSIT':
            if not self.receiver_merchant:
                raise ValidationError("MERCHANT_DEPOSIT must have receiver_merchant")
            if not self.receiver_wallet:
                raise ValidationError("MERCHANT_DEPOSIT must have receiver wallet")
            if self.receiver_wallet.wallet_type != 'MERCHANT':
                raise ValidationError("MERCHANT_DEPOSIT receiver wallet must be MERCHANT")
            if self.receiver_wallet.user != self.receiver_merchant.user:
                raise ValidationError("Receiver wallet must belong to receiver_merchant user")
            if self.sender_wallet or self.sender_merchant:
                raise ValidationError("MERCHANT_DEPOSIT cannot have sender wallet or sender merchant")

        elif self.transaction_type == 'MERCHANT_WITHDRAW':
            if not self.sender_user:
                raise ValidationError("MERCHANT_WITHDRAW must have sender_user (merchant owner)")
            if not self.sender_wallet:
                raise ValidationError("MERCHANT_WITHDRAW must have sender wallet")
            if self.sender_wallet.wallet_type != 'MERCHANT':
                raise ValidationError("MERCHANT_WITHDRAW sender wallet must be MERCHANT")
            if not self.sender_merchant:
                raise ValidationError("MERCHANT_WITHDRAW must include sender_merchant")
            if self.receiver_wallet or self.receiver_user or self.receiver_merchant:
                raise ValidationError("MERCHANT_WITHDRAW to linked account cannot have receiver references")

        elif self.transaction_type in ('MERCHANT_TO_PERSONAL', 'MERCHANT_TRANSFER_TO_PERSONAL'):
            if not self.sender_user:
                raise ValidationError("MERCHANT transfer must have sender_user (merchant owner)")
            if not self.sender_wallet or not self.receiver_wallet:
                raise ValidationError("MERCHANT transfer must have sender and receiver wallets")
            if self.sender_wallet.wallet_type != 'MERCHANT':
                raise ValidationError("MERCHANT transfer sender wallet must be MERCHANT")
            if self.receiver_wallet.wallet_type != 'PERSONAL':
                raise ValidationError("MERCHANT transfer receiver wallet must be PERSONAL")
            if self.receiver_user and self.receiver_user != self.sender_user:
                raise ValidationError("Merchant owner must withdraw to own personal wallet")
            if self.receiver_wallet.user != self.sender_user:
                raise ValidationError("Can only withdraw to own personal wallet")
            if self.receiver_merchant:
                raise ValidationError("MERCHANT_WITHDRAW cannot have merchant references")
            if self.sender_wallet.currency != self.receiver_wallet.currency:
                raise ValidationError("Cross-currency merchant withdrawals are not allowed")

    def save(self, *args, **kwargs):
        """Prevent modification of successful transactions and generate description"""
        if self.pk:
            old = Transaction.objects.get(pk=self.pk)
            if old.status == 'SUCCESS' and self.status != 'SUCCESS':
                raise ValueError("Cannot modify a successful transaction")

        # Generate human-readable description
        if not self.description:
            self.description = self.get_display_description()

        self.full_clean()
        super().save(*args, **kwargs)
