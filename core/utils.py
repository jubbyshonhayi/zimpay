import qrcode
import base64
from io import BytesIO


def generate_qr_code(data, size=220):
    """
    Generate a QR code image from data and return as base64 string.

    Args:
        data: The data to encode in the QR code
        size: Size of the QR code image in pixels

    Returns:
        str: Base64 encoded PNG image data URL
    """
    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_L,
        box_size=10,
        border=4,
    )
    qr.add_data(data)
    qr.make(fit=True)

    img = qr.make_image(fill_color="black", back_color="white")
    img = img.resize((size, size))

    # Convert to base64
    buffer = BytesIO()
    img.save(buffer, format="PNG")
    img_str = base64.b64encode(buffer.getvalue()).decode()

    return f"data:image/png;base64,{img_str}"