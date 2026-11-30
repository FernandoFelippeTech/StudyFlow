from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from fsrs import Card as Memory
from fsrs import Scheduler
from sqlalchemy import func, select

from . import models as m
from .deps import db, row, setting
from .errors import collect
from .learning import LOCAL, eligible_cards, local_day

router = APIRouter()


def day(date_time):
    return datetime.fromisoformat(date_time).astimezone(LOCAL).date().isoformat()


def count(bucket, correct):
    bucket["reviews"] += 1
    bucket["correct"] += int(correct)


def stats_data(session):
    today = local_day()
    days = {(today - timedelta(days=i)).isoformat(): {"reviews": 0, "correct": 0, "seconds": 0}
            for i in reversed(range(30))}
    subjects = {s.id: {"id": s.id, "name": s.name, "reviews": 0, "correct": 0, "seconds": 0}
                for s in session.scalars(select(m.Subject))}
    topics = {t.id: {"id": t.id, "name": t.name, "reviews": 0, "correct": 0}
              for t in session.scalars(select(m.Topic))}
    active = set()
    reviews = correct = seconds = 0
    for review, card in session.execute(select(m.Review, m.Card).join(m.Card)):
        date = day(review.created)
        active.add(date)
        passed = review.rating > 1
        reviews += 1
        correct += passed
        for bucket in (days.get(date), subjects.get(card.subject_id), topics.get(card.topic_id)):
            if bucket is not None:
                count(bucket, passed)
    for entry in session.scalars(select(m.StudySession).where(m.StudySession.status == "completed")):
        date = day(entry.finished)
        active.add(date)
        seconds += entry.elapsed
        for bucket in (days.get(date), subjects.get(entry.subject_id)):
            if bucket is not None:
                bucket["seconds"] += entry.elapsed
    streak = 0
    point = today if today.isoformat() in active else today - timedelta(days=1)
    while point.isoformat() in active:
        streak += 1
        point -= timedelta(days=1)
    for bucket in [*days.values(), *subjects.values()]:
        bucket["minutes"] = round(bucket.pop("seconds") / 60, 1)
    total_cards = list(session.scalars(eligible_cards()))
    due = sum(card.due <= m.now() for card in total_cards)
    scheduler = Scheduler()
    at = datetime.now(timezone.utc)
    estimates = [scheduler.get_card_retrievability(Memory.from_dict(c.schedule), at)
                 for c in total_cards if c.schedule.get("last_review")]
    attempts = list(session.scalars(select(m.Attempt).where(m.Attempt.finished.is_not(None))
                                   .order_by(m.Attempt.finished.desc()).limit(100)))
    return {"reviews": reviews, "correct": correct, "accuracy": correct / reviews if reviews else None,
            "minutes": round(seconds / 60, 1), "streak": streak, "due": due, "cards": len(total_cards),
            "retention": sum(estimates) / len(estimates) if estimates else None, "retention_count": len(estimates),
            "daily": [{"day": key, **value} for key, value in days.items()], "subjects": list(subjects.values()),
            "topics": list(topics.values()), "exams": [row(a, omit=("snapshot",)) for a in attempts],
            "daily_goal": setting(session, "daily_goal", 45), "weekly_goal": setting(session, "weekly_goal", 240)}


@router.get("/stats")
def stats(session=Depends(db)):
    return stats_data(session)


@router.get("/dashboard")
def dashboard(session=Depends(db)):
    data = stats_data(session)
    date = local_day().isoformat()
    events = select(m.AcademicEvent).where(m.AcademicEvent.deleted.is_(False)).order_by(m.AcademicEvent.day)
    data.update({
        "drafts": session.scalar(select(func.count()).select_from(m.Draft).where(m.Draft.status == "pending")),
        "today": [row(e) for e in session.scalars(events.where(m.AcademicEvent.day == date))],
        "upcoming": [row(e) for e in session.scalars(events.where(m.AcademicEvent.day >= date,
                     m.AcademicEvent.kind.in_(["prova", "trabalho", "prazo"]), m.AcademicEvent.done.is_(False)).limit(8))],
        "recent": [row(x) for x in session.scalars(select(m.Material).where(m.Material.deleted.is_(False))
                                                 .order_by(m.Material.id.desc()).limit(6))],
        "attention": [item for item in collect(session) if not item["reviewed"]][:6],
    })
    return data
