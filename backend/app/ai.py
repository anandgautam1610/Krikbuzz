import json
import logging
import re
from typing import Any

import httpx

from app.config import get_settings

logger = logging.getLogger(__name__)

_GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

_ABUSIVE_PATTERN = re.compile(
    r"\b("
    r"idiot|idiots|moron|morons|stupid|dumbass|loser|losers|scum|trash|"
    r"bastard|bastards|bitch|bitches|asshole|assholes|dickhead|"
    r"fuck\w*|shit\w*|cunt\w*|slur|retard\w*|whore\w*|slut\w*|"
    r"kill\s+yourself|kys|go\s+die|hate\s+you"
    r")\b",
    re.IGNORECASE,
)

_REFUSAL_ANSWER = (
    "I cannot answer that question because the available match data does not "
    "contain that information."
)


async def _call_gemini(
    *,
    system_prompt: str,
    user_prompt: str,
    json_output: bool = False,
    timeout_seconds: float = 8.0,
) -> str | None:
    """Call Gemini generateContent API asynchronously; return text or None if unavailable."""
    settings = get_settings()
    if not settings.gemini_api_key:
        return None

    url = f"{_GEMINI_API_BASE}/{settings.gemini_model}:generateContent"
    generation_config: dict[str, Any] = {"temperature": 0.2}
    if json_output:
        generation_config["responseMimeType"] = "application/json"

    body: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": generation_config,
    }

    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            response = await client.post(
                url,
                headers={"x-goog-api-key": settings.gemini_api_key},
                json=body,
            )
            response.raise_for_status()
            data = response.json()
        candidates = data.get("candidates") or []
        if not candidates:
            return None
        parts = candidates[0].get("content", {}).get("parts") or []
        text = "".join(p.get("text", "") for p in parts).strip()
        return text or None
    except Exception as exc:
        logger.warning("Gemini API call failed; falling back to local mode: %s", exc)
        return None


def _fallback_moderate(text: str) -> tuple[bool, str]:
    match = _ABUSIVE_PATTERN.search(text)
    if match:
        return False, "Message contains abusive, hateful, or harassing language."
    return True, ""


async def moderate_chat_message(text: str) -> tuple[bool, str]:
    """Check chat message for abuse/hate/harassment. Returns (is_clean, reason)."""
    raw = await _call_gemini(
        system_prompt=(
            "You are a strict chat moderator for a live cricket fan chat. "
            "Classify whether the user's message contains abuse, hate speech, slurs, "
            "harassment, threats, or severe profanity. Normal sports excitement or mild "
            "rivalry banter without personal attacks or slurs is allowed. "
            'Respond ONLY with JSON: {"allowed": boolean, "reason": string}.'
        ),
        user_prompt=f"Message to moderate:\n{text}",
        json_output=True,
    )
    if raw is not None:
        try:
            parsed = json.loads(raw)
            allowed = bool(parsed.get("allowed", True))
            reason = str(parsed.get("reason") or "Message violates community guidelines.")
            if not allowed:
                return False, reason
            # Even if LLM allows, still run deterministic slur/abuse guard as defense in depth.
            return _fallback_moderate(text)
        except (ValueError, TypeError):
            pass

    return _fallback_moderate(text)


def _fallback_ball_commentary(ball_data: dict[str, Any]) -> str:
    over = ball_data["over"]
    ball_in_over = ball_data["ball_in_over"]
    batsman = ball_data["batsman"]
    bowler = ball_data["bowler"]
    runs = int(ball_data["runs_off_bat"])
    extras = int(ball_data["extras"])
    is_legal = bool(ball_data["is_legal"])
    is_wicket = bool(ball_data["is_wicket"])

    prefix = f"{over}.{ball_in_over} {bowler} to {batsman}:"
    if is_wicket:
        return f"{prefix} WICKET! {batsman} is out off {bowler} (runs: {runs}, extras: {extras})."
    if not is_legal:
        return f"{prefix} Extra delivery conceded ({extras} extra, {runs} off bat)."
    if runs == 6:
        return f"{prefix} SIX! {batsman} launches {bowler} for 6 runs."
    if runs == 4:
        return f"{prefix} FOUR! {batsman} hits {bowler} for 4 runs."
    if runs == 0 and extras == 0:
        return f"{prefix} Dot ball, no run scored."
    total = runs + extras
    unit = "run" if total == 1 else "runs"
    return f"{prefix} {total} {unit} scored ({runs} off bat, {extras} extras)."


async def generate_ball_commentary(ball_data: dict[str, Any]) -> str:
    """Generate a single-line commentary strictly from the ball's JSON data."""
    raw = await _call_gemini(
        system_prompt=(
            "You are a cricket commentator. Write exactly ONE concise sentence of "
            "commentary using ONLY the provided ball JSON facts (over, ball_in_over, "
            "batsman, bowler, runs_off_bat, extras, is_legal, is_wicket). "
            "Do not invent fielders, shot names, speeds, or extra statistics."
        ),
        user_prompt=json.dumps(ball_data),
        json_output=False,
    )
    if raw:
        one_line = " ".join(raw.splitlines()).strip()
        if one_line:
            return one_line
    return _fallback_ball_commentary(ball_data)


def _fallback_answer_question(question: str, facts: dict[str, Any]) -> str:
    q = question.lower()
    match = facts["match"]
    current_batting = facts.get("current_batting") or {}
    on_crease = current_batting.get("on_crease") or []
    current_bowler = facts.get("current_bowler")
    top_scorer = facts.get("top_scorer")
    top_bowler = facts.get("highest_wicket_taker")
    bowlers = facts.get("bowlers") or []
    recent_balls = facts.get("recent_balls") or []

    # Reject clearly out-of-scope / unanswerable topics immediately.
    unanswerable_keywords = (
        "weather",
        "rain",
        "forecast",
        "temperature",
        "umpire",
        "referee",
        "stadium",
        "pitch report",
        "toss",
        "captain",
        "player of the match",
        "man of the match",
        "potm",
        "motm",
        "world cup",
        "career",
        "odi",
        "test match",
        "ranking",
        "betting",
        "odds",
        "predict",
        "who will win",
        "salary",
        "age",
        "height",
    )
    if any(kw in q for kw in unanswerable_keywords):
        return _REFUSAL_ANSWER

    if any(kw in q for kw in ("top scorer", "most runs", "highest scorer", "leading scorer", "best batsman")):
        if not top_scorer:
            return _REFUSAL_ANSWER
        return (
            f"The current top scorer is {top_scorer['batsman']} with "
            f"{top_scorer['runs']} runs off {top_scorer['balls_faced']} legal balls "
            f"(SR {top_scorer['strike_rate']})."
        )

    if any(kw in q for kw in ("wicket-taker", "wicket taker", "most wickets", "highest wickets", "best bowler")):
        if not top_bowler:
            return _REFUSAL_ANSWER
        return (
            f"The highest wicket-taker is {top_bowler['bowler']} with "
            f"{top_bowler['wickets']} wickets in {top_bowler['overs']} overs "
            f"(conceding {top_bowler['runs_conceded']} runs, economy {top_bowler['economy']})."
        )

    if any(
        kw in q
        for kw in (
            "who is batting",
            "who's batting",
            "batting now",
            "currently batting",
            "current batter",
            "current batsman",
            "on strike",
            "on the crease",
            "at the crease",
            "striker",
            "non-striker",
        )
    ):
        if not on_crease:
            return _REFUSAL_ANSWER
        parts = [
            f"{b['batsman']} ({b['role']}, {b['runs']} runs off {b['balls_faced']} balls)"
            for b in on_crease
        ]
        return f"Currently batting: {' and '.join(parts)}."

    if any(
        kw in q
        for kw in (
            "who is bowling",
            "who's bowling",
            "bowling now",
            "currently bowling",
            "current bowler",
        )
    ):
        if not current_bowler:
            return _REFUSAL_ANSWER
        return (
            f"Currently bowling: {current_bowler['bowler']} "
            f"({current_bowler['wickets']} wickets for {current_bowler['runs_conceded']} runs "
            f"in {current_bowler['overs']} overs, economy {current_bowler['economy']})."
        )

    if "economy" in q or "bowler" in q or "bowling" in q:
        if not bowlers:
            return _REFUSAL_ANSWER
        summary = "; ".join(
            f"{b['bowler']}: {b['wickets']}W for {b['runs_conceded']}R in {b['overs']} ov (econ {b['economy']})"
            for b in bowlers[:3]
        )
        return f"Current bowling figures: {summary}."

    if any(kw in q for kw in ("batting", "batsman", "batter")):
        if not on_crease and not top_scorer:
            return _REFUSAL_ANSWER
        if on_crease:
            parts = [
                f"{b['batsman']} ({b['role']}, {b['runs']} runs off {b['balls_faced']} balls)"
                for b in on_crease
            ]
            return f"Currently batting: {' and '.join(parts)}."

    if any(kw in q for kw in ("last ball", "recent ball", "latest ball", "last over")):
        if not recent_balls:
            return _REFUSAL_ANSWER
        last = recent_balls[0]
        return (
            f"Latest ball ({last['over']}.{last['ball_in_over']}): "
            f"{last['bowler']} to {last['batsman']}, {last['runs_off_bat']} off bat, "
            f"{last['extras']} extras, wicket={last['is_wicket']}."
        )

    if any(
        kw in q
        for kw in (
            "score",
            "runs",
            "wickets",
            "overs",
            "run rate",
            "innings",
            "status",
            "playing",
            "teams",
        )
    ):
        return (
            f"{match['team_a']} vs {match['team_b']} ({match['status']}): "
            f"Innings {match['current_innings']}, score is {match['runs']}/{match['wickets']} "
            f"in {match['overs']} overs (run rate {match['run_rate']})."
        )

    return _REFUSAL_ANSWER


async def answer_match_question(question: str, facts: dict[str, Any]) -> str:
    """Answer a fan question strictly from retrieved match database facts."""
    raw = await _call_gemini(
        system_prompt=(
            "You are a grounded cricket match Q&A assistant. Answer the user's question "
            "SOLELY using the exact JSON match facts provided (including current_batting, "
            "current_bowler, match scoreboard, top_batsmen, bowlers, and recent_balls). "
            "Never invent, estimate, or extrapolate any numbers, player stats, or external "
            "facts. If the provided JSON data cannot answer the question (for example, "
            "'Player of the Match', weather forecast, career stats, or any stat with no "
            "recorded data yet), politely refuse by explaining that the available match "
            "data cannot answer it."
        ),
        user_prompt=f"Match Facts JSON:\n{json.dumps(facts)}\n\nQuestion: {question}",
        json_output=False,
    )
    if raw:
        return raw
    return _fallback_answer_question(question, facts)
