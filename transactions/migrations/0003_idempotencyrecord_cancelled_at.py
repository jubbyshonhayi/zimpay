from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('transactions', '0002_idempotencyrecord'),
    ]

    operations = [
        migrations.AddField(
            model_name='idempotencyrecord',
            name='cancelled_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
