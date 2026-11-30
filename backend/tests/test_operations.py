import hashlib
from zipfile import ZipFile

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import models as m
from app.db import connect, migrate


@pytest.fixture
def local_app(tmp_path, monkeypatch):
    from app.operations import router

    for suffix in ("DIR", "KEEP_MANUAL", "KEEP_AUTOMATIC", "KEEP_PRE_RESTORE"):
        monkeypatch.delenv(f"STUDYFLOW_BACKUP_{suffix}", raising=False)
    app = FastAPI()
    engine, sessions = connect(tmp_path)
    migrate(engine)
    app.state.root = tmp_path
    app.state.sessions = sessions
    app.include_router(router, prefix="/api")
    with TestClient(app) as client:
        yield client, sessions, tmp_path
    engine.dispose()


def test_backup_reads_wal_and_restores_original_with_prebackup(local_app):
    client, sessions, root = local_app
    content = b"Documento em armazenamento local"
    digest = hashlib.sha256(content).hexdigest()
    original = root / "documents" / f"{digest}.txt"
    original.parent.mkdir()
    original.write_bytes(content)
    (root / ".env").write_text("segredo do sistema", encoding="utf-8")
    with sessions() as session:
        session.add(m.Material(name="Documento.txt", digest=digest, ext=".txt", size=len(content)))
        session.add(m.Setting(key="openai_api_key", value="segredo legado"))
        session.add(m.Note(name="Nota anterior", body="Antes"))
        session.add(m.Job(kind="ai_generate", payload={"consent": True}))
        session.commit()

    response = client.post("/api/backups")
    assert response.status_code == 201, response.text
    name = response.json()["name"]
    archive_path = root / "backups" / name
    with ZipFile(archive_path) as archive:
        assert set(archive.namelist()) == {"manifest.json", "studyflow.sqlite3", f"documents/{original.name}"}
        assert b"segredo legado" not in archive.read("studyflow.sqlite3")

    original.unlink()
    with sessions() as session:
        session.delete(session.get(m.Material, 1))
        session.get(m.Note, 1).body = "Depois"
        session.commit()
    assert client.post(f"/api/backups/{name}/restore", json={"confirmacao": "sim"}).status_code == 422
    response = client.post(f"/api/backups/{name}/restore", json={"confirmacao": "RESTAURAR"})
    assert response.status_code == 200, response.text
    assert (root / "backups" / response.json()["prebackup"]).is_file()
    assert original.read_bytes() == content
    with sessions() as session:
        assert session.get(m.Note, 1).body == "Antes"
        assert session.get(m.Material, 1).name == "Documento.txt"
        assert session.get(m.Setting, "openai_api_key") is None
        assert session.get(m.Job, 1).status == "cancelled"


def test_invalid_backup_keeps_existing_data(local_app):
    client, sessions, root = local_app
    with sessions() as session:
        session.add(m.Note(name="Nota", body="Local"))
        session.commit()
    name = client.post("/api/backups").json()["name"]
    path = root / "backups" / name
    with ZipFile(path, "a") as archive:
        archive.writestr("documents/extra.txt", b"Dados fora do manifesto")

    response = client.post(f"/api/backups/{name}/restore", json={"confirmacao": "RESTAURAR"})
    assert response.status_code == 422
    assert len(client.get("/api/backups").json()) == 1
    with sessions() as session:
        assert session.get(m.Note, 1).body == "Local"


def test_backup_directory_retention_and_daily_schedule(local_app, monkeypatch):
    from app.operations import automatic_backup

    client, _, root = local_app
    destination = root / "alternate-backups"
    monkeypatch.setenv("STUDYFLOW_BACKUP_DIR", str(destination))
    monkeypatch.setenv("STUDYFLOW_BACKUP_KEEP_MANUAL", "1")
    automatic = automatic_backup(root)
    assert automatic_backup(root) is None
    first = client.post("/api/backups").json()
    second = client.post("/api/backups").json()
    assert {path.name for path in destination.glob("*.zip")} == {automatic["name"], second["name"]}
    assert client.get(f"/api/backups/{first['name']}").status_code == 404
    assert client.get(f"/api/backups/{second['name']}").headers["content-type"] == "application/zip"


def test_export_documents_and_cards_in_requested_formats(local_app):
    client, sessions, _ = local_app
    with sessions() as session:
        session.add(m.Card(front="Questão, com vírgula", back="Resposta\ncontinuação", tags=["São Paulo"],
                           fingerprint="f" * 64, schedule={}))
        session.add(m.Note(name="Nota com acento", body="Algoritmos e soluções"))
        session.commit()

    assert client.get("/api/exports/json").json()["data"]["cards"][0]["tags"] == ["São Paulo"]
    assert '"Questão, com vírgula"' in client.get("/api/exports/csv").text
    assert "Resposta<br>continuação" in client.get("/api/exports/anki").text
    pdf = client.get("/api/exports/pdf?kind=notes&id=1")
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF-")
