from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('merchants', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='LinkedAccount',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('provider', models.CharField(choices=[('ECOCASH', 'EcoCash'), ('BANK', 'Bank Account'), ('ONEMONEY', 'OneMoney')], max_length=20)),
                ('account_name', models.CharField(max_length=255, help_text='Name associated with the account')),
                ('account_identifier', models.CharField(max_length=100, help_text='Phone number, account number, or other provider-specific identifier')),
                ('currency', models.CharField(choices=[('USD', 'USD'), ('ZWL', 'ZWL')], default='USD', max_length=3)),
                ('is_verified', models.BooleanField(default=False, help_text='Whether the account has been verified')),
                ('metadata', models.JSONField(blank=True, default=dict, help_text='Provider-specific metadata')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='linked_accounts', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'indexes': [
                    models.Index(fields=['user', 'provider'], name='merchants_linked_acc_user_provider_idx'),
                    models.Index(fields=['user', '-created_at'], name='merchants_linked_acc_user_created_idx'),
                ],
                'unique_together': {('user', 'provider', 'account_identifier')},
            },
        ),
    ]
