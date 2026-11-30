import csv
from datetime import datetime, time, timezone
from hashlib import sha256
from io import StringIO
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fsrs import Card as Memory
from fsrs import Rating, Scheduler
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from sqlalchemy import func, select
from typing_extensions import Annotated

from . import models as m
from .deps import db, get, row, setting

router = APIRouter()
LOCAL = ZoneInfo("America/Sao_Paulo")
Content = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20000)]


def local_day():
    return datetime.now(LOCAL).date()


class CardInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    front: Content
    back: Content
    kind: str = "pergunta"
    difficulty: Literal["fácil", "média", "difícil"] = "média"
    tags: list[str] = Field(default_factory=list, max_length=50)
    subject_id: int | None = None
    topic_id: int | None = None
    source_id: int | None = None
    archived: bool = False
    deleted: bool = False


class CardPatch(CardInput):
    front: Content | None = None
    back: Content | None = None


def academic_context(session, subject_id=None, topic_id=None):
    if subject_id is not None:
        get(session, m.Subject, subject_id)
    if topic_id is not None:
        topic = get(session, m.Topic, topic_id)
        if subject_id not in (None, topic.subject_id):
            raise HTTPException(422, "O tópico pertence a outra disciplina.")
        return topic.subject_id
    return subject_id


def card_values(session, body, card_id=None):
    data = body.model_dump()
    data["subject_id"] = academic_context(session, data["subject_id"], data["topic_id"])
    if data["source_id"]:
        get(session, m.Segment, data["source_id"])
    if not data["front"] or not data["back"]:
        raise HTTPException(422, "Informe a frente e o verso.")
    normalized = " ".join(data["front"].casefold().split()) + "\x1f" + " ".join(data["back"].casefold().split())
    data["fingerprint"] = sha256(normalized.encode()).hexdigest()
    if not data["deleted"] and session.scalar(select(m.Card.id).where(
        m.Card.fingerprint == data["fingerprint"], m.Card.deleted.is_(False), m.Card.id != (card_id or -1)
    ).limit(1)):
        raise HTTPException(409, "Já existe um cartão com a mesma frente e verso.")
    return data


def add_card(session, body):
    data = card_values(session, body)
    memory = Memory()
    card = m.Card(**data, schedule=memory.to_dict(), due=memory.due.isoformat())
    session.add(card)
    return card


@router.post("/cards", status_code=201)
def create(body: CardInput, session=Depends(db)):
    card = add_card(session, body)
    session.commit()
    return row(card)


@router.post("/cards/import", status_code=201)
def import_cards(file: UploadFile = File(), subject_id: int | None = Form(None), session=Depends(db)):
    if not (file.filename or "").lower().endswith(".csv"):
        raise HTTPException(415, "Selecione um arquivo CSV.")
    raw = file.file.read(2 * 1024 * 1024 + 1)
    if len(raw) > 2 * 1024 * 1024:
        raise HTTPException(413, "O CSV ultrapassa 2 MB.")
    academic_context(session, subject_id)
    try:
        content = raw.decode("utf-8-sig")
        reader = csv.reader(StringIO(content, newline=""), strict=True)
        header = next(reader, [])
        if [cell.strip().casefold() for cell in header[:2]] != ["frente", "verso"]:
            raise HTTPException(422, "O CSV deve começar pelas colunas Frente e Verso.")
        imported = 0
        duplicates = 0
        invalid = []
        for line, cells in enumerate(reader, 2):
            if line > 1001:
                raise HTTPException(422, "Use até mil cartões por arquivo.")
            if not cells:
                continue
            try:
                front, back = cells[:2]
                values = CardInput(front=front, back=back, subject_id=subject_id,
                                   tags=[tag.strip() for tag in cells[2].split(",") if tag.strip()] if len(cells) > 2 else [],
                                   kind=cells[3] if len(cells) > 3 and cells[3] else "pergunta",
                                   difficulty=cells[4] if len(cells) > 4 and cells[4] else "média")
                add_card(session, values)
                imported += 1
            except (ValidationError, ValueError):
                invalid.append(line)
            except HTTPException as exc:
                if exc.status_code != 409:
                    raise
                duplicates += 1
    except (UnicodeError, csv.Error) as exc:
        raise HTTPException(422, "O CSV deve estar bem formado e usar UTF-8.") from exc
    session.commit()
    return {"imported": imported, "duplicates": duplicates, "invalid": invalid}


@router.patch("/cards/{card_id}")
def update(card_id: int, body: CardPatch, session=Depends(db)):
    card = get(session, m.Card, card_id, include_deleted=True)
    current = {key: getattr(card, key) for key in CardInput.model_fields}
    current.update(body.model_dump(exclude_unset=True))
    if current["front"] is None or current["back"] is None:
        raise HTTPException(422, "Informe a frente e o verso.")
    for key, value in card_values(session, CardInput(**current), card.id).items():
        setattr(card, key, value)
    session.commit()
    return row(card)


@router.delete("/cards/{card_id}")
def trash(card_id: int, session=Depends(db)):
    card = get(session, m.Card, card_id)
    card.deleted = True
    session.commit()
    return row(card)


def eligible_cards():
    return select(m.Card).outerjoin(m.Subject).where(
        m.Card.deleted.is_(False), m.Card.archived.is_(False),
        (m.Subject.id.is_(None) | (m.Subject.deleted.is_(False) & m.Subject.archived.is_(False)))
    )


@router.get("/cards")
def cards(mode: Literal["due", "new", "errors", "free", "intensive"] | None = None,
          subject_id: int | None = None, topic_id: int | None = None, q: str = "",
          difficulty: str | None = None, state: Literal["active", "archived", "trash"] = "active",
          session=Depends(db)):
    query = eligible_cards() if state == "active" else select(m.Card).where(m.Card.deleted == (state == "trash"))
    if state == "archived":
        query = query.where(m.Card.archived.is_(True))
    if mode == "due":
        query = query.where(m.Card.due <= m.now())
        start = datetime.combine(local_day(), time.min, LOCAL).astimezone(timezone.utc).isoformat()
        used = session.scalar(select(func.count()).select_from(m.Review).where(
            m.Review.scheduled.is_(True), m.Review.created >= start))
        query = query.limit(max(0, setting(session, "daily_limit", 60) - used))
    if mode == "new":
        query = query.where(~m.Card.id.in_(select(m.Review.card_id).where(m.Review.scheduled.is_(True))))
    if mode == "errors":
        query = query.where(m.Card.id.in_(select(m.Review.card_id).where(m.Review.rating == 1)))
    if subject_id is not None:
        query = query.where(m.Card.subject_id == subject_id)
    if topic_id is not None:
        query = query.where(m.Card.topic_id == topic_id)
    if q.strip():
        query = query.where(m.Card.front.icontains(q.strip(), autoescape=True) |
                            m.Card.back.icontains(q.strip(), autoescape=True))
    if difficulty:
        query = query.where(m.Card.difficulty == difficulty)
    return [row(card) for card in session.scalars(query.order_by(m.Card.due, m.Card.id))]


class Grade(BaseModel):
    rating: int = Field(ge=1, le=4)
    scheduled: bool = True


def take_write_lock(session):
    session.connection().exec_driver_sql("BEGIN IMMEDIATE")


@router.post("/cards/{card_id}/reviews", status_code=201)
def review(card_id: int, body: Grade, session=Depends(db)):
    take_write_lock(session)
    card = session.scalar(eligible_cards().where(m.Card.id == card_id))
    if card is None:
        raise HTTPException(404, "Cartão indisponível.")
    previous = card.schedule
    result = previous
    if body.scheduled:
        scheduler = Scheduler(desired_retention=setting(session, "retention", 0.90))
        updated, _ = scheduler.review_card(Memory.from_dict(previous), Rating(body.rating))
        result = updated.to_dict()
        card.schedule = result
        card.due = updated.due.isoformat()
    entry = m.Review(card_id=card.id, rating=body.rating, previous=previous, result=result, scheduled=body.scheduled)
    session.add(entry)
    session.commit()
    return row(entry)


@router.get("/cards/{card_id}/reviews")
def history(card_id: int, session=Depends(db)):
    get(session, m.Card, card_id, include_deleted=True)
    return [row(item) for item in session.scalars(select(m.Review).where(m.Review.card_id == card_id)
                                                .order_by(m.Review.id.desc()))]


@router.get("/cards/{card_id}/forecast")
def forecast(card_id: int, session=Depends(db)):
    card = get(session, m.Card, card_id)
    scheduler = Scheduler(desired_retention=setting(session, "retention", 0.90), enable_fuzzing=False)
    moment = datetime.now(timezone.utc)
    return {rating.value: scheduler.review_card(Memory.from_dict(card.schedule), rating, moment)[0].due.isoformat()
            for rating in Rating}
