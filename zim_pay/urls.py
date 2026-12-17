"""
URL configuration for zim_pay project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.0/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import path

# Auth views
from accounts.views import (
    RegisterView,
    LoginView,
    CurrentUserView,
    CurrentUserQRView,
    QRCodeLookupView,
    LogoutView,
    SetPinView,
    ChangePinView,
    UserLookupView,
)

# Wallet views
from wallet.views import (
    PersonalWalletListView,
    PersonalWalletDetailView,
    UserWalletsView,
    PersonalWalletBalanceView
)

# Transaction views
from transactions.views import (
    SendMoneyView,
    CancelSendMoneyView,
    DepositMoneyView,
    WithdrawMoneyView,
    TransactionListView,
    TransactionDetailView
)

# LinkedAccount views
from merchants.views import (
    LinkedAccountListView,
    LinkedAccountCreateView,
    LinkedAccountDetailView,
    LinkedAccountUpdateView,
    LinkedAccountDeleteView,
    LinkedAccountsByProviderView,
    MerchantCreateView,
    MerchantDetailView,
    MerchantLookupView,
    MerchantPaymentView,
    MerchantWithdrawView,
    MerchantTransferToPersonalView,
    MerchantDepositView,
    MerchantScanToPayView,
    MerchantTransactionsView,
    MerchantSummaryView,
    MerchantQRView,
    MerchantSettingsView
)

urlpatterns = [
    path('admin/', admin.site.urls),
    
    # ============ AUTH ENDPOINTS ============
    path('api/auth/register/', RegisterView.as_view(), name='register'),
    path('api/auth/login/', LoginView.as_view(), name='login'),
    path('api/auth/logout/', LogoutView.as_view(), name='logout'),
    path('api/auth/me/', CurrentUserView.as_view(), name='current-user'),
    path('api/auth/pin/set/', SetPinView.as_view(), name='set-pin'),
    path('api/auth/pin/change/', ChangePinView.as_view(), name='change-pin'),
    path('api/users/me/qr/', CurrentUserQRView.as_view(), name='current-user-qr'),
    path('api/qr/lookup/', QRCodeLookupView.as_view(), name='qr-lookup'),
    path('api/users/lookup/', UserLookupView.as_view(), name='user-lookup'),
    path('api/merchants/lookup/', MerchantLookupView.as_view(), name='merchant-lookup'),
    
    # ============ WALLET ENDPOINTS ============
    path('api/wallets/personal/', PersonalWalletListView.as_view(), name='personal-wallet-list'),
    path('api/wallets/all/', UserWalletsView.as_view(), name='user-wallets'),
    path('api/wallets/personal/<str:currency>/', PersonalWalletDetailView.as_view(), name='personal-wallet-detail'),
    path('api/wallets/personal/<str:currency>/balance/', PersonalWalletBalanceView.as_view(), name='personal-wallet-balance'),
    
    # ============ TRANSACTION ENDPOINTS ============
    path('api/send/', SendMoneyView.as_view(), name='send-money'),
    path('api/send/cancel/', CancelSendMoneyView.as_view(), name='send-money-cancel'),
    path('api/deposit/', DepositMoneyView.as_view(), name='deposit'),
    path('api/withdraw/', WithdrawMoneyView.as_view(), name='withdraw'),
    path('api/transactions/', TransactionListView.as_view(), name='transaction-list'),
    path('api/transactions/<str:reference>/', TransactionDetailView.as_view(), name='transaction-detail'),
    
    # ============ LINKED ACCOUNTS ENDPOINTS ============
    path('api/linked-accounts/', LinkedAccountListView.as_view(), name='linked-account-list'),
    path('api/linked-accounts/create/', LinkedAccountCreateView.as_view(), name='linked-account-create'),
    path('api/linked-accounts/<int:account_id>/', LinkedAccountDetailView.as_view(), name='linked-account-detail'),
    path('api/linked-accounts/<int:account_id>/update/', LinkedAccountUpdateView.as_view(), name='linked-account-update'),
    path('api/linked-accounts/<int:account_id>/delete/', LinkedAccountDeleteView.as_view(), name='linked-account-delete'),
    path('api/linked-accounts/provider/<str:provider>/', LinkedAccountsByProviderView.as_view(), name='linked-accounts-by-provider'),
    
    # ============ MERCHANT ENDPOINTS ============
    path('api/merchants/create/', MerchantCreateView.as_view(), name='merchant-create'),
    path('api/merchants/me/', MerchantDetailView.as_view(), name='merchant-detail'),
    path('api/merchant/settings/', MerchantSettingsView.as_view(), name='merchant-settings-single'),
    path('api/merchants/settings/', MerchantSettingsView.as_view(), name='merchant-settings'),
    path('api/merchants/transactions/', MerchantTransactionsView.as_view(), name='merchant-transactions'),
    path('api/merchants/summary/', MerchantSummaryView.as_view(), name='merchant-summary'),
    path('api/merchants/qr/', MerchantQRView.as_view(), name='merchant-qr'),
    path('api/merchants/withdraw/', MerchantWithdrawView.as_view(), name='merchant-withdraw'),
    path('api/merchant/transfer-to-personal/', MerchantTransferToPersonalView.as_view(), name='merchant-transfer-to-personal'),
    path('api/merchant/deposit/', MerchantDepositView.as_view(), name='merchant-deposit'),
    path('api/merchant/scan-to-pay/', MerchantScanToPayView.as_view(), name='merchant-scan-to-pay'),
    path('api/payments/merchant/', MerchantPaymentView.as_view(), name='merchant-payment'),
]
