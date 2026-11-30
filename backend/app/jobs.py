import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select, update

from . import documents, models as m
from .deps import db, get, row

router = APIRouter()
logger = logging.getLogger(__name__)


def recover(factory):
    with factory() as session:
        for job in session.scalars(select(m.Job).where(m.Job.status == "running")):
            if job.kind == "extract":
                job.status = "pending"
            else:
                job.status = "failed"
                job.error = "A geração foi interrompida. Solicite uma nova geração se necessário."
        session.commit()


def process_one(root, factory):
    with factory() as session:
        job = session.scalar(select(m.Job).where(m.Job.status == "pending").order_by(m.Job.id).limit(1))
        if job is None:
            return False
        job_id = job.id
        claim = session.execute(update(m.Job).where(m.Job.id == job_id, m.Job.status == "pending")
                                .values(status="running"))
        session.commit()
        if claim.rowcount != 1:
            return True
        job = session.get(m.Job, job_id)
        try:
            if job.kind == "extract":
                documents.process(root, session, job)
            elif job.kind == "ai_generate":
                from .ai import run_generation

                run_generation(session, job)
            else:
                raise ValueError("Tipo de tarefa desconhecido.")
            job.status = "done"
            session.commit()
        except Exception as exc:
            session.rollback()
            job = session.get(m.Job, job_id)
            job.status = "failed"
            job.error = str(exc.detail) if isinstance(exc, HTTPException) else (
                "Falha no processamento. Verifique o formato e a integridade do material."
            )
            if job.kind == "extract":
                item = session.get(m.Material, job.material_id)
                item.status = "failed"
            if job.kind == "ai_generate" and job.payload.get("connection"):
                from .ai import record_usage

                record_usage(session, job.payload["connection"], "error", job.payload["kind"])
            logger.info("Tarefa %s falhou (%s)", job_id, type(exc).__name__)
            session.commit()
        return True


async def worker(app):
    while True:
        try:
            async with app.state.maintenance:
                pending = await asyncio.to_thread(process_one, app.state.root, app.state.sessions)
            if pending:
                continue
            try:
                await asyncio.wait_for(app.state.job_event.wait(), timeout=0.6)
            except TimeoutError:
                pass
            app.state.job_event.clear()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.error("Falha no serviço de processamento.")
            await asyncio.sleep(2)


@router.get("/jobs")
def jobs(session=Depends(db)):
    return [{**row(job, omit=("payload",)), "exam_title": job.payload.get("exam_title"),
             "exam_id": job.payload.get("exam_id") if job.payload.get("exam_title") else None}
            for job in session.scalars(select(m.Job).order_by(m.Job.id.desc()).limit(200))]


@router.post("/jobs/{job_id}/cancel")
def cancel(job_id: int, session=Depends(db)):
    job = get(session, m.Job, job_id)
    if job.status != "pending":
        raise HTTPException(409, "Somente tarefas pendentes podem ser canceladas.")
    job.status = "cancelled"
    if job.kind == "extract":
        session.get(m.Material, job.material_id).status = "cancelled"
    session.commit()
    return row(job, omit=("payload",))


@router.post("/jobs/{job_id}/retry")
def retry(job_id: int, request: Request, session=Depends(db)):
    job = get(session, m.Job, job_id)
    if job.kind != "extract" or job.status not in {"failed", "cancelled"}:
        raise HTTPException(409, "Somente extrações canceladas ou com falha podem ser retomadas aqui.")
    job.status = "pending"
    job.error = None
    session.get(m.Material, job.material_id).status = "pending"
    session.commit()
    return row(job, omit=("payload",))
