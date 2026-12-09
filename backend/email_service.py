
import os
import ssl
import smtplib
import logging

from email.message import EmailMessage
from dotenv import load_dotenv


load_dotenv()

logger = logging.getLogger(__name__)

SMTP_EMAIL = os.getenv("SMTP_EMAIL")
SMTP_APP_PASSWORD = os.getenv("SMTP_APP_PASSWORD")
ALERT_RECEIVER = os.getenv("ALERT_RECEIVER")

SMTP_HOST = "smtp.gmail.com"
SMTP_PORT = 587
SMTP_TIMEOUT = 15


def send_alert_email(metric_name, metric_value, severity, message):

    if not SMTP_EMAIL or not SMTP_APP_PASSWORD or not ALERT_RECEIVER:
        logger.warning("Email configuration is incomplete. Alert email was not sent.")
        return False

    email = EmailMessage()

    email["Subject"] = f"InfraWatch {severity} Alert: {metric_name}"
    email["From"] = SMTP_EMAIL
    email["To"] = ALERT_RECEIVER

    email.set_content(
        f"""
InfraWatch System Alert

Metric: {metric_name}
Current Value: {metric_value}%
Severity: {severity}

Message:
{message}

Please check your system immediately.

- InfraWatch Monitoring System
"""
    )

    try:
        ssl_context = ssl.create_default_context()

        with smtplib.SMTP(
            SMTP_HOST,
            SMTP_PORT,
            timeout=SMTP_TIMEOUT
        ) as server:

            server.ehlo()
            server.starttls(context=ssl_context)
            server.ehlo()

            server.login(SMTP_EMAIL, SMTP_APP_PASSWORD)
            server.send_message(email)

        logger.info("Email alert sent successfully for metric: %s", metric_name)
        return True

    except (smtplib.SMTPException, OSError) as error:
        logger.error(
            "SMTP delivery failed. Error type: %s",
            type(error).__name__
        )
        return False

    except Exception as error:
        logger.exception(
            "Unexpected error while sending alert email. Error type: %s",
            type(error).__name__
        )
        return False
