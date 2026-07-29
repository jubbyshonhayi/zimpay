from datetime import timedelta

from django.db import models
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.models import (
    AbstractBaseUser,
    PermissionsMixin,
    BaseUserManager
)
from django.utils import timezone


class UserManager(BaseUserManager):
    def create_user(self, phone_number, password=None, **extra_fields):
        if not phone_number:
            raise ValueError("Phone number is required")

        phone_number = str(phone_number).strip()
        phone_number = phone_number.replace(' ', '').replace('-', '').replace('(', '').replace(')', '')
        if not phone_number:
            raise ValueError("Phone number is required")

        full_name = extra_fields.get('full_name', '')
        extra_fields['full_name'] = full_name.strip() if isinstance(full_name, str) else ''

        user = self.model(phone_number=phone_number, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, phone_number, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('is_active', True)

        if extra_fields.get('is_staff') is not True:
            raise ValueError('Superuser must have is_staff=True')
        if extra_fields.get('is_superuser') is not True:
            raise ValueError('Superuser must have is_superuser=True')

        return self.create_user(phone_number, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    phone_number = models.CharField(max_length=15, unique=True)
    username = models.CharField(max_length=150, unique=True, null=True, blank=True)
    full_name = models.CharField(max_length=255, blank=True, default='')
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(default=timezone.now)
    transaction_pin = models.CharField(max_length=128, blank=True, null=True)
    pin_set = models.BooleanField(default=False)
    pin_attempts = models.IntegerField(default=0)
    pin_locked_until = models.DateTimeField(blank=True, null=True)

    objects = UserManager()

    USERNAME_FIELD = 'phone_number'
    REQUIRED_FIELDS = []

    def __str__(self):
        return self.phone_number

    @property
    def is_merchant(self):
        """Check if the user has a merchant profile."""
        return hasattr(self, 'merchant') and self.merchant is not None

    @property
    def display_name(self):
        """Safe display name for older users.

        Uses full_name when available, otherwise falls back to phone_number and finally "User".
        """
        if self.full_name and self.full_name.strip():
            return self.full_name.strip()
        if self.phone_number and self.phone_number.strip():
            return self.phone_number.strip()
        return 'User'

    def is_pin_locked(self):
        if self.pin_locked_until and timezone.now() < self.pin_locked_until:
            return True
        return False

    def reset_pin_attempts(self):
        self.pin_attempts = 0
        self.pin_locked_until = None
        self.save(update_fields=['pin_attempts', 'pin_locked_until'])

    def set_transaction_pin(self, pin):
        self.transaction_pin = make_password(str(pin))
        self.pin_set = True
        self.reset_pin_attempts()
        self.save(update_fields=['transaction_pin', 'pin_set', 'pin_attempts', 'pin_locked_until'])

    def verify_transaction_pin(self, pin):
        if not self.pin_set or not self.transaction_pin:
            return False, 'Security PIN is not set.'

        if self.is_pin_locked():
            return False, 'Too many failed PIN attempts. Try again later.'

        if check_password(str(pin), self.transaction_pin):
            self.reset_pin_attempts()
            return True, None

        self.pin_attempts += 1
        if self.pin_attempts >= 5:
            self.pin_locked_until = timezone.now() + timedelta(minutes=15)
            self.pin_attempts = 0
        self.save(update_fields=['pin_attempts', 'pin_locked_until'])
        return False, 'Invalid PIN.'