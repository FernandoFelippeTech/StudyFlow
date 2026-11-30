import random
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select

from . import models as m
from .deps import db, get, row
from .learning import Content, academic_context, take_write_lock

router = APIRouter()
OBJECTIVE = {"múltipla escolha", "verdadeiro ou falso", "lacuna"}
KINDS = Literal["múltipla escolha", "verdadeiro ou falso", "lacuna", "discursiva", "código", "erro", "prática"]


def normalized(value):
    return " ".join(unicodedata.normalize("NFC", value).casefold().split())


class QuestionInput(BaseModel):
    prompt: Content
    expected: Content
    explanation: str = Field(default="", max_length=20000)
    kind: KINDS = "discursiva"
    options: list[str] = Field(default_factory=list, max_length=10)
    difficulty: Literal["fácil", "média", "difícil"] = "média"
    source_id: int | None = None

    @model_validator(mode="after")
    def validate_options(self):
        if self.kind == "verdadeiro ou falso":
            self.options = ["Verdadeiro", "Falso"]
        if self.kind in {"múltipla escolha", "verdadeiro ou falso"}:
            values = {normalized(value) for value in self.options}
            if len(values) < 2 or len(values) != len(self.options) or normalized(self.expected) not in values:
                raise ValueError("A resposta esperada deve constar nas alternativas, que devem ser distintas.")
        return self


class ExamInput(BaseModel):
    name: Content
    description: str = ""
    subject_id: int | None = None
    topic_id: int | None = None
    randomize: bool = False
    immediate: bool = False
    minutes: int | None = Field(default=None, ge=1, le=600)
    questions: list[QuestionInput] = Field(min_length=1, max_length=100)


def questions(session, exam_id):
    return list(session.scalars(select(m.Question).where(m.Question.exam_id == exam_id).order_by(m.Question.id)))


@router.get("/exams")
def list_exams(session=Depends(db)):
    return [row(item) for item in session.scalars(select(m.Exam).where(m.Exam.deleted.is_(False))
                                                 .order_by(m.Exam.id.desc()))]


@router.post("/exams", status_code=201)
def create_exam(body: ExamInput, session=Depends(db)):
    values = body.model_dump(exclude={"questions"})
    values["subject_id"] = academic_context(session, body.subject_id, body.topic_id)
    item = m.Exam(**values)
    session.add(item)
    session.flush()
    for item_body in body.questions:
        if item_body.source_id:
            get(session, m.Segment, item_body.source_id)
        session.add(m.Question(exam_id=item.id, **item_body.model_dump()))
    session.commit()
    return row(item)


@router.get("/exams/{exam_id}")
def exam(exam_id: int, session=Depends(db)):
    item = get(session, m.Exam, exam_id)
    return {**row(item), "questions": [row(q) for q in questions(session, item.id)]}


def expiration(attempt):
    minutes = attempt.snapshot["minutes"]
    return datetime.fromisoformat(attempt.created) + timedelta(minutes=minutes) if minutes else None


def current_answers(session, attempt):
    return list(session.scalars(select(m.Answer).where(m.Answer.attempt_id == attempt.id).order_by(m.Answer.id)))


def attempt_payload(session, attempt):
    answers = current_answers(session, attempt)
    answered_ids = {answer.question_id for answer in answers}
    public = []
    for question in attempt.snapshot["questions"]:
        hidden = () if attempt.finished or (attempt.snapshot["immediate"] and question["id"] in answered_ids) else (
            "expected", "explanation", "source_id")
        public.append({k: v for k, v in question.items() if k not in hidden})
    deadline = expiration(attempt)
    return {**row(attempt, omit=("snapshot",)), "questions": public, "immediate": attempt.snapshot["immediate"],
            "expires": deadline.isoformat() if deadline else None,
            "answers": [row(a, omit=() if attempt.finished or attempt.snapshot["immediate"] else ("correct",)) for a in answers]}


@router.post("/exams/{exam_id}/attempts", status_code=201)
def begin(exam_id: int, session=Depends(db)):
    item = get(session, m.Exam, exam_id)
    snapshot = [row(q) for q in questions(session, exam_id)]
    if item.randomize:
        random.shuffle(snapshot)
    attempt = m.Attempt(exam_id=item.id, snapshot={"questions": snapshot, "minutes": item.minutes, "immediate": item.immediate})
    session.add(attempt)
    session.commit()
    return attempt_payload(session, attempt)


def finalize(session, attempt, at):
    deadline = expiration(attempt)
    end = min(at, deadline) if deadline else at
    answers = {a.question_id: a for a in current_answers(session, attempt)}
    for question in attempt.snapshot["questions"]:
        if question["id"] not in answers:
            answer = m.Answer(attempt_id=attempt.id, question_id=question["id"], body="",
                              correct=False if question["kind"] in OBJECTIVE else None)
            session.add(answer)
            answers[question["id"]] = answer
    graded = [a.correct for a in answers.values() if a.correct is not None]
    attempt.score = sum(graded) / len(graded) if graded else None
    attempt.duration = int((end - datetime.fromisoformat(attempt.created)).total_seconds())
    attempt.finished = end.isoformat()
    session.commit()


@router.get("/attempts")
def attempts(exam_id: int | None = None, session=Depends(db)):
    query = select(m.Attempt)
    if exam_id:
        query = query.where(m.Attempt.exam_id == exam_id)
    return [row(a, omit=("snapshot",)) for a in session.scalars(query.order_by(m.Attempt.id.desc()))]


@router.get("/attempts/{attempt_id}")
def attempt(attempt_id: int, session=Depends(db)):
    item = get(session, m.Attempt, attempt_id)
    return attempt_payload(session, item)


class Reply(BaseModel):
    question_id: int
    body: str = Field(max_length=20000)


@router.put("/attempts/{attempt_id}/answers")
def answer(attempt_id: int, body: Reply, session=Depends(db)):
    take_write_lock(session)
    item = get(session, m.Attempt, attempt_id)
    deadline = expiration(item)
    if item.finished or (deadline and datetime.now(timezone.utc) >= deadline):
        raise HTTPException(409, "A tentativa já terminou. Finalize para consultar a correção.")
    question = next((q for q in item.snapshot["questions"] if q["id"] == body.question_id), None)
    if question is None:
        raise HTTPException(404, "Questão não encontrada nesta tentativa.")
    entry = session.scalar(select(m.Answer).where(m.Answer.attempt_id == item.id, m.Answer.question_id == body.question_id))
    if entry is None:
        entry = m.Answer(attempt_id=item.id, question_id=body.question_id)
        session.add(entry)
    elif item.snapshot["immediate"]:
        raise HTTPException(409, "A resposta já recebeu correção imediata.")
    entry.body = body.body
    entry.correct = normalized(body.body) == normalized(question["expected"]) if question["kind"] in OBJECTIVE else None
    session.commit()
    return attempt_payload(session, item)


@router.post("/attempts/{attempt_id}/finish")
def finish(attempt_id: int, session=Depends(db)):
    take_write_lock(session)
    item = get(session, m.Attempt, attempt_id)
    if not item.finished:
        finalize(session, item, datetime.now(timezone.utc))
    return attempt_payload(session, item)


class ManualGrade(BaseModel):
    correct: bool


@router.patch("/attempts/{attempt_id}/answers/{answer_id}")
def adjust(attempt_id: int, answer_id: int, body: ManualGrade, session=Depends(db)):
    take_write_lock(session)
    item = get(session, m.Attempt, attempt_id)
    reply = get(session, m.Answer, answer_id)
    if not item.finished or reply.attempt_id != item.id:
        raise HTTPException(409, "Finalize a tentativa antes de ajustar a correção.")
    reply.correct = body.correct
    graded = [a.correct for a in current_answers(session, item) if a.correct is not None]
    item.score = sum(graded) / len(graded)
    session.commit()
    return attempt_payload(session, item)
