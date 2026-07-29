from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('wallet', '0007_alter_merchantwallet_unique_together_and_more'),
    ]

    operations = [
        migrations.AlterField(
            model_name='wallet',
            name='merchant',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=models.deletion.CASCADE,
                related_name='merchant_wallets',
                to='merchants.merchant'
            ),
        ),
    ]
