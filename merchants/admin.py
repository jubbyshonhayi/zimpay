
from django.contrib import admin
from .models import Merchant

@admin.register(Merchant)
class MerchantAdmin(admin.ModelAdmin):
    list_display = ('business_name', 'user', 'is_active', 'created_at')
    search_fields = ('business_name', 'user__phone_number')
