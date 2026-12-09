
import os
import hmac
import hashlib
from datetime import datetime, timedelta, timezone

import jwt

from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Security
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials, APIKeyHeader


load_dotenv()

# ============================================================
# AUTHENTICATION CONFIGURATION
# ============================================================

ADMIN_USERNAME = os.getenv("AUTH_ADMIN_USERNAME")
ADMIN_PASSWORD_HASH = os.getenv("AUTH_ADMIN_PASSWORD_HASH")
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
AGENT_API_KEY = os.getenv("AGENT_API_KEY")

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30


# Fail immediately if authentication configuration is missing.
if not all([
    ADMIN_USERNAME,
    ADMIN_PASSWORD_HASH,
    JWT_SECRET_KEY,
    AGENT_API_KEY
]):
    raise RuntimeError(
        "Authentication environment variables are not configured."
    )


# ============================================================
# SECURITY SCHEMES
# ============================================================

bearer_scheme = HTTPBearer(auto_error=False)

agent_key_scheme = APIKeyHeader(
    name="X-Agent-Key",
    auto_error=False
)


# ============================================================
# PASSWORD VERIFICATION
# ============================================================

def verify_password(plain_password: str, stored_hash: str) -> bool:

    try:
        algorithm, salt_hex, hash_hex = stored_hash.split("$")

        if algorithm != "scrypt":
            return False

        salt = bytes.fromhex(salt_hex)
        expected_hash = bytes.fromhex(hash_hex)

        actual_hash = hashlib.scrypt(
            plain_password.encode("utf-8"),
            salt=salt,
            n=2**14,
            r=8,
            p=1,
            dklen=len(expected_hash)
        )

        return hmac.compare_digest(actual_hash, expected_hash)

    except (ValueError, TypeError):
        return False


# ============================================================
# ADMIN CREDENTIAL VERIFICATION
# ============================================================

def authenticate_admin(username: str, password: str) -> bool:

    username_valid = hmac.compare_digest(
        username.encode("utf-8"),
        ADMIN_USERNAME.encode("utf-8")
    )

    password_valid = verify_password(
        password,
        ADMIN_PASSWORD_HASH
    )

    return username_valid and password_valid


# ============================================================
# JWT ACCESS TOKEN
# ============================================================

def create_access_token(username: str) -> str:

    now = datetime.now(timezone.utc)

    expires_at = now + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )

    payload = {
        "sub": username,
        "iat": now,
        "exp": expires_at
    }

    return jwt.encode(
        payload,
        JWT_SECRET_KEY,
        algorithm=JWT_ALGORITHM
    )


# ============================================================
# ADMIN AUTHENTICATION DEPENDENCY
# ============================================================

def get_current_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(
        bearer_scheme
    )
):

    if credentials is None:
        raise HTTPException(
            status_code=401,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    try:
        payload = jwt.decode(
            credentials.credentials,
            JWT_SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["exp", "sub"]}
        )

        username = payload.get("sub")

        if not username or not hmac.compare_digest(
            username.encode("utf-8"),
            ADMIN_USERNAME.encode("utf-8")
        ):
            raise HTTPException(
                status_code=401,
                detail="Invalid authentication token."
            )

        return username

    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired authentication token.",
            headers={"WWW-Authenticate": "Bearer"}
        )


# ============================================================
# WINDOWS AGENT AUTHENTICATION DEPENDENCY
# ============================================================

def verify_agent_api_key(
    api_key: str | None = Security(agent_key_scheme)
):

    if not api_key or not hmac.compare_digest(
        api_key,
        AGENT_API_KEY
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid or missing agent API key."
        )

    return True
