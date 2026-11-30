import hashlib
import os
import re
import shutil
import subprocess
from io import BytesIO
from pathlib import Path
from typing import Annotated, Literal
from zipfile import ZipFile

from docx import Document
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from PIL import Image
from pptx import Presentation
from pydantic import BaseModel, Field
from pypdf import PdfReader
from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError

from . import models as m
from .deps import db, get, row

router = APIRouter()
TEXT = {".txt", ".md", ".csv", ".json", ".py", ".js", ".ts", ".tsx", ".jsx", ".java", ".c", ".cpp",
        ".cs", ".sql", ".html", ".css", ".go", ".rs", ".rb", ".xml", ".yaml", ".yml", ".sh", ".ps1"}
IMAGES = {".png", ".jpg", ".jpeg", ".webp", ".tiff", ".bmp"}
FORMATS = TEXT | IMAGES | {".pdf", ".docx", ".pptx"}


def original(root, item):
    return root / "documents" / (item.digest + item.ext)


AutoProvider = Literal["openai", "gemini"]
CardCount = Annotated[int, Field(ge=1, le=20)]


def store(root, session, filename, content, subject_id, auto_provider=None, card_count=5):
    filename = re.split(r"[/\\]", filename)[-1].strip()
    ext = Path(filename).suffix.lower()
    if ext not in FORMATS:
        raise HTTPException(415, "Formato de arquivo incompatível.")
    if not content:
        raise HTTPException(422, "O arquivo está vazio.")
    if (ext == ".pdf" and not content.startswith(b"%PDF-")) or (
        ext in {".docx", ".pptx"} and not content.startswith(b"PK")
    ):
        raise HTTPException(422, "O conteúdo não corresponde ao formato declarado.")
    if subject_id is not None:
        get(session, m.Subject, subject_id)
    generation = None
    if auto_provider:
        from .ai import import_generation

        generation = import_generation(session, auto_provider, subject_id, card_count)
    item = m.Material(name=filename[:250], ext=ext, size=len(content), subject_id=subject_id,
                      digest=hashlib.sha256(content).hexdigest())
    session.add(item)
    try:
        session.flush()
    except IntegrityError as exc:
        raise HTTPException(409, "Este conteúdo já está na biblioteca, incluindo a lixeira.") from exc
    target = original(root, item)
    target.parent.mkdir(exist_ok=True)
    try:
        target.write_bytes(content)
        session.add(m.Job(kind="extract", material_id=item.id))
        if generation is not None:
            session.flush()
            session.add(m.Job(kind="ai_generate", material_id=item.id, payload={
                **generation, "material_id": item.id, "material_digest": item.digest,
            }))
        session.commit()
    except Exception:
        target.unlink(missing_ok=True)
        raise
    return row(item)


@router.post("/materials", status_code=201)
def upload(request: Request, file: UploadFile = File(), subject_id: int | None = Form(None),
           auto_provider: AutoProvider | None = Form(None), card_count: int = Form(5, ge=1, le=20),
           session=Depends(db)):
    limit = int(os.getenv("STUDYFLOW_MAX_UPLOAD_MB", "30")) * 1024 * 1024
    content = file.file.read(limit + 1)
    if len(content) > limit:
        raise HTTPException(413, "O arquivo excede o limite de importação.")
    return store(request.app.state.root, session, file.filename or "", content, subject_id, auto_provider, card_count)


class Manual(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    body: str = Field(min_length=1, max_length=300000)
    subject_id: int | None = None
    auto_provider: AutoProvider | None = None
    card_count: CardCount = 5


@router.post("/materials/text", status_code=201)
def manual(body: Manual, request: Request, session=Depends(db)):
    return store(request.app.state.root, session, body.name + ".txt", body.body.encode(),
                 body.subject_id, body.auto_provider, body.card_count)


@router.get("/materials")
def materials(trash: bool = False, session=Depends(db)):
    assignments = {}
    for link in session.scalars(select(m.MaterialTopic)):
        assignments.setdefault(link.material_id, []).append(link.topic_id)
    query = select(m.Material).where(m.Material.deleted == trash).order_by(m.Material.id.desc())
    return [{**row(item), "topic_ids": assignments.get(item.id, [])} for item in session.scalars(query)]

class Classification(BaseModel):
    subject_id: int | None = None
    topic_ids: list[int] = Field(default_factory=list, max_length=50)


@router.patch("/materials/{material_id}")
def classify(material_id: int, body: Classification, session=Depends(db)):
    item = get(session, m.Material, material_id)
    if body.subject_id is not None:
        get(session, m.Subject, body.subject_id)
    for topic_id in set(body.topic_ids):
        topic = get(session, m.Topic, topic_id)
        if topic.subject_id != body.subject_id:
            raise HTTPException(422, "Selecione tópicos da disciplina escolhida.")
    item.subject_id = body.subject_id
    session.execute(delete(m.MaterialTopic).where(m.MaterialTopic.material_id == material_id))
    session.add_all([m.MaterialTopic(material_id=material_id, topic_id=i) for i in set(body.topic_ids)])
    session.commit()
    return {**row(item), "topic_ids": sorted(set(body.topic_ids))}


@router.delete("/materials/{material_id}")
@router.post("/materials/{material_id}/restore")
def toggle_trash(material_id: int, request: Request, session=Depends(db)):
    item = get(session, m.Material, material_id, include_deleted=True)
    item.deleted = request.method == "DELETE"
    session.commit()
    return row(item)


@router.get("/materials/{material_id}/segments")
def segments(material_id: int, session=Depends(db)):
    get(session, m.Material, material_id)
    return [row(part) for part in session.scalars(select(m.Segment).where(m.Segment.material_id == material_id)
                                                .order_by(m.Segment.id))]


@router.get("/segments/{segment_id}")
def segment(segment_id: int, session=Depends(db)):
    part = get(session, m.Segment, segment_id)
    item = get(session, m.Material, part.material_id, include_deleted=True)
    return {**row(part), "material": item.name, "deleted": item.deleted}


@router.get("/materials/{material_id}/original")
def download(material_id: int, request: Request, session=Depends(db)):
    item = get(session, m.Material, material_id)
    safe_type = {".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                 ".webp": "image/webp"}.get(item.ext)
    return FileResponse(original(request.app.state.root, item), media_type=safe_type or "application/octet-stream",
                        filename=item.name, content_disposition_type="inline" if safe_type else "attachment",
                        headers={"X-Content-Type-Options": "nosniff"})


def ocr(content):
    executable = shutil.which("tesseract")
    if not executable:
        return ""
    try:
        result = subprocess.run([executable, "stdin", "stdout", "-l", os.getenv("STUDYFLOW_OCR_LANG", "por+eng")],
                                input=content, capture_output=True, timeout=60, check=True)
        return result.stdout.decode("utf-8")
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return ""


def ocr_pdf(path, sections):
    if not shutil.which("tesseract") or all(content.strip() for _, _, content in sections):
        return sections
    try:
        import pypdfium2
    except ImportError:
        return sections
    with pypdfium2.PdfDocument(str(path)) as document:
        for index, (locator, page, content) in enumerate(sections):
            if content.strip():
                continue
            try:
                surface = document[index]
                try:
                    width, height = surface.get_size()
                    bitmap = surface.render(scale=min(2.5, 2500 / max(width, height)))
                    try:
                        buffer = BytesIO()
                        bitmap.to_pil().save(buffer, "PNG")
                        sections[index] = (locator, page, ocr(buffer.getvalue()))
                    finally:
                        bitmap.close()
                finally:
                    surface.close()
            except (OSError, ValueError, pypdfium2.PdfiumError):
                continue
    return sections


def extract(path, ext):
    if ext in TEXT:
        document = path.read_text(encoding="utf-8-sig")
        lines = document.splitlines(keepends=True)
        return [(f"Linhas {i + 1}–{min(i + 40, len(lines))}", None, "".join(lines[i:i + 40]))
                for i in range(0, len(lines), 40)]
    if ext == ".pdf":
        reader = PdfReader(path)
        if len(reader.pages) > 1200:
            raise ValueError("PDF excede o limite de páginas.")
        sections = []
        for i, page in enumerate(reader.pages, 1):
            try:
                content = page.extract_text() or ""
            except Exception:
                content = ""
            sections.append((f"Página {i}", i, content))
        return ocr_pdf(path, sections)
    if ext in IMAGES:
        content = path.read_bytes()
        with Image.open(BytesIO(content)) as image:
            image.verify()
        return [("Imagem", None, ocr(content))]
    with ZipFile(path) as archive:
        if sum(entry.file_size for entry in archive.infolist()) > 120 * 1024 * 1024:
            raise ValueError("Documento compactado excede o limite de processamento.")
    if ext == ".docx":
        document = Document(path)
        paragraphs = [(f"Parágrafo {i}", None, p.text) for i, p in enumerate(document.paragraphs, 1) if p.text.strip()]
        tables = [(f"Tabela {i}", None, "\n".join(" | ".join(c.text for c in r.cells) for r in t.rows))
                  for i, t in enumerate(document.tables, 1)]
        return paragraphs + tables
    return [(f"Slide {i}", i, "\n".join(shape.text for shape in slide.shapes if shape.has_text_frame))
            for i, slide in enumerate(Presentation(path).slides, 1)]


def process(root, session, job):
    item = get(session, m.Material, job.material_id, include_deleted=True)
    sections = extract(original(root, item), item.ext)
    nonempty = 0
    for locator, page, content in sections:
        content = content.strip()
        if not content:
            continue
        nonempty += 1
        for offset in range(0, len(content), 2400):
            part = m.Segment(material_id=item.id, locator=locator, page=page, text=content[offset:offset + 2400])
            session.add(part)
            session.flush()
            session.execute(text("INSERT INTO segment_search(rowid, content) VALUES (:id, :text)"),
                            {"id": part.id, "text": part.text})
    item.status = "extracted" if nonempty and nonempty == len(sections) else "partial" if nonempty else "empty"


def search_parts(session, query, limit=12, material_id=None, subject_id=None, topic_id=None, course_id=None,
                 start_page=None, end_page=None, prefer_match=False):
    terms = re.findall(r"[^\W_]+", query, re.UNICODE)[:24]
    match = " OR ".join(f'"{term}"' for term in terms)
    base = select(m.Segment).join(m.Material).where(m.Material.deleted.is_(False))
    if material_id:
        base = base.where(m.Material.id == material_id)
    if subject_id:
        base = base.where(m.Material.subject_id == subject_id)
    if topic_id:
        base = base.join(m.MaterialTopic, m.MaterialTopic.material_id == m.Material.id)
        base = base.where(m.MaterialTopic.topic_id == topic_id)
    if course_id:
        base = base.join(m.Subject).where(m.Subject.course_id == course_id, m.Subject.deleted.is_(False))
    if start_page is not None:
        base = base.where(m.Segment.page >= start_page)
    if end_page is not None:
        base = base.where(m.Segment.page <= end_page)
    if match:
        found = session.execute(text("SELECT rowid FROM segment_search WHERE segment_search MATCH :match "
                                     "ORDER BY rank LIMIT 400"), {"match": match})
        ids = [result[0] for result in found]
        parts = {part.id: part for part in session.scalars(base.where(m.Segment.id.in_(ids)))}
        ranked = [parts[part_id] for part_id in ids if part_id in parts][:limit]
        if ranked or prefer_match:
            return ranked
    return list(session.scalars(base.order_by(m.Segment.id).limit(limit)))


@router.get("/search")
def search(q: str = "", session=Depends(db)):
    q = q.strip()[:180]
    if not q:
        return []
    results = []
    for model, kind in ((m.Subject, "disciplina"), (m.Note, "anotação"), (m.Material, "material")):
        match = model.name.icontains(q, autoescape=True)
        if model is m.Note:
            match |= model.body.icontains(q, autoescape=True)
        candidates = select(model).where(match, model.deleted.is_(False))
        if hasattr(model, "archived"):
            candidates = candidates.where(model.archived.is_(False))
        for item in session.scalars(candidates.limit(12)):
            results.append({"id": item.id, "name": item.name, "kind": kind})
    for part in search_parts(session, q, prefer_match=True):
        item = session.get(m.Material, part.material_id)
        results.append({"id": item.id, "name": item.name, "kind": "trecho", "locator": part.locator,
                        "page": part.page, "segment_id": part.id, "excerpt": part.text[:300]})
    return results
