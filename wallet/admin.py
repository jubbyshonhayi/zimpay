from django.contrib import admin
from .models import Wallet


@admin.register(Wallet)
class WalletAdmin(admin.ModelAdmin):
    list_display = ('user', 'currency', 'wallet_type', 'balance', 'total_received', 'is_frozen', 'updated_at')
    search_fields = ('user__phone_number', 'user__full_name')
    list_filter = ('currency', 'wallet_type', 'is_frozen')
    ordering = ('-updated_at',)
    readonly_fields = ('balance', 'total_received', 'created_at', 'updated_at')