from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError, create_model
from sqlalchemy import inspect, select

from . import models as m
from .deps import db, get, row

router = APIRouter()
Name = Field(min_length=1, max_length=180)


class NamedInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    name: str = Name
    description: str = Field(default="", max_length=20000)
    tags: list[str] = Field(default_factory=list, max_length=50)
    position: int = 0
    archived: bool = False
    deleted: bool = False


class CourseInput(NamedInput):
    modality: str = "Graduação"


class SemesterInput(NamedInput):
    course_id: int
    start: date | None = None
    end: date | None = None


class SubjectInput(NamedInput):
    course_id: int
    semester_id: int | None = None
    color: str = Field(default=m.DEFAULT_SUBJECT_COLOR, pattern=r"^#[0-9a-fA-F]{6}$")
    icon: str = "book"
    priority: int = Field(default=1, ge=1, le=5)


class TopicInput(NamedInput):
    subject_id: int
    parent_id: int | None = None


class NoteInput(NamedInput):
    body: str = Field(default="", max_length=300000)
    subject_id: int | None = None
    topic_id: int | None = None
    material_id: int | None = None
    card_id: int | None = None
    kind: Literal["nota", "resumo"] = "nota"


def validate(session, model, data, item=None):
    for key, entity in (("course_id", m.Course), ("semester_id", m.Semester), ("subject_id", m.Subject),
                        ("topic_id", m.Topic), ("material_id", m.Material), ("card_id", m.Card)):
        if data.get(key) is not None:
            get(session, entity, data[key])
    if model is m.Semester and data["start"] and data["end"] and data["start"] > data["end"]:
        raise HTTPException(422, "O término deve ser posterior ao início.")
    if model is m.Subject and data["semester_id"]:
        if get(session, m.Semester, data["semester_id"]).course_id != data["course_id"]:
            raise HTTPException(422, "O semestre pertence a outro curso.")
    if model is m.Topic:
        parent_id = data["parent_id"]
        while parent_id:
            parent = get(session, m.Topic, parent_id)
            if parent is item or parent.subject_id != data["subject_id"]:
                raise HTTPException(422, "O subtópico deve pertencer à mesma disciplina e não pode formar um ciclo.")
            parent_id = parent.parent_id
    if model is m.Note and data["subject_id"] and data["topic_id"]:
        if get(session, m.Topic, data["topic_id"]).subject_id != data["subject_id"]:
            raise HTTPException(422, "O tópico pertence a outra disciplina.")


def register(path, model, schema):
    patch_schema = create_model(
        schema.__name__ + "Patch",
        __base__=schema,
        **{name: (field.annotation, None) for name, field in schema.model_fields.items()},
    )

    def index(state: Literal["active", "archived", "trash"] = "active", q: str = "", session=Depends(db)):
        query = select(model).where(model.deleted == (state == "trash"))
        if state != "trash":
            query = query.where(model.archived == (state == "archived"))
        if q.strip():
            query = query.where(model.name.icontains(q.strip(), autoescape=True))
        return [row(item) for item in session.scalars(query.order_by(model.position, model.id))]

    def create(body: schema, session=Depends(db)):
        values = body.model_dump(mode="json")
        validate(session, model, values)
        item = model(**values)
        session.add(item)
        session.commit()
        return row(item)

    def update(item_id: int, body: patch_schema, session=Depends(db)):
        item = get(session, model, item_id, include_deleted=True)
        editable = {col.key for col in inspect(model).columns} & set(schema.model_fields)
        values = {key: getattr(item, key) for key in editable}
        values.update(body.model_dump(mode="json", exclude_unset=True))
        try:
            values = schema.model_validate(values).model_dump(mode="json")
        except ValidationError as exc:
            raise HTTPException(422, "Confira os dados informados.") from exc
        validate(session, model, values, item)
        if model is m.Note and item.body != values["body"]:
            session.add(m.NoteVersion(note_id=item.id, body=item.body))
        for key, value in values.items():
            setattr(item, key, value)
        session.commit()
        return row(item)

    def trash(item_id: int, session=Depends(db)):
        item = get(session, model, item_id)
        item.deleted = True
        session.commit()
        return row(item)

    router.add_api_route(path, index, methods=["GET"], name=f"list_{model.__tablename__}")
    router.add_api_route(path, create, methods=["POST"], name=f"create_{model.__tablename__}", status_code=201)
    router.add_api_route(path + "/{item_id}", update, methods=["PATCH"], name=f"update_{model.__tablename__}")
    router.add_api_route(path + "/{item_id}", trash, methods=["DELETE"], name=f"trash_{model.__tablename__}")


register("/courses", m.Course, CourseInput)
register("/semesters", m.Semester, SemesterInput)
register("/subjects", m.Subject, SubjectInput)
register("/topics", m.Topic, TopicInput)
register("/notes", m.Note, NoteInput)


@router.get("/notes/{note_id}/versions")
def versions(note_id: int, session=Depends(db)):
    get(session, m.Note, note_id)
    return [row(item) for item in session.scalars(
        select(m.NoteVersion).where(m.NoteVersion.note_id == note_id).order_by(m.NoteVersion.id.desc())
    )]
