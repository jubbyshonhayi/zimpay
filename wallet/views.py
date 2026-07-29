import logging

from rest_framework import permissions
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from .models import Wallet
from .serializers import WalletSerializer, UserWalletsSerializer
from core.responses import success_response, error_response, not_found_response

logger = logging.getLogger('zim_pay.wallet')


class PersonalWalletListView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get all PERSONAL wallets for authenticated user.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        wallets = request.user.wallets.filter(wallet_type='PERSONAL').order_by('currency')
        serializer = WalletSerializer(wallets, many=True)
        return success_response(
            {
                'wallets': serializer.data,
                'total_wallets': wallets.count()
            },
            message="Personal wallets retrieved"
        )


class PersonalWalletDetailView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get a specific PERSONAL wallet by currency.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, currency):
        try:
            wallet = request.user.wallets.get(currency=currency, wallet_type='PERSONAL')
            serializer = WalletSerializer(wallet)
            return success_response(
                serializer.data,
                message=f"Personal {currency} wallet retrieved"
            )
        except Wallet.DoesNotExist:
            return not_found_response(f"Personal {currency} wallet")


class UserWalletsView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get comprehensive wallet information for current user.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        serializer = UserWalletsSerializer(request.user)
        return success_response(
            serializer.data,
            message="User wallets retrieved"
        )


class PersonalWalletBalanceView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'transactions'
    """
    Get quick balance view for a specific PERSONAL wallet currency.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, currency):
        try:
            wallet = request.user.wallets.get(currency=currency, wallet_type='PERSONAL')
            return success_response(
                {
                    'currency': currency,
                    'balance': str(wallet.balance),
                    'is_frozen': wallet.is_frozen
                },
                message="Balance retrieved"
            )
        except Wallet.DoesNotExist:
            return not_found_response(f"Personal {currency} wallet")