import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    """Application configuration loaded from environment variables."""

    database_url: str
    jwt_secret: str
    jwt_algorithm: str
    jwt_expire_minutes: int
    admin_email: str
    admin_password: str
    admin_name: str
    cors_origins: list[str]
    simulator_enabled: bool
    simulator_interval_seconds: float
    gemini_api_key: str
    gemini_model: str


def get_settings() -> Settings:
    """Return current settings from environment variables."""
    raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    cors_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    sim_enabled_raw = os.getenv("SIMULATOR_ENABLED", "true").strip().lower()
    sim_enabled = sim_enabled_raw not in ("0", "false", "no", "off")

    return Settings(
        database_url=os.getenv("DATABASE_URL", "sqlite:///./krikbuzz.db"),
        jwt_secret=os.getenv("JWT_SECRET", "dev-secret-change-in-production"),
        jwt_algorithm=os.getenv("JWT_ALGORITHM", "HS256"),
        jwt_expire_minutes=int(os.getenv("JWT_EXPIRE_MINUTES", "1440")),
        admin_email=os.getenv("ADMIN_EMAIL", "admin@krikbuzz.local").strip().lower(),
        admin_password=os.getenv("ADMIN_PASSWORD", "admin1234"),
        admin_name=os.getenv("ADMIN_NAME", "Match Admin").strip(),
        cors_origins=cors_origins,
        simulator_enabled=sim_enabled,
        simulator_interval_seconds=float(os.getenv("SIMULATOR_INTERVAL_SECONDS", "2.5")),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash",
    )
