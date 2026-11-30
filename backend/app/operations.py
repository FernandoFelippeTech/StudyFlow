import csv
import hashlib
import json
import logging
import os
import re
import shutil
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from html import escape
from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal
from uuid import uuid4
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
from sqlalchemy import select

from . import models as m
from .db import Base
from .deps import db, get
from .learning import LOCAL
from .metrics import stats_data

router = APIRouter()
DATABASE = "studyflow.sqlite3"
BACKUP_NAME = re.compile(r"studyflow-(manual|automatic|pre-restore)-(\d{8}T\d{12}Z)-[a-f0-9]{8}\.zip")
ORIGINAL_NAME = re.compile(r"[a-f0-9]{64}\.[a-z0-9]{1,10}")
RETENTION = {"manual": 10, "automatic": 7, "pre-restore": 5}
AI_SETTINGS = {"ai_config", "ai_openai_host", "ai_openai_models"}
PRIVATE_SETTING = re.compile(r"(?:password|senha|secret|token|credential|credencial|api[_-]?key)", re.I)
logger = logging.getLogger(__name__)


def backup_directory(root):
    configured = os.getenv("STUDYFLOW_BACKUP_DIR")
    return (root / configured).resolve() if configured else root / "backups"


def retention_count(kind):
    key = "STUDYFLOW_BACKUP_KEEP_" + kind.upper().replace("-", "_")
    value = os.getenv(key, str(RETENTION[kind]))
    if not value.isascii() or not value.isdecimal() or len(value) > 4 or not int(value):
        raise ValueError(f"{key} deve ser um número inteiro de 1 a 9999.")
    return int(value)


def private_setting(key):
    return key in AI_SETTINGS or PRIVATE_SETTING.search(key) is not None


def file_digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def open_db(path, mode="ro"):
    return closing(sqlite3.connect(f"{path.as_uri()}?mode={mode}", uri=True, timeout=5))


def original_entries(connection):
    result = {}
    for digest, ext, size in connection.execute("SELECT digest, ext, size FROM materials"):
        name = f"{digest}{ext}"
        if not ORIGINAL_NAME.fullmatch(name) or size < 1:
            raise ValueError("O catálogo contém um original inválido.")
        result[name] = size
    return result


def db_revision(connection):
    exists = connection.execute("SELECT 1 FROM sqlite_schema WHERE name='alembic_version'").fetchone()
    return connection.execute("SELECT version_num FROM alembic_version ORDER BY version_num").fetchall() if exists else []


def db_schema(connection):
    return connection.execute("SELECT type, name, sql FROM sqlite_schema ORDER BY type, name").fetchall()


def snapshot(root, target):
    with open_db(root / DATABASE) as source, open_db(target, "rwc") as copy:
        source.backup(copy)
        copy.execute("PRAGMA journal_mode=DELETE")
        keys = copy.execute("SELECT key FROM settings").fetchall()
        copy.executemany("DELETE FROM settings WHERE key = ?", [item for item in keys if private_setting(item[0])])
        copy.execute("UPDATE jobs SET status = 'cancelled', error = ? "
                     "WHERE kind = 'ai_generate' AND status IN ('pending', 'running')",
                     ("Solicite uma nova geração após restaurar o backup.",))
        copy.execute("UPDATE jobs SET status = 'pending' WHERE kind = 'extract' AND status = 'running'")
        copy.commit()
        copy.execute("VACUUM")
        if copy.execute("PRAGMA integrity_check").fetchone() != ("ok",):
            raise ValueError("O banco de dados não passou na verificação de integridade.")
        return original_entries(copy)


def list_backups(root):
    result = []
    for path in backup_directory(root).glob("*.zip"):
        match = BACKUP_NAME.fullmatch(path.name)
        if not match or path.is_symlink() or not path.is_file():
            continue
        try:
            timestamp = datetime.strptime(match[2], "%Y%m%dT%H%M%S%fZ").replace(tzinfo=timezone.utc)
            result.append(dict(name=path.name, created=timestamp.isoformat(), size=path.stat().st_size, kind=match[1]))
        except (FileNotFoundError, ValueError):
            continue
    return sorted(result, key=lambda entry: entry["created"], reverse=True)


def make_backup(root, kind="manual", preserve=None):
    count = retention_count(kind)
    directory = backup_directory(root)
    directory.mkdir(parents=True, exist_ok=True)
    created = datetime.now(timezone.utc)
    timestamp = created.strftime("%Y%m%dT%H%M%S%fZ")
    name = f"studyflow-{kind}-{timestamp}-{uuid4().hex[:8]}.zip"
    target = directory / name
    with TemporaryDirectory(dir=directory) as temporary:
        workspace = Path(temporary)
        database = workspace / DATABASE
        materials = snapshot(root, database)
        files = {DATABASE: file_digest(database)}
        with ZipFile(workspace / name, "w", compression=ZIP_DEFLATED) as archive:
            archive.write(database, DATABASE)
            for filename, size in sorted(materials.items()):
                original = root / "documents" / filename
                if original.is_symlink() or not original.is_file() or original.stat().st_size != size:
                    raise ValueError("Um arquivo original está ausente ou tem tamanho inesperado.")
                entry = f"documents/{filename}"
                checksum = file_digest(original)
                if checksum != filename.split(".")[0]:
                    raise ValueError("Um arquivo original não passou na verificação de integridade.")
                archive.write(original, entry)
                files[entry] = checksum
            archive.writestr("manifest.json", json.dumps({"version": 1, "created": created.isoformat(), "files": files}))
        (workspace / name).replace(target)
    by_kind = [entry for entry in list_backups(root) if entry["kind"] == kind]
    for old in by_kind[count:]:
        if old["name"] != preserve:
            try:
                (directory / old["name"]).unlink(missing_ok=True)
            except OSError:
                logger.warning("Não foi possível remover um backup antigo.")
    return dict(name=name, created=created.isoformat(), size=target.stat().st_size, kind=kind)


def automatic_backup(root):
    today = datetime.now(LOCAL).date()
    if any(item["kind"] == "automatic" and datetime.fromisoformat(item["created"]).astimezone(LOCAL).date() == today
           for item in list_backups(root)):
        return None
    return make_backup(root, "automatic")


def backup_path(root, name):
    path = backup_directory(root) / name
    if not BACKUP_NAME.fullmatch(name) or path.is_symlink() or not path.is_file():
        raise HTTPException(404, "Backup não encontrado.")
    return path


def unpack_backup(path, workspace, current):
    with ZipFile(path) as archive:
        members = {info.filename: info for info in archive.infolist()}
        if len(members) != len(archive.infolist()) or members["manifest.json"].file_size > 4 * 1024 * 1024:
            raise ValueError("O manifesto do backup é inválido.")
        manifest = json.loads(archive.read("manifest.json"))
        files = manifest["files"]
        if manifest["version"] != 1 or not isinstance(files, dict) or set(members) != {*files, "manifest.json"}:
            raise ValueError("O manifesto não corresponde aos arquivos do backup.")
        database = workspace / DATABASE
        with archive.open(members[DATABASE]) as source, database.open("wb") as destination:
            shutil.copyfileobj(source, destination)
        if file_digest(database) != files[DATABASE]:
            raise ValueError("O banco de dados do backup está corrompido.")
        with open_db(database) as copy, open_db(current) as live:
            if copy.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                raise ValueError("O banco de dados do backup está corrompido.")
            if copy.execute("PRAGMA foreign_key_check").fetchone() is not None:
                raise ValueError("O banco do backup contém referências inválidas.")
            if db_revision(copy) != db_revision(live):
                raise ValueError("O backup pertence a uma versão diferente do StudyFlow.")
            if db_schema(copy) != db_schema(live):
                raise ValueError("O esquema do banco de dados do backup é inválido.")
            if any(private_setting(key) for key, in copy.execute("SELECT key FROM settings")):
                raise ValueError("O backup contém configurações privadas incompatíveis.")
            if copy.execute("SELECT 1 FROM jobs WHERE kind = 'ai_generate' AND status IN ('pending', 'running')").fetchone():
                raise ValueError("O backup contém tarefas externas pendentes.")
            materials = original_entries(copy)
        if set(files) != {DATABASE, *(f"documents/{name}" for name in materials)}:
            raise ValueError("Os arquivos do backup não correspondem ao catálogo.")
        for name, size in materials.items():
            filename = f"documents/{name}"
            if members[filename].file_size != size:
                raise ValueError("Um arquivo original tem tamanho inesperado.")
            target = workspace / name
            with archive.open(members[filename]) as source, target.open("wb") as destination:
                shutil.copyfileobj(source, destination)
            if file_digest(target) != files[filename] or files[filename] != name.split(".")[0]:
                raise ValueError("Um arquivo original do backup está corrompido.")
    return database, materials


class RestoreConfirmation(BaseModel):
    confirmacao: Literal["RESTAURAR"]


@router.get("/backups")
def backups(request: Request):
    return list_backups(request.app.state.root)


@router.post("/backups", status_code=201)
def backup_create(request: Request):
    try:
        return make_backup(request.app.state.root)
    except (ValueError, OSError, sqlite3.Error) as exc:
        raise HTTPException(409, "Não foi possível criar um backup íntegro. Verifique o armazenamento local.") from exc


@router.get("/backups/{name}")
def backup_download(name: str, request: Request):
    return FileResponse(backup_path(request.app.state.root, name), filename=name, media_type="application/zip")


@router.post("/backups/{name}/restore")
def backup_restore(name: str, body: RestoreConfirmation, request: Request):
    root = request.app.state.root
    source = backup_path(root, name)
    try:
        with TemporaryDirectory(dir=root) as temporary:
            workspace = Path(temporary)
            database, materials = unpack_backup(source, workspace, root / DATABASE)
            previous = make_backup(root, "pre-restore", preserve=name)
            documents = root / "documents"
            documents.mkdir(exist_ok=True)
            for filename in materials:
                target = documents / filename
                if target.is_symlink() or not target.is_file() or file_digest(target) != filename.split(".")[0]:
                    (workspace / filename).replace(target)
            with open_db(database) as copy, open_db(root / DATABASE, "rw") as live:
                copy.backup(live)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except (BadZipFile, KeyError, TypeError) as exc:
        raise HTTPException(422, "O arquivo de backup está incompleto ou inválido.") from exc
    except (OSError, sqlite3.Error) as exc:
        raise HTTPException(409, "Não foi possível restaurar o backup. Verifique o armazenamento local.") from exc
    return {"restored": name, "prebackup": previous["name"]}


def download(content, filename, media_type):
    return Response(content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/exports/json")
def export_json(session=Depends(db)):
    data = {}
    for table in Base.metadata.sorted_tables:
        items = session.execute(select(table).order_by(*table.primary_key.columns)).mappings()
        data[table.name] = [dict(item) for item in items if table.name != "settings" or not private_setting(item["key"])]
    return download(json.dumps({"version": 1, "data": data}, ensure_ascii=False), "studyflow.json", "application/json")


@router.get("/exports/csv")
@router.get("/exports/anki")
def export_cards(request: Request, session=Depends(db)):
    anki = request.url.path.endswith("/anki")
    stream = StringIO(newline="")
    writer = csv.writer(stream)
    if anki:
        stream.write("#separator:Comma\n#html:true\n#tags column:3\n")
    else:
        writer.writerow(["Frente", "Verso", "Etiquetas", "Tipo", "Dificuldade", "Próxima revisão"])
    cards = session.scalars(select(m.Card).where(~m.Card.deleted).order_by(m.Card.id))
    for card in cards:
        if anki:
            tags = " ".join(re.sub(r"\s+", "_", tag.strip()) for tag in card.tags)
            writer.writerow([escape(card.front).replace("\n", "<br>"), escape(card.back).replace("\n", "<br>"), tags])
        else:
            fields = [card.front, card.back, ", ".join(card.tags), card.kind, card.difficulty, card.due]
            writer.writerow([f"'{value}" if value.lstrip().startswith(("=", "+", "-", "@")) else value for value in fields])
    payload = stream.getvalue().encode("utf-8" if anki else "utf-8-sig")
    return download(payload, "studyflow-anki.csv" if anki else "studyflow-cartoes.csv", "text/csv")


def pdf_content(kind, item_id, session):
    if kind == "notes":
        notes = [get(session, m.Note, item_id)] if item_id else session.scalars(select(m.Note).where(~m.Note.deleted))
        return [(note.name, note.body.splitlines()) for note in notes]
    if kind == "exams":
        exams = [get(session, m.Exam, item_id)] if item_id else session.scalars(select(m.Exam).where(~m.Exam.deleted))
        sections = []
        for exam in exams:
            questions = session.scalars(select(m.Question).where(m.Question.exam_id == exam.id).order_by(m.Question.id))
            lines = [exam.description]
            for index, question in enumerate(questions, 1):
                lines.extend([f"{index}. {question.prompt}", *(str(option) for option in question.options),
                              f"Resposta esperada: {question.expected}", question.explanation, ""])
            sections.append((exam.name, lines))
        return sections
    metrics = stats_data(session)
    accuracy = metrics["accuracy"]
    accuracy_text = f"{accuracy:.1%}".replace(".", ",") if accuracy is not None else "Sem revisões"
    return [("Visão geral", [
        f"Cartões ativos: {metrics['cards']}",
        f"Revisões: {metrics['reviews']}",
        f"Taxa de acertos: {accuracy_text}",
        f"Minutos estudados: {metrics['minutes']:.1f}".replace(".", ","),
        f"Sequência de estudo: {metrics['streak']} dias",
    ])]


@router.get("/exports/pdf")
def export_pdf(kind: Literal["notes", "exams", "reports"] = "reports", id: int | None = None, session=Depends(db)):
    names = {"notes": "Notas", "exams": "Simulados", "reports": "Relatório de estudos"}
    style = getSampleStyleSheet()
    output = BytesIO()
    document = SimpleDocTemplate(output, title=names[kind], author="StudyFlow")
    parts = [Paragraph(names[kind], style["Title"])]
    for title, lines in pdf_content(kind, id, session):
        parts.append(Paragraph(escape(title), style["Heading2"]))
        for line in lines:
            parts.append(Paragraph(escape(line).replace("\n", "<br/>"), style["BodyText"]) if line else Spacer(1, 8))
    if len(parts) == 1:
        parts.append(Paragraph("Nenhum registro disponível.", style["BodyText"]))
    document.build(parts)
    return download(output.getvalue(), f"studyflow-{kind}.pdf", "application/pdf")
