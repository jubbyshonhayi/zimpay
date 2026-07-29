import re

PHONE_REGEX = re.compile(r'^\+?\d{7,15}$')


def normalize_phone_number(value):
    if value is None:
        return ''

    value = str(value).strip()
    value = re.sub(r'[\s()\-]', '', value)

    if value.startswith('+'):
        normalized = re.sub(r'[^0-9]', '', value[1:])
        if normalized:
            return '+' + normalized
        return ''

    return re.sub(r'[^0-9]', '', value)


def validate_phone_number_value(value):
    normalized = normalize_phone_number(value)
    if not normalized:
        raise ValueError('Phone number is required.')
    if not PHONE_REGEX.match(normalized):
        raise ValueError(
            'Phone number must contain only digits and may start with +, between 7 and 15 digits.'
        )
    return normalized
