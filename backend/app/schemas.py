import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

PredictionBucket = Literal["0-5", "6-10", "11+"]


class SignupRequest(BaseModel):
    email: str
    password: str = Field(min_length=4, max_length=72)
    name: str = Field(min_length=1, max_length=120)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_REGEX.match(normalized):
            raise ValueError("Invalid email address")
        return normalized

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Name cannot be empty")
        return stripped


class LoginRequest(BaseModel):
    email: str
    password: str = Field(min_length=1, max_length=72)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return value.strip().lower()


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    name: str
    role: Literal["fan", "admin"]
    created_at: datetime


class AuthResponse(BaseModel):
    token: str
    user: UserOut


class MatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    team_a: str
    team_b: str
    status: str
    current_innings: int
    current_over: int
    runs: int
    wickets: int
    legal_balls: int
    created_at: datetime

    @computed_field
    @property
    def overs(self) -> str:
        return f"{self.legal_balls // 6}.{self.legal_balls % 6}"

    @computed_field
    @property
    def run_rate(self) -> float:
        if self.legal_balls <= 0:
            return 0.0
        return round((self.runs * 6) / self.legal_balls, 2)


class BallOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    match_id: str
    seq: int
    innings: int
    over: int
    ball_in_over: int
    runs_off_bat: int
    extras: int
    is_legal: bool
    is_wicket: bool
    batsman: str
    bowler: str
    commentary: str
    raw_event: dict[str, Any] | None
    created_at: datetime


class BallsResponse(BaseModel):
    balls: list[BallOut]


class PredictionCreate(BaseModel):
    innings: int = Field(ge=1, le=2)
    over: int = Field(ge=1, le=50)
    bucket: PredictionBucket


class PredictionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    match_id: str
    user_id: str
    innings: int
    over: int
    bucket: PredictionBucket
    points_awarded: int | None
    created_at: datetime


class LeaderboardEntry(BaseModel):
    user_id: str
    name: str
    total_points: int
    predictions_count: int
    correct_predictions: int


class SimulateBallInput(BaseModel):
    runs_off_bat: int | None = Field(default=None, ge=0, le=6)
    extras: int | None = Field(default=None, ge=0, le=6)
    is_legal: bool | None = None
    is_wicket: bool | None = None
    batsman: str | None = Field(default=None, min_length=1, max_length=120)
    bowler: str | None = Field(default=None, min_length=1, max_length=120)
    commentary: str | None = None


class SimulateResponse(BaseModel):
    match: MatchOut
    ball: BallOut


class ChatCreateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Chat message cannot be empty")
        return stripped


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    match_id: str
    user_id: str
    user_name: str
    text: str
    created_at: datetime


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)

    @field_validator("question")
    @classmethod
    def validate_question(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Question cannot be empty")
        return stripped


class AskResponse(BaseModel):
    answer: str
