from decimal import Decimal

from rest_framework import serializers
from .models import LinkedAccount, Merchant
from wallet.serializers import WalletSerializer


class MerchantSerializer(serializers.ModelSerializer):
    """Serializer for Merchant profile"""
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    total_received = serializers.SerializerMethodField()
    wallets = serializers.SerializerMethodField()
    qr_payload = serializers.SerializerMethodField()

    class Meta:
        model = Merchant
        fields = (
            'id',
            'business_name',
            'merchant_id',
            'category',
            'category_display',
            'is_active',
            'total_received',
            'wallets',
            'qr_payload',
            'created_at',
        )
        read_only_fields = ('id', 'merchant_id', 'is_active', 'total_received', 'wallets', 'qr_payload', 'created_at')

    def get_total_received(self, obj):
        return str(obj.get_total_revenue())

    def get_wallets(self, obj):
        wallets = obj.user.wallets.filter(wallet_type='MERCHANT')
        return WalletSerializer(wallets, many=True).data

    def get_qr_payload(self, obj):
        return MerchantQRSerializer(obj).data


class MerchantQRSerializer(serializers.ModelSerializer):
    """Serializer for Merchant QR payload data."""
    type = serializers.CharField(default='merchant')
    id = serializers.CharField(source='merchant_id')

    class Meta:
        model = Merchant
        fields = ('type', 'id', 'merchant_id', 'business_name')
        read_only_fields = ('type', 'id', 'merchant_id', 'business_name')


class MerchantCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating new merchant profile"""

    class Meta:
        model = Merchant
        fields = (
            'business_name',
            'category',
        )

    def validate_business_name(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('Business name is required.')
        return value.strip()

    def create(self, validated_data):
        validated_data['user'] = self.context['request'].user
        return super().create(validated_data)


class MerchantUpdateSerializer(serializers.ModelSerializer):
    """Serializer for updating merchant profile"""

    class Meta:
        model = Merchant
        fields = (
            'business_name',
            'is_active',
        )

    def validate_business_name(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('Business name is required.')
        return value.strip()


class MerchantPaymentSerializer(serializers.Serializer):
    """Serializer for merchant payment requests"""
    merchant_id = serializers.CharField(max_length=20, required=False, allow_blank=True)
    qr_data = serializers.CharField(max_length=500, required=False, allow_blank=True)
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(choices=[('USD', 'USD'), ('ZWL', 'ZWL')])
    transaction_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)

    def validate_transaction_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('PIN must be exactly 4 digits.')
        return value

    def validate_qr_data(self, value):
        """Validate QR data is MERCHANT type."""
        import json

        try:
            qr_payload = json.loads(value)
        except json.JSONDecodeError:
            raise serializers.ValidationError('Invalid QR data format.')

        if str(qr_payload.get('type', '')).upper() != 'MERCHANT':
            raise serializers.ValidationError('This QR code is not for paying a business. Use Send Money for personal transfers.')

        merchant_id = qr_payload.get('id') or qr_payload.get('merchant_id')
        if not merchant_id:
            raise serializers.ValidationError('Invalid QR data: missing id.')

        try:
            Merchant.objects.get(merchant_id=merchant_id)
        except Merchant.DoesNotExist:
            raise serializers.ValidationError('Recipient not found')

        return qr_payload

    def validate_merchant_id(self, value):
        """Validate merchant exists."""
        try:
            Merchant.objects.get(merchant_id=value)
        except Merchant.DoesNotExist:
            raise serializers.ValidationError('Recipient not found')
        return value

    def validate(self, data):
        if not data.get('merchant_id') and not data.get('qr_data'):
            raise serializers.ValidationError('Either merchant_id or qr_data is required.')

        if data.get('merchant_id') and data.get('qr_data'):
            raise serializers.ValidationError('Provide either merchant_id or qr_data, not both.')

        return data


class MerchantWithdrawSerializer(serializers.Serializer):
    """Serializer for merchant withdraw requests to a linked account."""
    linked_account_id = serializers.IntegerField(required=False)
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(choices=[('USD', 'USD'), ('ZWL', 'ZWL')])
    transaction_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)

    def validate_transaction_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('PIN must be exactly 4 digits.')
        return value


class MerchantTransferToPersonalSerializer(serializers.Serializer):
    """Serializer for merchant wallet to personal wallet transfers."""
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(choices=[('USD', 'USD'), ('ZWL', 'ZWL')])
    transaction_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)

    def validate_transaction_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('PIN must be exactly 4 digits.')
        return value


class MerchantDepositSerializer(serializers.Serializer):
    """Serializer for merchant deposit from a linked account."""
    linked_account_id = serializers.IntegerField()
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(choices=[('USD', 'USD'), ('ZWL', 'ZWL')])


class MerchantScanSerializer(serializers.Serializer):
    """Serializer for merchant scan-to-pay (merchant pays a user)."""
    qr_data = serializers.CharField(max_length=500, required=False, allow_blank=True)
    receiver_phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    amount = serializers.DecimalField(max_digits=15, decimal_places=2, min_value=Decimal('0.01'))
    currency = serializers.ChoiceField(choices=[('USD', 'USD'), ('ZWL', 'ZWL')])
    transaction_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)

    def validate_transaction_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('PIN must be exactly 4 digits.')
        return value

    def validate(self, data):
        if not data.get('qr_data') and not data.get('receiver_phone'):
            raise serializers.ValidationError('Provide qr_data or receiver_phone.')
        return data


class LinkedAccountSerializer(serializers.ModelSerializer):
    """Serializer for LinkedAccount (external provider accounts)"""
    provider_display = serializers.CharField(source='get_provider_display', read_only=True)
    currency_display = serializers.CharField(source='get_currency_display', read_only=True)

    class Meta:
        model = LinkedAccount
        fields = (
            'id',
            'provider',
            'provider_display',
            'account_name',
            'account_identifier',
            'currency',
            'currency_display',
            'is_verified',
            'metadata',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('id', 'is_verified', 'created_at', 'updated_at', 'metadata')


class LinkedAccountCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating new linked accounts"""

    class Meta:
        model = LinkedAccount
        fields = (
            'provider',
            'account_name',
            'account_identifier',
            'currency',
        )

    def validate_provider(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('Provider is required.')

        provider = value.strip().upper()
        if provider not in dict(LinkedAccount.PROVIDER_CHOICES):
            raise serializers.ValidationError(
                f'Provider must be one of: {", ".join(dict(LinkedAccount.PROVIDER_CHOICES).keys())}.'
            )
        return provider

    def validate_currency(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError('Currency is required.')

        currency = value.strip().upper()
        if currency not in dict(LinkedAccount.CURRENCY_CHOICES):
            raise serializers.ValidationError(
                f'Currency must be one of: {", ".join(dict(LinkedAccount.CURRENCY_CHOICES).keys())}.'
            )
        return currency

    def validate_account_identifier(self, value):
        """Validate account identifier is not empty"""
        if not value or not value.strip():
            raise serializers.ValidationError('Account identifier is required.')
        return value.strip()

    def validate_account_name(self, value):
        """Validate account name is not empty"""
        if not value or not value.strip():
            raise serializers.ValidationError('Account name is required.')
        return value.strip()

    def validate(self, attrs):
        """Prevent duplicate linked accounts"""
        user = self.context['request'].user

        existing = LinkedAccount.objects.filter(
            user=user,
            provider=attrs['provider'],
            account_identifier=attrs['account_identifier']
        ).exists()

        if existing:
            raise serializers.ValidationError(
                'This account is already linked to your profile.'
            )

        return attrs

    def create(self, validated_data):
        """Create linked account with user from context"""
        user = self.context['request'].user
        return LinkedAccount.objects.create(user=user, **validated_data)
