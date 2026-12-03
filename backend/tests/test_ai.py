import base64
import hashlib
import json
import time
from contextlib import contextmanager
from types import SimpleNamespace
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


def test_vault_rejects_a_non_text_credential(monkeypatch):
    from app import providers

    monkeypatch.setattr(providers, "vault", lambda: SimpleNamespace(get_password=lambda *_: {}))
    with pytest.raises(HTTPException) as error:
        providers.vault_read("serviço de teste", "gemini")
    assert error.value.status_code == 503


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


@pytest.mark.parametrize("offset, nonce, valid", [(3, "esperado", True), (30, "esperado", False),
                                                   (0, "outro", False)])
def test_openai_signed_identity_with_clock_tolerance(monkeypatch, offset, nonce, valid):
    import jwt
    from cryptography.hazmat.primitives.asymmetric import rsa

    from app import providers

    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public = jwt.algorithms.RSAAlgorithm.to_jwk(private.public_key(), as_dict=True)
    public["kid"] = "assinatura-teste"
    key_url = providers.AUTH + "/published-keys.json"

    def request(method, url):
        assert method == "GET"
        if url == providers.AUTH + "/.well-known/openid-configuration":
            return {"issuer": providers.AUTH, "jwks_uri": key_url}
        assert url == key_url
        return {"keys": [public]}

    monkeypatch.setattr(providers, "json_request", request)
    issued = int(time.time()) + offset
    token = jwt.encode({"iat": issued, "exp": issued + 120, "iss": providers.AUTH,
                        "aud": "oaiapp_teste", "sub": "pessoa", "nonce": nonce},
                       private, algorithm="RS256", headers={"kid": public["kid"]})
    if valid:
        assert providers.verify_identity(token, "oaiapp_teste", "esperado")["sub"] == "pessoa"
    else:
        with pytest.raises(HTTPException) as failure:
            providers.verify_identity(token, "oaiapp_teste", "esperado")
        assert failure.value.status_code == 403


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


def test_approve_generated_exam_with_objective_scoring(tmp_path, monkeypatch):
    from app import ai
    from app.main import make_app

    monkeypatch.setattr(ai, "connection", lambda session, provider: {
        "provider": provider, "model": "teste", "connection_id": "simulada",
    })
    def infer(_session, _selected, _instructions, prompt, _schema):
        values = json.loads(prompt)
        assert values["dificuldade"] == "difícil"
        return {"items": [{
            "prompt": f"Questão de teste {i}", "expected": "ATP", "explanation": "O texto cita ATP.",
            "options": ["ATP", "DNA", "Glicose", "Água"], "source_id": values["trechos"][0]["id"],
        } for i in range(2)]}, {}

    monkeypatch.setattr(ai, "infer", infer)
    with TestClient(make_app(tmp_path)) as client:
        material = client.post("/api/materials/text", json={"name": "Aula", "body": "A aula cita ATP."}).json()
        for _ in range(60):
            if client.get("/api/materials").json()[0]["status"] == "extracted":
                break
            time.sleep(.1)
        payload = {"kind": "questions", "provider": "gemini", "material_id": material["id"],
                   "exam_title": "Avaliação criada com IA", "exam_minutes": 20, "difficulty": "difícil",
                   "question_kind": "múltipla escolha", "count": 2}
        assert client.post("/api/ai/generate", json=payload).status_code == 403
        response = client.post("/api/ai/generate", json={**payload, "consent": True})
        assert response.status_code == 201, response.text
        job_id = response.json()["id"]
        for _ in range(60):
            drafts = client.get(f"/api/ai/drafts?job_id={job_id}").json()
            if len(drafts) == 2:
                break
            time.sleep(.1)
        assert len(drafts) == 2
        assert client.get("/api/exams").json() == []
        invalid = client.patch(f"/api/ai/drafts/{drafts[0]['id']}", json={"content": {"expected": "Não listado"}})
        assert invalid.status_code == 422
        route = f"/api/ai/jobs/{job_id}/approve-exam"
        result = client.post(route)
        assert result.is_success, result.text
        exam_id = result.json()["exam_id"]
        assert result.json()["approved"] == 2
        assert client.post(route).json() == {"exam_id": exam_id, "approved": 0}
        exam = client.get(f"/api/exams/{exam_id}").json()
        assert exam["name"] == payload["exam_title"] and exam["minutes"] == 20
        assert all(q["options"] == ["ATP", "DNA", "Glicose", "Água"] for q in exam["questions"])
        assert all(q["source_id"] and q["difficulty"] == "difícil" for q in exam["questions"])
        attempt = client.post(f"/api/exams/{exam_id}/attempts").json()
        for question in attempt["questions"]:
            assert "expected" not in question
            answered = client.put(f"/api/attempts/{attempt['id']}/answers",
                                  json={"question_id": question["id"], "body": "ATP"})
            assert answered.is_success, answered.text
        assert client.post(f"/api/attempts/{attempt['id']}/finish").json()["score"] == 1


def test_import_queues_flashcards_after_extracting_only_authorized_material(tmp_path, monkeypatch):
    from app import ai
    from app.main import make_app

    monkeypatch.setattr(ai, "connection", lambda session, provider: {
        "provider": provider, "model": "teste", "connection_id": "simulada",
    })
    sent = []

    def infer(_session, _selected, _instructions, prompt, _schema):
        request = json.loads(prompt)
        sent.append(request)
        return {"items": [{"front": "O que identifica uma linha?", "back": "A chave primária.",
                           "source_id": request["trechos"][0]["id"]}]}, {}

    monkeypatch.setattr(ai, "infer", infer)
    with TestClient(make_app(tmp_path)) as client:
        create = client.post("/api/materials/text", json={"name": "Outro", "body": "Texto privado"})
        assert create.status_code == 201
        response = client.post("/api/materials", files={"file": ("aula.txt", b"A chave primaria identifica uma linha.")},
                               data={"auto_provider": "gemini", "card_count": "2"})
        assert response.status_code == 201, response.text
        for _ in range(60):
            drafts = client.get("/api/ai/drafts").json()
            if drafts:
                break
            time.sleep(0.1)
        assert len(drafts) == 1
        assert drafts[0]["source"]["material_id"] == response.json()["id"]
        assert [part["text"] for part in sent[0]["trechos"]] == ["A chave primaria identifica uma linha."]
        assert sent[0]["limite"] == 2
        assert client.get("/api/cards").json() == []
        duplicate = client.post("/api/materials", files={"file": ("aula.txt", b"A chave primaria identifica uma linha.")},
                                data={"auto_provider": "gemini"})
        assert duplicate.status_code == 409
        assert len([job for job in client.get("/api/jobs").json() if job["kind"] == "ai_generate"]) == 1
