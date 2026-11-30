from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import mapped_column

from .db import Base


def now():
    return datetime.now(timezone.utc).isoformat()


class Record:
    id = mapped_column(Integer, primary_key=True)
    created = mapped_column(String, default=now, nullable=False)


class Named(Record):
    name = mapped_column(String(180), nullable=False)
    description = mapped_column(Text, default="", nullable=False)
    tags = mapped_column(JSON, default=list, nullable=False)
    position = mapped_column(Integer, default=0, nullable=False)
    archived = mapped_column(Boolean, default=False, nullable=False)
    deleted = mapped_column(Boolean, default=False, nullable=False)


class Course(Named, Base):
    __tablename__ = "courses"
    modality = mapped_column(String, default="Graduação", nullable=False)


class Semester(Named, Base):
    __tablename__ = "semesters"
    course_id = mapped_column(ForeignKey("courses.id"), index=True, nullable=False)
    start = mapped_column(String)
    end = mapped_column(String)


DEFAULT_SUBJECT_COLOR = "#1EF170"


class Subject(Named, Base):
    __tablename__ = "subjects"
    course_id = mapped_column(ForeignKey("courses.id"), index=True, nullable=False)
    semester_id = mapped_column(ForeignKey("semesters.id"), index=True)
    color = mapped_column(String, default=DEFAULT_SUBJECT_COLOR, nullable=False)
    icon = mapped_column(String, default="book", nullable=False)
    priority = mapped_column(Integer, default=1, nullable=False)


class Topic(Named, Base):
    __tablename__ = "topics"
    subject_id = mapped_column(ForeignKey("subjects.id"), index=True, nullable=False)
    parent_id = mapped_column(ForeignKey("topics.id"), index=True)


class Material(Record, Base):
    __tablename__ = "materials"
    name = mapped_column(String, nullable=False)
    ext = mapped_column(String, nullable=False)
    digest = mapped_column(String(64), unique=True, nullable=False)
    size = mapped_column(Integer, nullable=False)
    subject_id = mapped_column(ForeignKey("subjects.id"), index=True)
    status = mapped_column(String, default="pending", nullable=False)
    deleted = mapped_column(Boolean, default=False, nullable=False)


class MaterialTopic(Base):
    __tablename__ = "material_topics"
    material_id = mapped_column(ForeignKey("materials.id"), primary_key=True)
    topic_id = mapped_column(ForeignKey("topics.id"), primary_key=True)


class Segment(Record, Base):
    __tablename__ = "segments"
    material_id = mapped_column(ForeignKey("materials.id"), index=True, nullable=False)
    locator = mapped_column(String, nullable=False)
    page = mapped_column(Integer)
    text = mapped_column(Text, nullable=False)


class Job(Record, Base):
    __tablename__ = "jobs"
    kind = mapped_column(String, nullable=False)
    material_id = mapped_column(ForeignKey("materials.id"), index=True)
    status = mapped_column(String, default="pending", index=True, nullable=False)
    payload = mapped_column(JSON, default=dict, nullable=False)
    error = mapped_column(Text)


class Card(Record, Base):
    __tablename__ = "cards"
    front = mapped_column(Text, nullable=False)
    back = mapped_column(Text, nullable=False)
    fingerprint = mapped_column(String(64), index=True, nullable=False)
    kind = mapped_column(String, default="pergunta", nullable=False)
    difficulty = mapped_column(String, default="média", nullable=False)
    tags = mapped_column(JSON, default=list, nullable=False)
    subject_id = mapped_column(ForeignKey("subjects.id"), index=True)
    topic_id = mapped_column(ForeignKey("topics.id"), index=True)
    source_id = mapped_column(ForeignKey("segments.id"))
    archived = mapped_column(Boolean, default=False, nullable=False)
    deleted = mapped_column(Boolean, default=False, nullable=False)
    due = mapped_column(String, default=now, index=True, nullable=False)
    schedule = mapped_column(JSON, nullable=False)


class Review(Record, Base):
    __tablename__ = "reviews"
    card_id = mapped_column(ForeignKey("cards.id"), index=True, nullable=False)
    rating = mapped_column(Integer, nullable=False)
    scheduled = mapped_column(Boolean, nullable=False)
    previous = mapped_column(JSON, nullable=False)
    result = mapped_column(JSON, nullable=False)


class Note(Named, Base):
    __tablename__ = "notes"
    body = mapped_column(Text, default="", nullable=False)
    subject_id = mapped_column(ForeignKey("subjects.id"), index=True)
    topic_id = mapped_column(ForeignKey("topics.id"), index=True)
    material_id = mapped_column(ForeignKey("materials.id"))
    card_id = mapped_column(ForeignKey("cards.id"))
    kind = mapped_column(String, default="nota", nullable=False)
    source_id = mapped_column(ForeignKey("segments.id"))


class NoteVersion(Record, Base):
    __tablename__ = "note_versions"
    note_id = mapped_column(ForeignKey("notes.id"), index=True, nullable=False)
    body = mapped_column(Text, nullable=False)


class Draft(Record, Base):
    __tablename__ = "drafts"
    job_id = mapped_column(ForeignKey("jobs.id"), index=True, nullable=False)
    kind = mapped_column(String, nullable=False)
    status = mapped_column(String, default="pending", nullable=False)
    content = mapped_column(JSON, nullable=False)
    source_id = mapped_column(ForeignKey("segments.id"))


class Setting(Base):
    __tablename__ = "settings"
    key = mapped_column(String, primary_key=True)
    value = mapped_column(JSON, nullable=False)


class Usage(Record, Base):
    __tablename__ = "ai_usage"
    provider = mapped_column(String, nullable=False)
    model = mapped_column(String, nullable=False)
    status = mapped_column(String, nullable=False)
    metrics = mapped_column(JSON, default=dict, nullable=False)
    prompt_version = mapped_column(String, nullable=False)


class Conversation(Named, Base):
    __tablename__ = "conversations"
    mode = mapped_column(String, nullable=False)
    pedagogy = mapped_column(String, nullable=False, default="professor", server_default="professor")
    course_id = mapped_column(ForeignKey("courses.id"))
    subject_id = mapped_column(ForeignKey("subjects.id"))
    topic_id = mapped_column(ForeignKey("topics.id"))


class Message(Record, Base):
    __tablename__ = "messages"
    conversation_id = mapped_column(ForeignKey("conversations.id"), index=True, nullable=False)
    role = mapped_column(String, nullable=False)
    body = mapped_column(Text, nullable=False)
    sources = mapped_column(JSON, default=list, nullable=False)


class Exam(Named, Base):
    __tablename__ = "exams"
    subject_id = mapped_column(ForeignKey("subjects.id"), index=True)
    topic_id = mapped_column(ForeignKey("topics.id"))
    randomize = mapped_column(Boolean, default=False, nullable=False)
    minutes = mapped_column(Integer)
    immediate = mapped_column(Boolean, default=False, nullable=False)


class Question(Record, Base):
    __tablename__ = "questions"
    exam_id = mapped_column(ForeignKey("exams.id"), index=True, nullable=False)
    prompt = mapped_column(Text, nullable=False)
    expected = mapped_column(Text, nullable=False)
    explanation = mapped_column(Text, default="", nullable=False)
    kind = mapped_column(String, nullable=False)
    difficulty = mapped_column(String, default="média", nullable=False)
    options = mapped_column(JSON, default=list, nullable=False)
    source_id = mapped_column(ForeignKey("segments.id"))


class Attempt(Record, Base):
    __tablename__ = "attempts"
    exam_id = mapped_column(ForeignKey("exams.id"), index=True, nullable=False)
    snapshot = mapped_column(JSON, nullable=False)
    finished = mapped_column(String)
    duration = mapped_column(Integer)
    score = mapped_column(Float)


class Answer(Record, Base):
    __tablename__ = "answers"
    __table_args__ = (UniqueConstraint("attempt_id", "question_id"),)
    attempt_id = mapped_column(ForeignKey("attempts.id"), index=True, nullable=False)
    question_id = mapped_column(ForeignKey("questions.id"), nullable=False)
    body = mapped_column(Text, nullable=False)
    correct = mapped_column(Boolean)


class AcademicEvent(Named, Base):
    __tablename__ = "events"
    subject_id = mapped_column(ForeignKey("subjects.id"), index=True)
    day = mapped_column(String, index=True, nullable=False)
    time = mapped_column(String)
    minutes = mapped_column(Integer, default=30, nullable=False)
    kind = mapped_column(String, default="estudo", nullable=False)
    done = mapped_column(Boolean, default=False, nullable=False)
    automatic = mapped_column(Boolean, default=False, nullable=False)


class StudySession(Record, Base):
    __tablename__ = "study_sessions"
    subject_id = mapped_column(ForeignKey("subjects.id"), index=True)
    target = mapped_column(Integer, nullable=False)
    elapsed = mapped_column(Integer, default=0, nullable=False)
    since = mapped_column(String)
    status = mapped_column(String, default="running", nullable=False)
    finished = mapped_column(String)


class ErrorState(Base):
    __tablename__ = "error_states"
    key = mapped_column(String, primary_key=True)
    reviewed = mapped_column(String, nullable=False)
