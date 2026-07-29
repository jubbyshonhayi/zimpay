import re
from rest_framework import serializers
from .models import User
from core.validators import validate_phone_number_value


class UserSerializer(serializers.ModelSerializer):
    """
    Serializer for user public data.
    
    Handles backward compatibility for old users who may not have full_name set.
    Falls back to phone_number or a generic User label when full_name is empty.
    """
    full_name = serializers.SerializerMethodField()
    display_name = serializers.SerializerMethodField()
    is_merchant = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ('id', 'phone_number', 'full_name', 'display_name', 'is_merchant', 'date_joined', 'pin_set')
        read_only_fields = ('id', 'date_joined', 'pin_set')

    def get_full_name(self, obj):
        """Return full_name or fallback to phone_number for old users"""
        if obj.full_name and obj.full_name.strip():
            return obj.full_name.strip()
        return obj.phone_number or 'User'

    def get_display_name(self, obj):
        """Return a safe display name for QR payloads and UI."""
        if obj.full_name and obj.full_name.strip():
            return obj.full_name.strip()
        if obj.phone_number and obj.phone_number.strip():
            return obj.phone_number.strip()
        return 'User'

    def get_is_merchant(self, obj):
        """Check if user is a merchant."""
        return obj.is_merchant


class UserQRSerializer(serializers.ModelSerializer):
    """Serializer for QR payload data returned to the current user and scanner results."""
    type = serializers.CharField(default='USER')
    id = serializers.IntegerField(read_only=True)
    display_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ('type', 'id', 'phone_number', 'display_name')
        read_only_fields = ('type', 'id', 'phone_number', 'display_name')

    def get_display_name(self, obj):
        return obj.display_name


class RegisterSerializer(serializers.ModelSerializer):
    """
    Registration serializer with strong password validation.
    
    Requirements:
    - Min 8 characters
    - At least one uppercase letter
    - At least one lowercase letter
    - At least one number
    - At least one special character
    """
    password = serializers.CharField(write_only=True, min_length=8)
    confirm_password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = User
        fields = ('phone_number', 'full_name', 'password', 'confirm_password')

    def validate_phone_number(self, value):
        """Ensure phone number is valid and unique"""
        try:
            normalized_phone = validate_phone_number_value(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))

        if User.objects.filter(phone_number=normalized_phone).exists():
            raise serializers.ValidationError(
                'A user with this phone number already exists.'
            )
        return normalized_phone

    def validate_full_name(self, value):
        """Ensure full name is not empty"""
        if not value or not value.strip():
            raise serializers.ValidationError('Full name is required.')
        return value.strip()

    def validate_password(self, value):
        """
        Validate password strength.
        Must contain: uppercase, lowercase, number, special character
        """
        if len(value) < 8:
            raise serializers.ValidationError('Password must be at least 8 characters long.')

        if not re.search(r'[A-Z]', value):
            raise serializers.ValidationError(
                'Password must contain at least one uppercase letter.'
            )

        if not re.search(r'[a-z]', value):
            raise serializers.ValidationError(
                'Password must contain at least one lowercase letter.'
            )

        if not re.search(r'\d', value):
            raise serializers.ValidationError(
                'Password must contain at least one number.'
            )

        if not re.search(r'[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]', value):
            raise serializers.ValidationError(
                'Password must contain at least one special character (!@#$%^&*..etc).'
            )

        return value

    def validate(self, attrs):
        """Ensure password and confirm_password match"""
        password = attrs.get('password')
        confirm_password = attrs.pop('confirm_password', None)

        if password != confirm_password:
            raise serializers.ValidationError({
                'confirm_password': 'Passwords do not match.'
            })

        return attrs

    def create(self, validated_data):
        """Create user and associated wallets"""
        password = validated_data.pop('password')
        user = User.objects.create_user(
            phone_number=validated_data['phone_number'],
            full_name=validated_data['full_name'],
            password=password
        )

        return user


class LoginSerializer(serializers.Serializer):
    """Login serializer"""
    phone_number = serializers.CharField()
    password = serializers.CharField(write_only=True)

    def validate_phone_number(self, value):
        try:
            return validate_phone_number_value(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))

    def validate(self, attrs):
        phone_number = attrs.get('phone_number')
        password = attrs.get('password')

        if not phone_number or not password:
            raise serializers.ValidationError('Both phone number and password are required.')

        return attrs


class SetPinSerializer(serializers.Serializer):
    """Serializer for setting a new transaction PIN."""
    pin = serializers.CharField(write_only=True, min_length=4, max_length=4)
    confirm_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)

    def validate_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('PIN must be exactly 4 digits.')
        return value

    def validate(self, attrs):
        if attrs.get('pin') != attrs.get('confirm_pin'):
            raise serializers.ValidationError({'confirm_pin': 'PINs do not match.'})
        return attrs


class ChangePinSerializer(serializers.Serializer):
    """Serializer for changing an existing transaction PIN."""
    old_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)
    new_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)
    confirm_new_pin = serializers.CharField(write_only=True, min_length=4, max_length=4)

    def validate_old_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('Old PIN must be exactly 4 digits.')
        return value

    def validate_new_pin(self, value):
        if not value.isdigit() or len(value) != 4:
            raise serializers.ValidationError('New PIN must be exactly 4 digits.')
        return value

    def validate(self, attrs):
        if attrs.get('new_pin') != attrs.get('confirm_new_pin'):
            raise serializers.ValidationError({'confirm_new_pin': 'New PINs do not match.'})
        return attrs