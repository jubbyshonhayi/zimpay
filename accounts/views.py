import json
import logging

from rest_framework import permissions, status
from rest_framework.authtoken.models import Token
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import User
from .serializers import (
    UserSerializer,
    UserQRSerializer,
    RegisterSerializer,
    LoginSerializer,
    SetPinSerializer,
    ChangePinSerializer,
)
from merchants.models import Merchant
from core.validators import validate_phone_number_value
from merchants.serializers import MerchantQRSerializer
from core.responses import (
    success_response,
    error_response,
    created_response,
    validation_error_response,
    unauthorized_response,
    not_found_response,
)

logger = logging.getLogger('zim_pay.accounts')


class RegisterView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'
    permission_classes = [permissions.AllowAny]

    """
    Register a new user with phone_number, full_name, and password.
    
    Automatically creates USD and ZWL wallets for the user.
    
    Request body:
    {
        "phone_number": "+263712345678",
        "full_name": "John Doe",
        "password": "SecurePass123!",
        "confirm_password": "SecurePass123!"
    }
    
    Response:
    {
        "success": true,
        "message": "Registration successful",
        "data": {
            "token": "...",
            "user": {
                "id": 1,
                "phone_number": "+263712345678",
                "full_name": "John Doe",
                "date_joined": "2024-05-10T..."
            }
        }
    }
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.save()
            token, _ = Token.objects.get_or_create(user=user)
            return created_response(
                {
                    'token': token.key,
                    'user': UserSerializer(user).data
                },
                message="Registration successful. USD and ZWL wallets created."
            )
        return validation_error_response(serializer.errors)


class LoginView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'
    permission_classes = [permissions.AllowAny]

    """
    Login with phone_number and password.
    
    Returns authentication token and user details including full_name.
    
    Request body:
    {
        "phone_number": "+263712345678",
        "password": "SecurePass123!"
    }
    
    Response:
    {
        "success": true,
        "message": "Login successful",
        "data": {
            "token": "...",
            "user": {
                "id": 1,
                "phone_number": "+263712345678",
                "full_name": "John Doe",
                "date_joined": "2024-05-10T..."
            }
        }
    }
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        logger.info('Login attempt for phone number: %s', request.data.get('phone_number'))
        serializer = LoginSerializer(data=request.data)
        if not serializer.is_valid():
            logger.warning('Login validation failed: %s', serializer.errors)
            return validation_error_response(serializer.errors)
        
        phone_number = serializer.validated_data.get('phone_number')
        password = serializer.validated_data.get('password')

        try:
            user = User.objects.get(phone_number=phone_number)
        except User.DoesNotExist:
            return unauthorized_response("Invalid phone number or password.")

        if not user.check_password(password):
            return unauthorized_response("Invalid phone number or password.")

        if not user.is_active:
            return unauthorized_response("This account has been deactivated.")

        token, _ = Token.objects.get_or_create(user=user)
        return success_response(
            {
                'token': token.key,
                'user': UserSerializer(user).data
            },
            message="Login successful"
        )


class CurrentUserView(APIView):
    """
    Get current authenticated user details with full_name, display_name and wallets.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from wallet.serializers import UserWalletsSerializer
        
        user_data = UserSerializer(request.user).data
        wallet_data = UserWalletsSerializer(request.user).data
        
        return success_response(
            {
                'user': user_data,
                'wallets': wallet_data
            },
            message="User retrieved"
        )


class UserLookupView(APIView):
    """
    Lookup a Zim Pay user by phone number for send-money confirmation.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        phone_number = request.query_params.get('phone')
        if not phone_number:
            return error_response('Phone number is required.', field='recipient', status=status.HTTP_400_BAD_REQUEST, code='INVALID_RECIPIENT')

        try:
            normalized_phone = validate_phone_number_value(phone_number)
        except ValueError as exc:
            return error_response(str(exc), field='recipient', status=status.HTTP_400_BAD_REQUEST, code='INVALID_RECIPIENT')

        try:
            user = User.objects.get(phone_number=normalized_phone)
        except User.DoesNotExist:
            return error_response('Recipient not found', field='recipient', status=status.HTTP_404_NOT_FOUND, code='INVALID_RECIPIENT')

        return success_response(
            {'user': UserSerializer(user).data},
            message='User found'
        )


class SetPinView(APIView):
    """Set a new security PIN for the authenticated user."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = SetPinSerializer(data=request.data)
        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        if request.user.pin_set:
            return error_response(
                "Security PIN is already set. Use change PIN if you want to update it.",
                status=status.HTTP_400_BAD_REQUEST
            )

        pin = serializer.validated_data['pin']
        request.user.set_transaction_pin(pin)

        return success_response(
            message="Security PIN set successfully"
        )


class ChangePinView(APIView):
    """Change the existing security PIN."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = ChangePinSerializer(data=request.data)
        if not serializer.is_valid():
            return validation_error_response(serializer.errors)

        if not request.user.pin_set:
            return error_response(
                "Security PIN is not set. Set your PIN first.",
                status=status.HTTP_400_BAD_REQUEST
            )

        old_pin = serializer.validated_data['old_pin']
        new_pin = serializer.validated_data['new_pin']
        is_valid, message = request.user.verify_transaction_pin(old_pin)

        if not is_valid:
            return error_response(message, status=status.HTTP_400_BAD_REQUEST)

        request.user.set_transaction_pin(new_pin)
        return success_response(message="Security PIN changed successfully")


class CurrentUserQRView(APIView):
    """Return the authenticated user's QR payload."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qr_data = UserQRSerializer(request.user).data
        return success_response(
            {'qr': qr_data},
            message='QR code payload generated'
        )


class QRCodeLookupView(APIView):
    """Validate a scanned QR code and return the verified payload."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        qr_data = request.data.get('qr_data')
        if not qr_data:
            return error_response('QR data is required.', status=status.HTTP_400_BAD_REQUEST)

        try:
            qr_payload = json.loads(qr_data)
        except json.JSONDecodeError:
            return error_response('Invalid QR data format.', status=status.HTTP_400_BAD_REQUEST)

        qr_type = str(qr_payload.get('type', '')).upper()
        if qr_type == 'USER':
            user_id = qr_payload.get('id') or qr_payload.get('user_id')
            if not user_id:
                return error_response('Invalid USER QR: missing id.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_QR')
            
            try:
                user = User.objects.get(id=user_id)
            except User.DoesNotExist:
                return error_response('Recipient not found', status=status.HTTP_404_NOT_FOUND, code='INVALID_RECIPIENT')
            
            user_data = UserQRSerializer(user).data
            return success_response({'user': user_data}, message='USER QR verified')

        elif qr_type == 'MERCHANT':
            merchant_id = qr_payload.get('id') or qr_payload.get('merchant_id')
            if not merchant_id:
                return error_response('Invalid MERCHANT QR: missing id.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_QR')

            try:
                merchant = Merchant.objects.get(merchant_id=merchant_id, is_active=True)
            except Merchant.DoesNotExist:
                return error_response('Recipient not found', status=status.HTTP_404_NOT_FOUND, code='INVALID_RECIPIENT')
            
            merchant_data = MerchantQRSerializer(merchant).data
            return success_response({'merchant': merchant_data}, message='MERCHANT QR verified')

        else:
            return error_response('Unknown QR type.', status=status.HTTP_400_BAD_REQUEST, code='INVALID_QR')


class LogoutView(APIView):
    """Logout user by deleting their token"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        try:
            request.user.auth_token.delete()
        except AttributeError:
            pass
        
        return success_response(
            message="Logout successful"
        )
