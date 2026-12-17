from __future__ import annotations

from decimal import Decimal
from typing import Any

from rest_framework import serializers
from .models import Transaction
from core.validators import validate_phone_number_value


class TransactionSerializer(serializers.ModelSerializer[Transaction]):
    """Serializer for transaction display and history"""

    sender_phone = serializers.SerializerMethodField()
    sender_name = serializers.SerializerMethodField()
    receiver_phone = serializers.SerializerMethodField()
    receiver_name = serializers.SerializerMethodField()
    merchant_name = serializers.SerializerMethodField()
    merchant_id = serializers.SerializerMethodField()
    sender_type = serializers.CharField(read_only=True)
    receiver_type = serializers.CharField(read_only=True)
    sender_merchant_id = serializers.SerializerMethodField()
    sender_merchant_name = serializers.SerializerMethodField()
    receiver_merchant_id = serializers.SerializerMethodField()
    receiver_merchant_name = serializers.SerializerMethodField()
    display_type = serializers.SerializerMethodField()
    counterparty_name = serializers.SerializerMethodField()
    counterparty_phone = serializers.SerializerMethodField()
    formatted_summary = serializers.SerializerMethodField()
    transaction_type_display = serializers.CharField(source='get_transaction_type_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    simulation = serializers.SerializerMethodField()
    external_funds_moved = serializers.SerializerMethodField()

    class Meta:
        model = Transaction
        fields = (
            'id',
            'reference',
            'transaction_type',
            'transaction_type_display',
            'sender_phone',
            'sender_name',
            'receiver_phone',
            'receiver_name',
            'merchant_name',
            'merchant_id',
            'sender_type',
            'receiver_type',
            'sender_merchant_id',
            'sender_merchant_name',
            'receiver_merchant_id',
            'receiver_merchant_name',
            'display_type',
            'counterparty_name',
            'counterparty_phone',
            'formatted_summary',
            'amount',
            'currency',
            'status',
            'status_display',
            'simulation',
            'external_funds_moved',
            'created_at',
            'updated_at',
        )
        read_only_fields = (
            'id',
            'reference',
            'created_at',
            'updated_at',
        )

    def get_sender_phone(self, obj: Any) -> str | None:
        """Get sender phone number"""
        return obj.get_sender_display_phone()

    def get_sender_name(self, obj: Any) -> str | None:
        """Get sender full name or merchant name"""
        return obj.get_sender_display_name()

    def get_receiver_phone(self, obj: Any) -> str | None:
        """Get receiver phone number"""
        return obj.get_receiver_display_phone()

    def get_receiver_name(self, obj: Any) -> str | None:
        """Get receiver full name or merchant name"""
        return obj.get_receiver_display_name()

    def get_merchant_name(self, obj: Any) -> str | None:
        if obj.receiver_merchant:
            return obj.receiver_merchant.business_name
        if obj.receiver_wallet and obj.receiver_wallet.wallet_type == 'MERCHANT' and obj.receiver_wallet.merchant:
            return obj.receiver_wallet.merchant.business_name
        return None

    def get_merchant_id(self, obj: Any) -> str | None:
        if obj.receiver_merchant:
            return obj.receiver_merchant.merchant_id
        return None

    def get_sender_merchant_id(self, obj: Any) -> str | None:
        if obj.sender_merchant:
            return obj.sender_merchant.merchant_id
        return None

    def get_sender_merchant_name(self, obj: Any) -> str | None:
        if obj.sender_merchant:
            return obj.sender_merchant.business_name
        return None

    def get_receiver_merchant_id(self, obj: Any) -> str | None:
        if obj.receiver_merchant:
            return obj.receiver_merchant.merchant_id
        return None

    def get_receiver_merchant_name(self, obj: Any) -> str | None:
        if obj.receiver_merchant:
            return obj.receiver_merchant.business_name
        return None

    def _viewer(self):
        """Get the currently logged-in user from request context"""
        request = self.context.get('request') if self.context else None
        return getattr(request, 'user', None)

    def get_display_type(self, obj: Any) -> str:
        viewer = self._viewer()
        if obj.transaction_type == 'SEND' and viewer and obj.receiver_user_id == viewer.id:
            return 'Received'
        if obj.transaction_type == 'MERCHANT_PAYMENT':
            if obj.receiver_merchant and viewer and obj.receiver_merchant.user_id == viewer.id:
                return 'Received'
            if obj.sender_merchant and viewer and obj.sender_merchant.user_id == viewer.id:
                return 'Paid'
            if obj.sender_merchant and viewer and obj.receiver_user_id == viewer.id:
                return 'Received'
        if obj.transaction_type in ('MERCHANT_WITHDRAW', 'MERCHANT_TRANSFER_TO_PERSONAL') and viewer and obj.user_id == viewer.id:
            return 'Merchant Withdraw'
        return {
            'SEND': 'Sent',
            'MERCHANT_PAYMENT': 'Paid',
            'MERCHANT_WITHDRAW': 'Merchant Withdraw',
            'MERCHANT_DEPOSIT': 'Merchant Deposit',
            'MERCHANT_TRANSFER_TO_PERSONAL': 'Transfer to Personal',
            'DEPOSIT': 'Deposited',
            'WITHDRAW': 'Withdrew',
        }.get(obj.transaction_type, obj.transaction_type.title())

    def get_counterparty_name(self, obj: Any) -> str | None:
        viewer = self._viewer()

        if obj.transaction_type == 'SEND':
            if viewer and obj.receiver_user_id == viewer.id:
                return self.get_sender_name(obj)
            return self.get_receiver_name(obj)

        if obj.transaction_type == 'MERCHANT_PAYMENT':
            if obj.sender_merchant:
                if viewer and obj.sender_merchant.user_id == viewer.id:
                    return self.get_receiver_name(obj)
                return obj.sender_merchant.business_name
            if obj.receiver_merchant and viewer and obj.receiver_merchant.user_id == viewer.id:
                return self.get_sender_name(obj)
            return self.get_merchant_name(obj)

        if obj.transaction_type == 'MERCHANT_TRANSFER_TO_PERSONAL':
            return 'Personal wallet'

        if obj.transaction_type == 'MERCHANT_WITHDRAW':
            return 'Linked account'

        return None

    def get_counterparty_phone(self, obj: Any) -> str | None:
        viewer = self._viewer()
        if obj.transaction_type == 'SEND':
            if viewer and obj.receiver_user_id == viewer.id:
                return self.get_sender_phone(obj)
            return self.get_receiver_phone(obj)
        return None

    def get_formatted_summary(self, obj: Any) -> str:
        """Generate human-readable transaction summary"""
        if obj.description:
            return obj.description

        amount = f"{obj.currency} {obj.amount}"
        display_type = self.get_display_type(obj)
        counterparty = self.get_counterparty_name(obj)

        if display_type == 'Received':
            return f"Received {amount} from {counterparty or 'Unknown'}"
        if display_type in ('Sent', 'Paid') and counterparty:
            return f"{display_type} {amount} to {counterparty}"
        if display_type == 'Merchant Withdraw':
            return f"Merchant withdrew {amount}"
        return f"{display_type} {amount}"

    def get_simulation(self, obj: Any) -> bool:
        return bool((obj.metadata or {}).get('simulation', False))

    def get_external_funds_moved(self, obj: Any) -> bool | None:
        value = (obj.metadata or {}).get('external_funds_moved')
        return value if isinstance(value, bool) else None


class SendMoneySerializer(serializers.Serializer):
    """Serializer for sending money between users"""
    receiver_phone = serializers.CharField(max_length=15, required=False, allow_blank=True)
    qr_data = serializers.CharField(max_length=500, required=False, allow_blank=True)
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(choices=['USD', 'ZWL'])
    transaction_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)

    def validate_transaction_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('PIN must be exactly 4 digits.')
        return value

    def validate_qr_data(self, value):
        """Validate QR data is USER type."""
        import json
        from accounts.models import User

        try:
            qr_payload = json.loads(value)
        except json.JSONDecodeError:
            raise serializers.ValidationError('Invalid QR data format.')

        if qr_payload.get('type') != 'USER':
            raise serializers.ValidationError('This QR code is not for sending money. Use Pay Business for merchant payments.')

        user_id = qr_payload.get('id')
        if not user_id:
            raise serializers.ValidationError('Invalid QR data: missing id.')

        try:
            user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            raise serializers.ValidationError('User not found.')

        return qr_payload

    def validate_receiver_phone(self, value):
        """Validate receiver exists and normalize phone number."""
        from accounts.models import User

        try:
            normalized_phone = validate_phone_number_value(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))

        if not User.objects.filter(phone_number=normalized_phone).exists():
            raise serializers.ValidationError('Recipient not found')

        return normalized_phone

    def validate(self, attrs):
        """Additional validations"""
        if not attrs.get('receiver_phone') and not attrs.get('qr_data'):
            raise serializers.ValidationError('Either receiver_phone or qr_data is required.')

        if attrs.get('receiver_phone') and attrs.get('qr_data'):
            raise serializers.ValidationError('Provide either receiver_phone or qr_data, not both.')

        request = self.context.get('request')
        if request:
            from accounts.models import User

            if attrs.get('receiver_phone') and request.user.phone_number == attrs.get('receiver_phone'):
                raise serializers.ValidationError('Cannot send money to yourself')

            if attrs.get('qr_data'):
                qr_payload = attrs['qr_data']
                try:
                    user = User.objects.get(id=qr_payload['id'])
                except User.DoesNotExist:
                    raise serializers.ValidationError('User not found.')
                if user == request.user:
                    raise serializers.ValidationError('Cannot send money to yourself')

        return attrs


class DepositSerializer(serializers.Serializer):
    """Serializer for depositing money to wallet"""
    linked_account_id = serializers.IntegerField()
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(choices=['USD', 'ZWL'])


class WithdrawSerializer(serializers.Serializer):
    """Serializer for withdrawing money from wallet"""
    linked_account_id = serializers.IntegerField()
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(choices=['USD', 'ZWL'])
    transaction_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)

    def validate_transaction_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('PIN must be exactly 4 digits.')
        return value
