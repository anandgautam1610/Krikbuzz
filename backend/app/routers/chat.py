from collections import defaultdict
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import answer_match_question, moderate_chat_message
from app.database import get_db
from app.models import Ball, ChatMessage, Match, User
from app.rate_limit import chat_rate_limiter
from app.schemas import (
    AskRequest,
    AskResponse,
    ChatCreateRequest,
    ChatMessageOut,
)
from app.security import get_current_user
from app.simulator import build_scoreboard_snapshot, compute_run_rate, format_overs
from app.ws import hub

router = APIRouter(prefix="/api/matches", tags=["chat-and-ai"])


def _get_match_or_404(db: Session, match_id: str) -> Match:
    match = db.scalar(select(Match).where(Match.id == match_id))
    if match is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Match '{match_id}' not found",
        )
    return match


def _build_match_facts(db: Session, match: Match) -> dict[str, Any]:
    """Retrieve exact aggregated facts from the database for Ask the Match."""
    all_balls = list(
        db.scalars(
            select(Ball)
            .where(Ball.match_id == match.id)
            .order_by(Ball.seq.asc())
        ).all()
    )

    # Extract contiguous balls belonging to the current innings (handles looped demo resets).
    current_innings_desc: list[Ball] = []
    prev_over: int | None = None
    for b in reversed(all_balls):
        if b.innings != match.current_innings:
            break
        if prev_over is not None and b.over > prev_over:
            break
        current_innings_desc.append(b)
        prev_over = b.over
    balls = list(reversed(current_innings_desc))

    batsman_stats: dict[str, dict[str, int]] = defaultdict(
        lambda: {"runs": 0, "balls_faced": 0, "fours": 0, "sixes": 0}
    )
    bowler_stats: dict[str, dict[str, int]] = defaultdict(
        lambda: {"wickets": 0, "runs_conceded": 0, "legal_balls": 0}
    )
    dismissed_batsmen: set[str] = set()

    for b in balls:
        bat = batsman_stats[b.batsman]
        bat["runs"] += b.runs_off_bat
        if b.is_legal:
            bat["balls_faced"] += 1
        if b.runs_off_bat == 4:
            bat["fours"] += 1
        elif b.runs_off_bat == 6:
            bat["sixes"] += 1
        if b.is_wicket:
            dismissed_batsmen.add(b.batsman)

        bowl = bowler_stats[b.bowler]
        bowl["runs_conceded"] += b.runs_off_bat + b.extras
        if b.is_legal:
            bowl["legal_balls"] += 1
        if b.is_wicket:
            bowl["wickets"] += 1

    def _batsman_entry(name: str) -> dict[str, Any]:
        st = batsman_stats[name]
        sr = round((st["runs"] * 100) / st["balls_faced"], 2) if st["balls_faced"] > 0 else 0.0
        return {
            "batsman": name,
            "runs": st["runs"],
            "balls_faced": st["balls_faced"],
            "fours": st["fours"],
            "sixes": st["sixes"],
            "strike_rate": sr,
        }

    top_batsmen = [_batsman_entry(name) for name in batsman_stats]
    top_batsmen.sort(key=lambda x: (-x["runs"], x["balls_faced"], x["batsman"]))

    def _bowler_entry(name: str) -> dict[str, Any]:
        st = bowler_stats[name]
        return {
            "bowler": name,
            "wickets": st["wickets"],
            "runs_conceded": st["runs_conceded"],
            "legal_balls": st["legal_balls"],
            "overs": format_overs(st["legal_balls"]),
            "economy": compute_run_rate(st["runs_conceded"], st["legal_balls"]),
        }

    bowlers = [_bowler_entry(name) for name in bowler_stats]
    bowlers.sort(key=lambda x: (-x["wickets"], x["economy"], x["bowler"]))

    highest_wicket_taker = next((b for b in bowlers if b["wickets"] > 0), None)

    # Identify current striker, non-striker, and bowler strictly from recorded balls.
    striker_entry: dict[str, Any] | None = None
    non_striker_entry: dict[str, Any] | None = None
    current_bowler_entry: dict[str, Any] | None = None

    if balls:
        last_ball = balls[-1]
        current_bowler_entry = _bowler_entry(last_ball.bowler)

        active_order: list[str] = []
        for b in reversed(balls):
            if b.batsman not in dismissed_batsmen and b.batsman not in active_order:
                active_order.append(b.batsman)
                if len(active_order) == 2:
                    break

        if not last_ball.is_wicket and last_ball.batsman not in dismissed_batsmen:
            striker_name = last_ball.batsman
            striker_entry = {**_batsman_entry(striker_name), "role": "striker"}
            other_name = next((n for n in active_order if n != striker_name), None)
            if other_name is not None:
                non_striker_entry = {**_batsman_entry(other_name), "role": "non_striker"}
        elif active_order:
            striker_entry = {**_batsman_entry(active_order[0]), "role": "striker"}
            if len(active_order) > 1:
                non_striker_entry = {**_batsman_entry(active_order[1]), "role": "non_striker"}

    on_crease = [e for e in (striker_entry, non_striker_entry) if e is not None]

    recent_balls = [
        {
            "seq": b.seq,
            "innings": b.innings,
            "over": b.over,
            "ball_in_over": b.ball_in_over,
            "batsman": b.batsman,
            "bowler": b.bowler,
            "runs_off_bat": b.runs_off_bat,
            "extras": b.extras,
            "is_legal": b.is_legal,
            "is_wicket": b.is_wicket,
            "commentary": b.commentary,
        }
        for b in reversed(balls[-6:])
    ]

    return {
        "match": build_scoreboard_snapshot(match),
        "total_balls_recorded": len(balls),
        "current_batting": {
            "striker": striker_entry,
            "non_striker": non_striker_entry,
            "on_crease": on_crease,
        },
        "current_bowler": current_bowler_entry,
        "top_scorer": top_batsmen[0] if top_batsmen else None,
        "top_batsmen": top_batsmen[:5],
        "highest_wicket_taker": highest_wicket_taker,
        "bowlers": bowlers[:5],
        "recent_balls": recent_balls,
    }


@router.get("/{match_id}/chat", response_model=list[ChatMessageOut])
def list_chat_messages(
    match_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[ChatMessage]:
    """Return recent fan chat messages for a match ordered oldest-to-newest."""
    _get_match_or_404(db, match_id)
    messages = list(
        db.scalars(
            select(ChatMessage)
            .where(ChatMessage.match_id == match_id)
            .order_by(ChatMessage.created_at.desc())
            .limit(limit)
        ).all()
    )
    messages.reverse()
    return messages


@router.post(
    "/{match_id}/chat",
    response_model=ChatMessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def post_chat_message(
    match_id: str,
    payload: ChatCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChatMessage:
    """Post a moderated fan chat message with per-user rate limiting."""
    _get_match_or_404(db, match_id)

    if not chat_rate_limiter.allow(current_user.id):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded: maximum 5 messages per 10 seconds.",
        )

    is_clean, reason = await moderate_chat_message(payload.text)
    if not is_clean:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Message blocked by moderation: {reason}",
        )

    chat_msg = ChatMessage(
        match_id=match_id,
        user_id=current_user.id,
        user_name=current_user.name,
        text=payload.text,
    )
    db.add(chat_msg)
    db.commit()
    db.refresh(chat_msg)

    msg_out = ChatMessageOut.model_validate(chat_msg)
    await hub.broadcast(
        match_id,
        {
            "type": "chat",
            "matchId": match_id,
            "message": msg_out.model_dump(mode="json"),
        },
    )
    return chat_msg


@router.post("/{match_id}/ask", response_model=AskResponse)
async def ask_the_match(
    match_id: str,
    payload: AskRequest,
    db: Session = Depends(get_db),
) -> AskResponse:
    """Answer a question strictly from retrieved match facts in the database."""
    match = _get_match_or_404(db, match_id)
    facts = _build_match_facts(db, match)
    answer = await answer_match_question(payload.question, facts)
    return AskResponse(answer=answer)
