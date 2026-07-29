from django.contrib import admin
from django.http import HttpRequest
from .models import Transaction


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = ('reference', 'get_sender_name', 'get_receiver_name', 'amount', 'currency', 'transaction_type', 'status', 'created_at')
    search_fields = ('reference', 'sender_user__phone_number', 'receiver_user__phone_number', 'sender_wallet__merchant__business_name', 'receiver_wallet__merchant__business_name')
    list_filter = ('status', 'transaction_type', 'currency')

    readonly_fields = (
        'amount', 'transaction_type', 'currency',
        'status', 'reference',
        'created_at',
        'sender_wallet', 'receiver_wallet',
    )

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_delete_permission(self, request: HttpRequest, obj: Transaction | None = None) -> bool:
        return False