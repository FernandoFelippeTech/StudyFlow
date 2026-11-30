from datetime import date, datetime, timedelta, timezone
from datetime import time as ClockTime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from . import models as m
from .deps import db, get, row, setting
from .learning import Content, academic_context, local_day, take_write_lock

router = APIRouter()
EventKind = Literal["estudo", "prova", "trabalho", "prazo", "revisão", "personalizado"]


class Preferences(BaseModel):
    retention: float = Field(default=0.90, ge=0.70, le=0.99)
    daily_limit: int = Field(default=60, ge=1, le=999)
    availability: list[int] = Field(default_factory=lambda: [60, 60, 60, 60, 60, 90, 0], min_length=7, max_length=7)
    daily_goal: int = Field(default=45, ge=1, le=1440)
    weekly_goal: int = Field(default=240, ge=1, le=10080)
    focus_minutes: int = Field(default=25, ge=1, le=180)
    break_minutes: int = Field(default=5, ge=1, le=60)


@router.get("/settings")
def preferences(session=Depends(db)):
    return {key: setting(session, key, default) for key, default in Preferences().model_dump().items()}


@router.patch("/settings")
def update_preferences(body: Preferences, session=Depends(db)):
    if any(not 0 <= value <= 1440 for value in body.availability):
        raise HTTPException(422, "A disponibilidade deve estar entre 0 e 1440 minutos por dia.")
    for key, value in body.model_dump(exclude_unset=True).items():
        session.merge(m.Setting(key=key, value=value))
    session.commit()
    return preferences(session)


class EventInput(BaseModel):
    name: Content
    description: str = ""
    day: date
    time: ClockTime | None = None
    minutes: int = Field(default=30, ge=1, le=1440)
    kind: EventKind = "estudo"
    subject_id: int | None = None
    done: bool = False


@router.get("/events")
def events(start: date | None = None, end: date | None = None, session=Depends(db)):
    query = select(m.AcademicEvent).where(m.AcademicEvent.deleted.is_(False))
    if start:
        query = query.where(m.AcademicEvent.day >= start.isoformat())
    if end:
        query = query.where(m.AcademicEvent.day <= end.isoformat())
    return [row(event) for event in session.scalars(query.order_by(m.AcademicEvent.day, m.AcademicEvent.time))]


@router.post("/events", status_code=201)
def create_event(body: EventInput, session=Depends(db)):
    academic_context(session, body.subject_id)
    event = m.AcademicEvent(**body.model_dump(mode="json"))
    session.add(event)
    session.commit()
    return row(event)


class EventPatch(EventInput):
    name: Content | None = None
    day: date | None = None


@router.patch("/events/{event_id}")
def edit_event(event_id: int, body: EventPatch, session=Depends(db)):
    event = get(session, m.AcademicEvent, event_id)
    values = body.model_dump(exclude_unset=True, mode="json")
    if any(values.get(key, True) is None for key in ("name", "day")):
        raise HTTPException(422, "Informe o nome e o dia.")
    academic_context(session, values.get("subject_id"))
    if any(key != "done" and getattr(event, key) != value for key, value in values.items()):
        event.automatic = False
    for key, value in values.items():
        setattr(event, key, value)
    session.commit()
    return row(event)


@router.delete("/events/{event_id}")
def delete_event(event_id: int, session=Depends(db)):
    event = get(session, m.AcademicEvent, event_id)
    event.deleted = True
    session.commit()
    return row(event)


class PlanInput(BaseModel):
    start: date = Field(default_factory=local_day)
    days: int = Field(default=7, ge=1, le=31)


@router.post("/plan")
def plan(body: PlanInput, session=Depends(db)):
    take_write_lock(session)
    subjects = list(session.scalars(select(m.Subject).where(m.Subject.deleted.is_(False), m.Subject.archived.is_(False))))
    end = body.start + timedelta(days=body.days - 1)
    past = list(session.scalars(select(m.AcademicEvent).where(m.AcademicEvent.deleted.is_(False))))
    for event in past:
        if event.automatic and not event.done and event.day <= end.isoformat():
            event.deleted = True
    due = dict(session.execute(select(m.Card.subject_id, func.count()).where(m.Card.due <= m.now(),
                        m.Card.deleted.is_(False), m.Card.archived.is_(False)).group_by(m.Card.subject_id)).all())
    errors = dict(session.execute(select(m.Card.subject_id, func.count()).join(m.Review)
                                  .where(m.Review.rating == 1).group_by(m.Card.subject_id)).all())
    loads = dict(session.execute(select(m.Material.subject_id, func.count()).where(m.Material.deleted.is_(False))
                                 .group_by(m.Material.subject_id)).all())
    availability = setting(session, "availability", Preferences().availability)
    focus = setting(session, "focus_minutes", 25)
    allocations = {item.id: 0 for item in subjects}
    output = []
    for offset in range(body.days):
        day = body.start + timedelta(days=offset)
        key = day.isoformat()
        booked = sum(event.minutes for event in past if not event.deleted and event.day == key)
        remaining = max(0, availability[day.weekday()] - booked)

        def priority(subject):
            distance = min(((date.fromisoformat(e.day) - day).days for e in past if e.subject_id == subject.id
                            and e.kind in {"prova", "trabalho", "prazo"} and not e.done and not e.deleted
                            and e.day >= key), default=40)
            return (subject.priority * 2 + max(0, 12 - distance) + min(12, due.get(subject.id, 0))
                    + min(8, errors.get(subject.id, 0)) + min(5, loads.get(subject.id, 0))
                    - allocations[subject.id], -subject.id)

        while subjects and remaining >= min(focus, 10):
            selected = max(subjects, key=priority)
            minutes = min(remaining, focus)
            event = m.AcademicEvent(name=f"Estudar {selected.name}", subject_id=selected.id, minutes=minutes,
                                    day=key, kind="estudo", automatic=True)
            session.add(event)
            output.append(event)
            allocations[selected.id] += 4
            remaining -= minutes
    session.commit()
    return [row(event) for event in output]


class SessionInput(BaseModel):
    subject_id: int | None = None
    target: int = Field(ge=1, le=21600)


def elapsed(item, moment):
    current = int((moment - datetime.fromisoformat(item.since)).total_seconds()) if item.since else 0
    return min(item.target, item.elapsed + max(0, current))


def session_row(item):
    return {**row(item), "current_elapsed": elapsed(item, datetime.now(timezone.utc))}


@router.get("/sessions")
def sessions(session=Depends(db)):
    return [session_row(item) for item in session.scalars(select(m.StudySession).order_by(m.StudySession.id.desc()))]


@router.post("/sessions", status_code=201)
def start_session(body: SessionInput, session=Depends(db)):
    take_write_lock(session)
    academic_context(session, body.subject_id)
    if session.scalar(select(m.StudySession.id).where(m.StudySession.status.in_(["running", "paused"])).limit(1)):
        raise HTTPException(409, "Conclua ou cancele a sessão atual antes de iniciar outra.")
    item = m.StudySession(**body.model_dump(), since=m.now())
    session.add(item)
    session.commit()
    return session_row(item)


@router.post("/sessions/{session_id}/{action}")
def session_action(session_id: int, action: Literal["pause", "resume", "finish", "cancel"], session=Depends(db)):
    take_write_lock(session)
    item = get(session, m.StudySession, session_id)
    allowed = {"pause": {"running"}, "resume": {"paused"}, "finish": {"running", "paused"},
               "cancel": {"running", "paused"}}
    if item.status not in allowed[action]:
        raise HTTPException(409, "A ação não está disponível para esta sessão.")
    moment = datetime.now(timezone.utc)
    item.elapsed = elapsed(item, moment)
    item.since = None
    if action == "pause":
        item.status = "paused"
    elif action == "resume":
        item.status = "running"
        item.since = moment.isoformat()
    else:
        item.status = "completed" if action == "finish" and item.elapsed > 0 else "abandoned"
        item.finished = moment.isoformat()
    session.commit()
    return session_row(item)
