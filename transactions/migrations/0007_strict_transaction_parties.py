from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def populate_transaction_parties(apps, schema_editor):
    Transaction = apps.get_model('transactions', 'Transaction')

    for txn in Transaction.objects.select_related('sender_wallet', 'receiver_wallet', 'receiver_merchant'):
        if txn.sender_wallet_id:
            txn.sender_user_id = txn.sender_wallet.user_id
        if txn.receiver_wallet_id and txn.transaction_type != 'MERCHANT_PAYMENT':
            txn.receiver_user_id = txn.receiver_wallet.user_id
        if txn.transaction_type == 'DEPOSIT':
            txn.sender_user_id = None
        if txn.transaction_type == 'WITHDRAW':
            txn.receiver_user_id = None
        txn.save(update_fields=['sender_user', 'receiver_user'])


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('transactions', '0006_add_merchant_field'),
    ]

    operations = [
        migrations.RenameField(
            model_name='transaction',
            old_name='merchant',
            new_name='receiver_merchant',
        ),
        migrations.AlterField(
            model_name='transaction',
            name='receiver_merchant',
            field=models.ForeignKey(blank=True, help_text='Merchant associated with this transaction (for MERCHANT_PAYMENT only)', null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='transactions', to='merchants.merchant'),
        ),
        migrations.AddField(
            model_name='transaction',
            name='sender_user',
            field=models.ForeignKey(blank=True, help_text='User who initiated a SEND, MERCHANT_PAYMENT, or WITHDRAW transaction', null=True, on_delete=django.db.models.deletion.PROTECT, related_name='sent_money_transactions', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='transaction',
            name='receiver_user',
            field=models.ForeignKey(blank=True, help_text='User who receives a SEND or DEPOSIT transaction', null=True, on_delete=django.db.models.deletion.PROTECT, related_name='received_money_transactions', to=settings.AUTH_USER_MODEL),
        ),
        migrations.RunPython(populate_transaction_parties, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='transaction',
            name='transaction_type',
            field=models.CharField(choices=[('SEND', 'Send Money'), ('DEPOSIT', 'Deposit'), ('WITHDRAW', 'Withdrawal'), ('MERCHANT_PAYMENT', 'Merchant Payment')], max_length=20),
        ),
    ]
