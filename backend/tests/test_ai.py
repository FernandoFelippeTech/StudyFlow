import base64
import hashlib
import json
import time
from contextlib import contextmanager
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import connect, migrate


@pytest.fixture
def ai_client(tmp_path, monkeypatch):
    from app import ai, models, providers

    engine, sessions = connect(tmp_path)
    migrate(engine)
    secrets = {}

    def read(service, name):
        return secrets.get((service, name))

    def write(service, name, value):
        secrets[service, name] = value

    monkeypatch.setattr(providers, "vault_read", read)
    monkeypatch.setattr(providers, "vault_write", write)
    monkeypatch.setattr(providers, "vault_delete", lambda service, name: secrets.pop((service, name), None))
    app = FastAPI()
    app.state.sessions = sessions
    app.include_router(ai.router)
    with sessions.begin() as session:
        material = models.Material(name="Aula", ext=".txt", digest="a" * 64, size=15, status="ready")
        session.add(material)
        session.flush()
        part = models.Segment(material_id=material.id, locator="Linha 1", text="A Terra é um planeta.")
        session.add(part)
        session.flush()
        session.execute(text("INSERT INTO segment_search(rowid, content) VALUES (:id, :body)"),
                        {"id": part.id, "body": part.text})
    with TestClient(app) as client:
        yield client, sessions
    engine.dispose()


def test_gemini_requires_explicit_free_tier_and_request_consent(ai_client, monkeypatch):
    from app import ai

    client, _ = ai_client
    monkeypatch.setattr(ai, "infer", lambda *args: pytest.fail("Saída para provedor sem autorização"))
    assert client.put("/ai/settings", json={"gemini_key": "teste"}).status_code == 200
    assert client.post("/ai/test", json={"consent": False}).status_code == 403
    assert client.post("/ai/test", json={"consent": True}).status_code == 409
    assert "teste" not in client.get("/ai/settings").text
    assert client.put("/ai/settings", json={"model": "pago"}).status_code == 422


def test_approval_only_creates_study_content_after_review(ai_client, monkeypatch):
    from app import ai, models

    client, sessions = ai_client
    monkeypatch.setattr(ai, "infer", lambda *args: (
        {"items": [{"name": "Terra", "body": "A Terra é um planeta.", "source_id": 1}]}, {}
    ))
    settings = {"gemini_key": "teste", "gemini_free_tier": True}
    assert client.put("/ai/settings", json=settings).status_code == 200
    result = client.post("/ai/generate", json={"kind": "summary", "material_id": 1, "provider": "gemini", "consent": True})
    assert result.status_code == 201, result.text
    with sessions.begin() as session:
        ai.run_generation(session, session.get(models.Job, result.json()["id"]))
        assert session.get(models.Note, 1) is None
    draft = client.get("/ai/drafts").json()[0]
    result = client.patch(f"/ai/drafts/{draft['id']}", json={"status": "approved"})
    assert result.status_code == 200, result.text
    assert result.json()["source"]["locator"] == "Linha 1"
    with sessions() as session:
        assert session.get(models.Note, 1).body == "A Terra é um planeta."


def test_new_gemini_key_cancels_previous_consent(ai_client, monkeypatch):
    from app import ai, models, providers

    client, sessions = ai_client
    monkeypatch.setattr(providers, "gemini_infer", lambda *args: pytest.fail("Chave alterada após autorização"))
    assert client.put("/ai/settings", json={"gemini_key": "antes", "gemini_free_tier": True}).is_success
    queued = client.post("/ai/generate", json={"kind": "cards", "material_id": 1, "provider": "gemini", "consent": True})
    assert queued.is_success
    assert client.put("/ai/settings", json={"gemini_key": "depois", "gemini_free_tier": True}).is_success
    with sessions() as session, pytest.raises(HTTPException, match="mudou"):
        ai.run_generation(session, session.get(models.Job, queued.json()["id"]))


def test_generation_rejects_changed_source_text(ai_client, monkeypatch):
    from app import ai, models

    client, sessions = ai_client
    monkeypatch.setattr(ai, "infer", lambda *args: pytest.fail("Trecho alterado após autorização"))
    assert client.put("/ai/settings", json={"gemini_key": "teste", "gemini_free_tier": True}).is_success
    queued = client.post("/ai/generate", json={"kind": "summary", "material_id": 1, "provider": "gemini", "consent": True})
    assert queued.is_success
    with sessions.begin() as session:
        session.get(models.Segment, 1).text = "Novo conteúdo que não foi autorizado."
    with sessions() as session, pytest.raises(HTTPException, match="trechos mudaram"):
        ai.run_generation(session, session.get(models.Job, queued.json()["id"]))


def test_openai_loopback_verifies_state_and_exchanges_issued_client(ai_client, monkeypatch):
    from app import providers

    client, sessions = ai_client
    requests = []

    def exchange(method, url, **kwargs):
        assert method == "POST"
        assert url == providers.TOKEN_ENDPOINT
        requests.append(kwargs["data"])
        return {"access_token": "a" * 3000, "refresh_token": "renovar", "id_token": "identidade",
                "expires_in": 3600, "token_type": "Bearer", "scope": providers.SCOPES}

    monkeypatch.setattr(providers, "json_request", exchange)
    monkeypatch.setattr(providers, "verify_identity", lambda *args: {"sub": "pessoa", "email": "teste@example.com"})
    assert client.post("/ai/openai/connect", json={"consent": False}).status_code == 403
    sign_in = client.post("/ai/openai/connect", json={"consent": True})
    url = urlsplit(sign_in.json()["url"])
    params = {key: values[0] for key, values in parse_qs(url.query).items()}
    assert url.netloc == "auth.openai.com"
    assert params["client_id"] == "dynamic_agent_client"
    callback = params["redirect_uri"]
    with httpx.Client(trust_env=False) as loopback:
        invalid = loopback.get(callback, params={"state": "inválido", "code": "teste"})
        assert invalid.status_code == 403
        assert not requests
        valid = loopback.get(callback, params={
            "state": params["state"], "code": "teste", "client_id": "oaiapp_registro",
        })
        assert valid.status_code == 200
    assert requests[0]["client_id"] == "oaiapp_registro"
    assert requests[0]["redirect_uri"] == callback
    verifier = requests[0]["code_verifier"]
    expected = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    assert params["code_challenge"] == expected
    status = client.get("/ai/settings").json()
    assert status["openai_account"] == "teste@example.com"
    assert status["openai_plan_authorized"]
    with sessions() as session:
        profile = providers.read_profile(providers.service_for(session))
        assert profile["access_token"] == "a" * 3000
        assert profile["expires_at"] > time.time()


def test_openai_requires_completed_stream(monkeypatch):
    from app import providers

    def stream(method, url, **kwargs):
        assert (method, url) == ("POST", "https://api.openai.com/v1/responses")
        assert kwargs["json"]["store"] is False
        assert kwargs["json"]["stream"] is True
        return httpx.Response(200, content=b'data: {"type":"response.output_text.delta","delta":"{}"}\n')

    @contextmanager
    def reply(*args, **kwargs):
        yield stream(*args, **kwargs)

    monkeypatch.setattr(providers, "openai_token", lambda *args: "token-simulado")
    monkeypatch.setattr(providers.httpx, "stream", reply)
    with pytest.raises(HTTPException, match="completa"):
        providers.openai_infer("cofre", "conexão", "modelo", "instruções", "pedido", {})


def test_tutor_persists_messages_and_resolves_real_citations(ai_client, monkeypatch):
    from app import ai

    client, _ = ai_client
    prompts = []

    def infer(_session, _selected, _instructions, prompt, _schema):
        prompts.append(json.loads(prompt))
        return {"body": "A Terra é um planeta.", "source_ids": [1]}, {}

    monkeypatch.setattr(ai, "infer", infer)
    assert client.put("/ai/settings", json={"gemini_key": "teste", "gemini_free_tier": True}).is_success
    new = client.post("/ai/conversations", json={"name": "Astronomia", "mode": "materiais", "pedagogy": "feynman"})
    assert new.json()["pedagogy"] == "feynman"
    location = f"/ai/conversations/{new.json()['id']}/messages"
    assert client.post(location, json={"body": "Terra?", "provider": "gemini"}).status_code == 403
    response = client.post(location, json={"body": "O que é a Terra?", "provider": "gemini", "consent": True})
    assert response.status_code == 200, response.text
    messages = response.json()
    assert [item["role"] for item in messages] == ["user", "assistant"]
    assert messages[1]["sources"][0]["material"] == "Aula"
    assert client.get(location).json() == messages
    assert prompts[0]["trechos"] == [{"id": 1, "text": "A Terra é um planeta."}]

def test_consent_cannot_route_to_a_different_active_provider(ai_client):
    client, _ = ai_client
    client.put("/ai/settings", json={"provider": "gemini", "gemini_key": "mock-key", "gemini_free_tier": True})
    response = client.post("/ai/generate", json={
        "kind": "summary", "material_id": 1, "provider": "openai", "consent": True,
    })
    assert response.status_code == 409
    assert "provedor ativo mudou" in response.json()["detail"]