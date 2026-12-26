import asyncio
import logging
import random
from contextlib import suppress
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import case, delete, func, select
from sqlalchemy.orm import Session

from app import database
from app.ai import generate_ball_commentary
from app.models import Ball, Match, Prediction, User
from app.schemas import (
    BallOut,
    LeaderboardEntry,
    MatchOut,
    SimulateBallInput,
    SimulateResponse,
)
from app.ws import hub

logger = logging.getLogger(__name__)

OVERS_PER_INNINGS = 20
POINTS_EXACT_BUCKET = 10
POINTS_ADJACENT_BUCKET = 3

_BUCKET_INDEX = {"0-5": 0, "6-10": 1, "11+": 2}

_BATSMEN = ["R. Sharma", "V. Kohli", "S. Gill", "S. Yadav", "H. Pandya"]
_BOWLERS = ["M. Starc", "P. Cummins", "J. Hazlewood", "A. Zampa"]
_OUTCOMES: list[tuple[int, int, bool, bool, str]] = [
    (0, 0, True, False, "Dot ball, defended solidly back to the bowler."),
    (1, 0, True, False, "Tucked away into the leg side for a quick single."),
    (2, 0, True, False, "Driven through the gap in the covers for a brace."),
    (4, 0, True, False, "Cracking boundary! Pierces the infield and races to the fence."),
    (6, 0, True, False, "MASSIVE SIX! Launched high over long-on into the stands!"),
    (0, 1, False, False, "Wide down the leg side, an extra run conceded."),
    (0, 0, True, True, "OUT! Clean bowled! Huge breakthrough for the bowling side."),
]
_OUTCOME_WEIGHTS = [28, 32, 12, 13, 6, 5, 4]


def format_overs(legal_balls: int) -> str:
    """Format legal balls into cricket overs notation (e.g. 7 -> '1.1')."""
    return f"{legal_balls // 6}.{legal_balls % 6}"


def compute_run_rate(runs: int, legal_balls: int) -> float:
    """Compute accurate run rate using legal balls only."""
    if legal_balls <= 0:
        return 0.0
    return round((runs * 6) / legal_balls, 2)


def build_scoreboard_snapshot(match: Match) -> dict[str, Any]:
    """Build a JSON-serializable scoreboard snapshot from a Match instance."""
    return {
        "matchId": match.id,
        "status": match.status,
        "team_a": match.team_a,
        "team_b": match.team_b,
        "current_innings": match.current_innings,
        "current_over": match.current_over,
        "runs": match.runs,
        "wickets": match.wickets,
        "legal_balls": match.legal_balls,
        "overs": format_overs(match.legal_balls),
        "run_rate": compute_run_rate(match.runs, match.legal_balls),
    }


def build_ball_ws_message(ball: Ball, scoreboard: dict[str, Any]) -> dict[str, Any]:
    """Build the WebSocket broadcast payload for a ball event."""
    ball_data = BallOut.model_validate(ball).model_dump(mode="json")
    return {
        "type": "ball",
        "seq": ball.seq,
        "matchId": ball.match_id,
        "ball": ball_data,
        "scoreboard": scoreboard,
    }


def _bucket_for_runs(total_runs: int) -> str:
    if total_runs <= 5:
        return "0-5"
    if total_runs <= 10:
        return "6-10"
    return "11+"


def _points_for_prediction(predicted_bucket: str, actual_bucket: str) -> int:
    diff = abs(_BUCKET_INDEX[predicted_bucket] - _BUCKET_INDEX[actual_bucket])
    if diff == 0:
        return POINTS_EXACT_BUCKET
    if diff == 1:
        return POINTS_ADJACENT_BUCKET
    return 0


def score_over_predictions(db: Session, match_id: str, innings: int, over: int) -> int:
    """Score all unscored predictions for a completed over. Returns count scored."""
    over_runs = db.scalar(
        select(func.coalesce(func.sum(Ball.runs_off_bat + Ball.extras), 0)).where(
            Ball.match_id == match_id,
            Ball.innings == innings,
            Ball.over == over,
        )
    )
    actual_bucket = _bucket_for_runs(int(over_runs or 0))
    preds = db.scalars(
        select(Prediction).where(
            Prediction.match_id == match_id,
            Prediction.innings == innings,
            Prediction.over == over,
            Prediction.points_awarded.is_(None),
        )
    ).all()
    for pred in preds:
        pred.points_awarded = _points_for_prediction(pred.bucket, actual_bucket)
    db.flush()
    return len(preds)


def query_leaderboard(db: Session, match_id: str) -> list[LeaderboardEntry]:
    """Return sorted leaderboard entries for a match."""
    total_points_col = func.coalesce(func.sum(Prediction.points_awarded), 0).label("total_points")
    predictions_count_col = func.count(Prediction.id).label("predictions_count")
    correct_predictions_col = func.coalesce(
        func.sum(case((Prediction.points_awarded > 0, 1), else_=0)), 0
    ).label("correct_predictions")

    rows = db.execute(
        select(
            User.id.label("user_id"),
            User.name.label("name"),
            total_points_col,
            predictions_count_col,
            correct_predictions_col,
        )
        .join(Prediction, Prediction.user_id == User.id)
        .where(Prediction.match_id == match_id)
        .group_by(User.id, User.name)
        .order_by(total_points_col.desc(), correct_predictions_col.desc(), User.name.asc())
    ).all()

    return [
        LeaderboardEntry(
            user_id=row.user_id,
            name=row.name,
            total_points=int(row.total_points),
            predictions_count=int(row.predictions_count),
            correct_predictions=int(row.correct_predictions),
        )
        for row in rows
    ]


class MatchSimulator:
    """Serializes per-match ball simulation, scoring, and WebSocket broadcasts."""

    def __init__(self) -> None:
        self._match_locks: dict[str, asyncio.Lock] = {}
        self._commentary_tasks: set[asyncio.Task[None]] = set()

    def _get_match_lock(self, match_id: str) -> asyncio.Lock:
        lock = self._match_locks.get(match_id)
        if lock is None:
            lock = asyncio.Lock()
            self._match_locks[match_id] = lock
        return lock

    def reset_locks(self) -> None:
        """Clear loop-bound locks on application shutdown."""
        self._match_locks.clear()

    async def shutdown(self) -> None:
        """Cancel and await any pending async commentary tasks and clear locks."""
        tasks = list(self._commentary_tasks)
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task
        self._commentary_tasks.clear()
        self.reset_locks()

    def _simulate_in_db(
        self,
        db: Session,
        match_id: str,
        payload: SimulateBallInput | None = None,
        auto_reset_completed: bool = False,
    ) -> tuple[Match, Ball, dict[str, Any], bool, int, int, list[dict[str, Any]] | None]:
        match = db.scalar(select(Match).where(Match.id == match_id))
        if match is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Match '{match_id}' not found",
            )

        if match.status == "completed":
            if not auto_reset_completed:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Match is already completed",
                )
            # Reset match scoreboard and clear predictions for a fresh loop, while
            # keeping seq strictly increasing across match resets.
            match.status = "live"
            match.current_innings = 1
            match.current_over = 0
            match.runs = 0
            match.wickets = 0
            match.legal_balls = 0
            db.execute(delete(Prediction).where(Prediction.match_id == match_id))
            db.flush()

        max_seq = db.scalar(select(func.max(Ball.seq)).where(Ball.match_id == match_id))
        next_seq = (int(max_seq) if max_seq is not None else 0) + 1

        innings = match.current_innings
        over = (match.legal_balls // 6) + 1
        ball_in_over = (match.legal_balls % 6) + 1

        default_runs, default_extras, default_legal, default_wicket, default_comm = random.choices(
            _OUTCOMES, weights=_OUTCOME_WEIGHTS, k=1
        )[0]

        runs_off_bat = (
            payload.runs_off_bat if payload and payload.runs_off_bat is not None else default_runs
        )
        extras = payload.extras if payload and payload.extras is not None else default_extras
        is_legal = payload.is_legal if payload and payload.is_legal is not None else default_legal
        is_wicket = (
            payload.is_wicket if payload and payload.is_wicket is not None else default_wicket
        )
        batsman = (
            payload.batsman
            if payload and payload.batsman is not None
            else _BATSMEN[match.wickets % len(_BATSMEN)]
        )
        bowler = (
            payload.bowler
            if payload and payload.bowler is not None
            else _BOWLERS[(over - 1) % len(_BOWLERS)]
        )
        commentary = (
            payload.commentary if payload and payload.commentary is not None else default_comm
        )

        match.status = "live"
        match.runs += runs_off_bat + extras
        if is_wicket:
            match.wickets += 1
        if is_legal:
            match.legal_balls += 1
        match.current_over = match.legal_balls // 6

        innings_ended = match.legal_balls >= OVERS_PER_INNINGS * 6 or match.wickets >= 10
        over_completed = is_legal and (match.legal_balls % 6 == 0)

        # Snapshot scoreboard right after this ball (before any innings reset).
        scoreboard = build_scoreboard_snapshot(match)

        ball = Ball(
            match_id=match_id,
            seq=next_seq,
            innings=innings,
            over=over,
            ball_in_over=ball_in_over,
            runs_off_bat=runs_off_bat,
            extras=extras,
            is_legal=is_legal,
            is_wicket=is_wicket,
            batsman=batsman,
            bowler=bowler,
            commentary=commentary,
            raw_event={
                "source": "simulator",
                "seq": next_seq,
                "innings": innings,
                "over": over,
                "ball_in_over": ball_in_over,
                "runs_off_bat": runs_off_bat,
                "extras": extras,
                "is_legal": is_legal,
                "is_wicket": is_wicket,
                "scoreboard": scoreboard,
            },
        )
        db.add(ball)
        db.flush()

        leaderboard_payload: list[dict[str, Any]] | None = None
        if over_completed or innings_ended:
            score_over_predictions(db, match_id, innings, over)
            leaderboard_payload = [
                entry.model_dump(mode="json")
                for entry in query_leaderboard(db, match_id)
            ]

        if innings_ended:
            if match.current_innings == 1:
                match.current_innings = 2
                match.current_over = 0
                match.legal_balls = 0
                match.runs = 0
                match.wickets = 0
            else:
                match.status = "completed"

        db.commit()
        db.refresh(match)
        db.refresh(ball)

        return match, ball, scoreboard, (over_completed or innings_ended), innings, over, leaderboard_payload

    async def simulate_next_ball(
        self,
        match_id: str,
        payload: SimulateBallInput | None = None,
        db: Session | None = None,
        auto_reset_completed: bool = False,
    ) -> SimulateResponse:
        """Simulate the next ball, commit, and broadcast ball (+ leaderboard) events."""
        async with self._get_match_lock(match_id):
            owns_session = db is None
            session = db if db is not None else database.SessionLocal()
            try:
                (
                    match,
                    ball,
                    scoreboard,
                    should_broadcast_leaderboard,
                    innings,
                    over,
                    leaderboard_payload,
                ) = self._simulate_in_db(
                    session,
                    match_id,
                    payload=payload,
                    auto_reset_completed=auto_reset_completed,
                )
            finally:
                if owns_session:
                    session.close()

            ball_msg = build_ball_ws_message(ball, scoreboard)
            await hub.broadcast(match_id, ball_msg)

            ball_context = {
                "innings": ball.innings,
                "over": ball.over,
                "ball_in_over": ball.ball_in_over,
                "batsman": ball.batsman,
                "bowler": ball.bowler,
                "runs_off_bat": ball.runs_off_bat,
                "extras": ball.extras,
                "is_legal": ball.is_legal,
                "is_wicket": ball.is_wicket,
            }
            commentary_task = asyncio.create_task(
                self._enrich_ball_commentary(
                    match_id=match_id,
                    ball_id=ball.id,
                    ball_seq=ball.seq,
                    ball_context=ball_context,
                )
            )
            self._commentary_tasks.add(commentary_task)
            commentary_task.add_done_callback(self._commentary_tasks.discard)

            if should_broadcast_leaderboard and leaderboard_payload is not None:
                await hub.broadcast(
                    match_id,
                    {
                        "type": "leaderboard",
                        "matchId": match_id,
                        "innings": innings,
                        "over": over,
                        "leaderboard": leaderboard_payload,
                    },
                )

            return SimulateResponse(
                match=MatchOut.model_validate(match),
                ball=BallOut.model_validate(ball),
            )

    async def _enrich_ball_commentary(
        self,
        *,
        match_id: str,
        ball_id: str,
        ball_seq: int,
        ball_context: dict[str, Any],
    ) -> None:
        """Generate grounded AI commentary in background without blocking the live ball feed."""
        try:
            commentary = await generate_ball_commentary(ball_context)
            async with self._get_match_lock(match_id):
                db = database.SessionLocal()
                try:
                    ball = db.scalar(select(Ball).where(Ball.id == ball_id))
                    if ball is None:
                        return
                    ball.commentary = commentary
                    db.commit()
                finally:
                    db.close()

            await hub.broadcast(
                match_id,
                {
                    "type": "commentary_update",
                    "matchId": match_id,
                    "ballId": ball_id,
                    "seq": ball_seq,
                    "commentary": commentary,
                },
            )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Failed to enrich commentary for ball %s", ball_id)


simulator = MatchSimulator()


async def run_demo_simulator_loop(
    match_id: str = "demo", interval_seconds: float = 2.5
) -> None:
    """Background task generating at least 1 ball every <=3s forever."""
    while True:
        try:
            await asyncio.sleep(interval_seconds)
            await simulator.simulate_next_ball(
                match_id=match_id,
                auto_reset_completed=True,
            )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Error in background simulator loop for match '%s'", match_id)
