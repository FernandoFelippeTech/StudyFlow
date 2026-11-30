from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select

from . import models as m
from .deps import db, row
from .learning import CardInput, add_card, take_write_lock

router = APIRouter()


def collect(session):
    cards = session.execute(select(m.Card, func.count(m.Review.id), func.max(m.Review.created))
                            .join(m.Review).where(m.Review.rating == 1).group_by(m.Card.id))
    questions = session.execute(select(m.Question, m.Exam, func.count(m.Answer.id), func.max(m.Attempt.finished))
                                .join(m.Answer, m.Answer.question_id == m.Question.id)
                                .join(m.Exam, m.Exam.id == m.Question.exam_id)
                                .join(m.Attempt, m.Attempt.id == m.Answer.attempt_id)
                                .where(m.Answer.correct.is_(False), m.Attempt.finished.is_not(None))
                                .group_by(m.Question.id, m.Exam.id))
    states = {state.key: state.reviewed for state in session.scalars(select(m.ErrorState))}
    mistakes = []
    for card, count, last in cards:
        mistakes.append(dict(key=f"card-{card.id}", count=count, last=last, front=card.front, back=card.back,
                             card_id=card.id, question_id=None, source_id=card.source_id, difficulty=card.difficulty,
                             subject_id=card.subject_id, topic_id=card.topic_id))
    for question, exam, count, last in questions:
        mistakes.append(dict(key=f"question-{question.id}", count=count, last=last, front=question.prompt,
                             back=question.expected, card_id=None, question_id=question.id, source_id=question.source_id,
                             difficulty=question.difficulty, subject_id=exam.subject_id, topic_id=exam.topic_id))
    for item in mistakes:
        item["reviewed"] = states.get(item["key"], "") >= item["last"]
    return sorted(mistakes, key=lambda item: (item["count"], item["last"]), reverse=True)


@router.get("/errors")
def errors(subject_id: int | None = None, topic_id: int | None = None, difficulty: str | None = None,
           reviewed: bool | None = None, minimum: int = 1, session=Depends(db)):
    filters = {"subject_id": subject_id, "topic_id": topic_id, "difficulty": difficulty, "reviewed": reviewed}
    return [item for item in collect(session) if item["count"] >= minimum and
            all(value is None or item[key] == value for key, value in filters.items())]


def find(session, key):
    item = next((item for item in collect(session) if item["key"] == key), None)
    if item is None:
        raise HTTPException(404, "Erro não encontrado.")
    return item


@router.post("/errors/{key}/reviewed")
def reviewed(key: str, session=Depends(db)):
    take_write_lock(session)
    find(session, key)
    session.merge(m.ErrorState(key=key, reviewed=m.now()))
    session.commit()
    return {"reviewed": True}


@router.post("/errors/{key}/flashcard", status_code=201)
def make_card(key: str, session=Depends(db)):
    take_write_lock(session)
    item = find(session, key)
    if item["card_id"]:
        raise HTTPException(409, "Este erro já está associado a um cartão.")
    fields = {k: item[k] for k in ("front", "back", "subject_id", "topic_id", "source_id", "difficulty")}
    card = add_card(session, CardInput(**fields))
    session.commit()
    return row(card)
