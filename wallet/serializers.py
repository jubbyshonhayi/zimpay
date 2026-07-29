from rest_framework import serializers
from .models import Wallet


class WalletSerializer(serializers.ModelSerializer):
    """Serializer for unified Wallet model"""
    currency_display = serializers.CharField(source='get_currency_display', read_only=True)
    wallet_type_display = serializers.CharField(source='get_wallet_type_display', read_only=True)

    class Meta:
        model = Wallet
        fields = (
            'id',
            'currency',
            'currency_display',
            'wallet_type',
            'wallet_type_display',
            'balance',
            'total_received',
            'is_frozen',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('id', 'balance', 'total_received', 'created_at', 'updated_at')


class UserWalletsSerializer(serializers.Serializer):
    """Serializer for user's complete wallet information (personal + merchant)"""
    usd_wallet = serializers.SerializerMethodField()
    zwl_wallet = serializers.SerializerMethodField()
    merchant_wallets = serializers.SerializerMethodField()
    is_merchant = serializers.SerializerMethodField()

    def get_usd_wallet(self, obj):
        """Get USD PERSONAL wallet"""
        wallet = obj.wallets.filter(currency='USD', wallet_type='PERSONAL').first()
        return WalletSerializer(wallet).data if wallet else None

    def get_zwl_wallet(self, obj):
        """Get ZWL PERSONAL wallet"""
        wallet = obj.wallets.filter(currency='ZWL', wallet_type='PERSONAL').first()
        return WalletSerializer(wallet).data if wallet else None

    def get_merchant_wallets(self, obj):
        """Get MERCHANT wallets if user is merchant"""
        wallets = obj.wallets.filter(wallet_type='MERCHANT')
        return WalletSerializer(wallets, many=True).data

    def get_is_merchant(self, obj):
        """Check if user is a merchant"""
        return hasattr(obj, 'merchant') and obj.merchant is not None