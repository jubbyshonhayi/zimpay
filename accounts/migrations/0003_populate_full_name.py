# Generated data migration to populate full_name for existing users

from django.db import migrations
from django.db.models import Q


def populate_full_name(apps, schema_editor):
    """
    Populate full_name field for existing users.
    
    For users without a full_name:
    - Set full_name = phone_number
    
    This ensures backward compatibility with users created before full_name was added.
    """
    User = apps.get_model('accounts', 'User')
    
    # Find users with empty or null full_name
    users_without_name = User.objects.filter(
        Q(full_name__isnull=True) | Q(full_name='')
    )
    
    updated_count = 0
    for user in users_without_name:
        user.full_name = user.phone_number
        user.save()
        updated_count += 1
    
    print(f"Updated {updated_count} users with empty full_name")


def reverse_populate_full_name(apps, schema_editor):
    """Reverse migration: revert full_name to empty for migrated users"""
    User = apps.get_model('accounts', 'User')
    
    # This is a data migration, so we can't easily reverse it
    # We'll just clear the full_name that matches phone_number pattern
    users = User.objects.all()
    reverted_count = 0
    
    for user in users:
        # Only revert if full_name exactly matches phone_number
        if user.full_name == user.phone_number:
            user.full_name = ''
            user.save()
            reverted_count += 1
    
    print(f"Reverted {reverted_count} users")


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0002_add_username_fullname'),
    ]

    operations = [
        migrations.RunPython(populate_full_name, reverse_populate_full_name),
    ]
