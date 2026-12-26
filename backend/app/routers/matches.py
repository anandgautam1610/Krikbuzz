from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Ball, Match, Prediction, User
from app.schemas import (
    BallOut,
    BallsResponse,
    LeaderboardEntry,
    MatchOut,
    PredictionCreate,
    PredictionOut,
    SimulateBallInput,
    SimulateResponse,
)
from app.security import get_current_user, require_admin
from app.simulator import query_leaderboard, simulator

router = APIRouter(prefix="/api/matches", tags=["matches"])


def _get_match_or_404(db: Session, match_id: str) -> Match:
    match = db.scalar(select(Match).where(Match.id == match_id))
    if match is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Match '{match_id}' not found",
        )
    return match


@router.get("", response_model=list[MatchOut])
def list_matches(db: Session = Depends(get_db)) -> list[Match]:
    """List all matches ordered by creation time."""
    return list(db.scalars(select(Match).order_by(Match.created_at.asc())).all())


@router.get("/{match_id}/balls", response_model=BallsResponse)
def get_match_balls(
    match_id: str,
    since: int = Query(default=0),
    db: Session = Depends(get_db),
) -> BallsResponse:
    """Return balls for a match with seq > since ordered ascending by seq."""
    _get_match_or_404(db, match_id)
    balls = list(
        db.scalars(
            select(Ball)
            .where(Ball.match_id == match_id, Ball.seq > since)
            .order_by(Ball.seq.asc())
        ).all()
    )
    return BallsResponse(balls=[BallOut.model_validate(b) for b in balls])


@router.post(
    "/{match_id}/predictions",
    response_model=PredictionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_prediction(
    match_id: str,
    payload: PredictionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Prediction:
    """Submit an over-runs bucket prediction for an upcoming over."""
    match = _get_match_or_404(db, match_id)

    if match.status == "completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Match has already completed",
        )

    # Lock predictions if the target over has already started or finished.
    if payload.innings < match.current_innings or (
        payload.innings == match.current_innings and payload.over <= match.current_over
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Prediction locked: over has already started or finished",
        )

    existing_ball = db.scalar(
        select(Ball.id).where(
            Ball.match_id == match_id,
            Ball.innings == payload.innings,
            Ball.over == payload.over,
        )
    )
    if existing_ball is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Prediction locked: over has already started",
        )

    existing_prediction = db.scalar(
        select(Prediction.id).where(
            Prediction.match_id == match_id,
            Prediction.user_id == current_user.id,
            Prediction.innings == payload.innings,
            Prediction.over == payload.over,
        )
    )
    if existing_prediction is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already submitted a prediction for this over",
        )

    prediction = Prediction(
        match_id=match_id,
        user_id=current_user.id,
        innings=payload.innings,
        over=payload.over,
        bucket=payload.bucket,
    )
    db.add(prediction)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already submitted a prediction for this over",
        )
    db.refresh(prediction)
    return prediction


@router.get("/{match_id}/predictions/me", response_model=list[PredictionOut])
def get_my_predictions(
    match_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Prediction]:
    """Return predictions submitted by the current user for a match."""
    _get_match_or_404(db, match_id)
    return list(
        db.scalars(
            select(Prediction)
            .where(
                Prediction.match_id == match_id,
                Prediction.user_id == current_user.id,
            )
            .order_by(Prediction.innings.asc(), Prediction.over.asc())
        ).all()
    )


@router.get("/{match_id}/leaderboard", response_model=list[LeaderboardEntry])
def get_leaderboard(
    match_id: str,
    db: Session = Depends(get_db),
) -> list[LeaderboardEntry]:
    """Return users sorted by total prediction points for a match."""
    _get_match_or_404(db, match_id)
    return query_leaderboard(db, match_id)


@router.post("/{match_id}/simulate", response_model=SimulateResponse)
async def simulate_ball(
    match_id: str,
    payload: SimulateBallInput | None = Body(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SimulateResponse:
    """Manually trigger the next ball event immediately (admin only)."""
    return await simulator.simulate_next_ball(
        match_id=match_id,
        payload=payload,
        db=db,
        auto_reset_completed=False,
    )
