import logging
from rest_framework import status as http_status
from rest_framework.response import Response

logger = logging.getLogger('zim_pay')


def success_response(data=None, message='Success', status=http_status.HTTP_200_OK):
    payload = {
        'success': True,
        'status': 'success',
        'message': message,
        'data': data if data is not None else {}
    }
    logger.info('Success response: %s', message)
    return Response(payload, status=status)


def error_response(message='An error occurred', data=None, field=None, status=http_status.HTTP_400_BAD_REQUEST, code='ERROR'):
    payload = {
        'success': False,
        'status': 'error',
        'message': message,
        'error': message,
        'code': code,
    }
    if field:
        payload['field'] = field
    if data is not None:
        payload['data'] = data

    if data is not None and isinstance(data, dict) and 'field' not in payload:
        keys = list(data.keys())
        if len(keys) == 1:
            first_key = keys[0]
            first_value = data[first_key]
            if isinstance(first_value, list) and first_value:
                payload['field'] = first_key
                payload['error'] = str(first_value[0])
                payload['message'] = payload['error']
            elif isinstance(first_value, str):
                payload['field'] = first_key
                payload['error'] = first_value
                payload['message'] = payload['error']

    logger.warning('Error response: %s', message)
    return Response(payload, status=status)


def created_response(data, message='Created successfully'):
    return success_response(data=data, message=message, status=http_status.HTTP_201_CREATED)


def validation_error_response(errors_dict):
    field = None
    message = 'Invalid request'

    if isinstance(errors_dict, dict) and errors_dict:
        field = next(iter(errors_dict.keys()))
        value = errors_dict[field]
        if isinstance(value, list) and value:
            message = str(value[0])
        elif isinstance(value, dict) and value:
            nested_value = next(iter(value.values()))
            if isinstance(nested_value, list) and nested_value:
                message = str(nested_value[0])
            else:
                message = str(nested_value)
        else:
            message = str(value)
    elif isinstance(errors_dict, list) and errors_dict:
        message = str(errors_dict[0])
    elif isinstance(errors_dict, str):
        message = errors_dict

    error_code = 'INVALID_RECIPIENT' if field in ('recipient', 'receiver_phone', 'merchant_id', 'qr_data') or 'not found' in message.lower() else 'INVALID_REQUEST'
    return error_response(
        message=message,
        data=errors_dict,
        field=field,
        status=http_status.HTTP_400_BAD_REQUEST,
        code=error_code,
    )


def not_found_response(resource='Resource'):
    return error_response(
        message=f'{resource} not found',
        status=http_status.HTTP_404_NOT_FOUND,
        code='NOT_FOUND',
    )


def unauthorized_response(message='Unauthorized'):
    return error_response(
        message=message,
        status=http_status.HTTP_401_UNAUTHORIZED,
        code='UNAUTHORIZED',
    )
