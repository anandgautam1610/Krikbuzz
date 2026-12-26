from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Match, User
from app.security import hash_password


def seed_data(db: Session) -> None:
    """Seed the default admin user and the 'demo' match idempotently."""
    settings = get_settings()

    if settings.admin_email and settings.admin_password:
        existing_admin = db.scalar(
            select(User).where(User.email == settings.admin_email)
        )
        if existing_admin is None:
            admin = User(
                email=settings.admin_email,
                password_hash=hash_password(settings.admin_password),
                name=settings.admin_name or "Match Admin",
                role="admin",
            )
            db.add(admin)

    demo_match = db.scalar(select(Match).where(Match.id == "demo"))
    if demo_match is None:
        demo_match = Match(
            id="demo",
            team_a="India",
            team_b="Australia",
            status="live",
            current_innings=1,
            current_over=0,
            runs=0,
            wickets=0,
            legal_balls=0,
        )
        db.add(demo_match)

    db.commit()
