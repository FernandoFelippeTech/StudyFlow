import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import academic, ai, documents, errors, exams, jobs, learning, metrics, operations, planning
from .db import ROOT, connect, migrate, storage_path

logger = logging.getLogger(__name__)


async def backup_service(app):
    while True:
        try:
            async with app.state.maintenance:
                await asyncio.to_thread(operations.automatic_backup, app.state.root)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.error("O backup automático falhou.")
        await asyncio.sleep(3600)


def make_app(root: Path | None = None):
    path = root or storage_path()

    @asynccontextmanager
    async def lifespan(app):
        app.state.root = path
        engine, app.state.sessions = connect(path)
        try:
            migrate(engine)
            jobs.recover(app.state.sessions)
            app.state.maintenance = asyncio.Lock()
            app.state.job_event = asyncio.Event()
            loop = asyncio.get_running_loop()
            app.state.wake_jobs = lambda: loop.call_soon_threadsafe(app.state.job_event.set)
            tasks = [asyncio.create_task(jobs.worker(app))]
            if root is None:
                tasks.append(asyncio.create_task(backup_service(app)))
            try:
                yield
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        finally:
            engine.dispose()

    app = FastAPI(title="StudyFlow", version="0.1.0", lifespan=lifespan, docs_url="/api/docs",
                  openapi_url="/api/openapi.json", redoc_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, error: RequestValidationError):
        return JSONResponse({"detail": [
            {"loc": list(item["loc"]), "msg": "Campo inválido ou ausente.", "type": item["type"]}
            for item in error.errors()
        ]}, status_code=422)

    @app.middleware("http")
    async def local_requests(request: Request, call_next):
        origin = request.headers.get("origin")
        if origin and urlsplit(origin).netloc != request.headers.get("host"):
            if origin not in {"http://localhost:5173", "http://127.0.0.1:5173"} or request.headers.get(
                "host") not in {"127.0.0.1:8765", "localhost:8765"}:
                return JSONResponse({"detail": "Origem não autorizada."}, status_code=403)
        length = request.headers.get("content-length", "")
        if length.isdecimal() and int(length) > (int(os.getenv("STUDYFLOW_MAX_UPLOAD_MB", "30")) + 1) * 1024 * 1024:
            return JSONResponse({"detail": "A solicitação excede o limite de tamanho."}, status_code=413)
        if request.url.path.startswith("/api/") and request.url.path != "/api/health":
            async with request.app.state.maintenance:
                response = await call_next(request)
        else:
            response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/api/health")
    def health():
        return {"status": "ok", "app": "StudyFlow"}

    for router in (academic.router, documents.router, learning.router, exams.router, errors.router, jobs.router,
                   planning.router, metrics.router, ai.router, operations.router):
        app.include_router(router, prefix="/api")

    dist = ROOT / "frontend" / "dist"
    if (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{route:path}", include_in_schema=False)
    def ui(route: str):
        if route == "api" or route.startswith("api/"):
            return JSONResponse({"detail": "Rota não encontrada."}, status_code=404)
        index = dist / "index.html"
        if not index.is_file():
            return JSONResponse({"detail": "Compile a interface com setup.ps1."}, status_code=503)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app


app = make_app()
