import time

from fastapi.testclient import TestClient

from app.main import make_app


def post(client, path, **payload):
    response = client.post("/api/" + path, json=payload)
    assert response.is_success, response.text
    return response.json()


def wait_for(client, material_id, status):
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        for record in client.get("/api/materials").json():
            if record["id"] == material_id and record["status"] == status:
                return record
        time.sleep(0.05)
    raise AssertionError(f"Material {material_id} did not reach {status}")


def test_search_extraction_failure_and_origin(tmp_path):
    with TestClient(make_app(tmp_path)) as client:
        ok = post(client, "materials/text", name="Leitura", body="# Eletromagnetismo\nIndução magnética.")
        wait_for(client, ok["id"], "extracted")
        assert client.get("/api/search?q=inducao").json()[0]["locator"] == "Linhas 1–2"
        invalid = client.post("/api/materials", files={"file": ("erro.pdf", b"%PDF-invalid")})
        assert invalid.status_code == 201
        wait_for(client, invalid.json()["id"], "failed")
        rejected = client.post("/api/materials", files={"file": ("foto.exe", b"evil")})
        assert rejected.status_code == 415
        blocked = client.post("/api/courses", json={"name": "Externo"},
                              headers={"Origin": "https://example.org"})
        assert blocked.status_code == 403


def test_exam_correction_and_error_history(tmp_path):
    with TestClient(make_app(tmp_path)) as client:
        exam = post(client, "exams", name="Autoteste", questions=[
            {"prompt": "Qual o resultado?", "expected": "4", "kind": "lacuna", "explanation": "2 + 2 = 4"},
            {"prompt": "Explique o cálculo.", "expected": "Adição", "kind": "discursiva"},
        ])
        run = post(client, f"exams/{exam['id']}/attempts")
        question = run["questions"][0]
        assert "expected" not in question
        url = f"/api/attempts/{run['id']}/answers"
        submitted = client.put(url, json={"question_id": question["id"], "body": "3"}).json()
        assert "correct" not in submitted["answers"][0]
        result = post(client, f"attempts/{run['id']}/finish")
        assert result["score"] == 0 and result["questions"][0]["expected"] == "4"
        assert result["answers"][1]["correct"] is None
        mistakes = client.get("/api/errors").json()
        assert len(mistakes) == 1
        assert post(client, f"errors/{mistakes[0]['key']}/flashcard")["back"] == "4"
        assert client.get("/api/stats").json()["exams"][0]["score"] == 0


def test_planning_keeps_manual_events_and_free_review_schedule(tmp_path):
    with TestClient(make_app(tmp_path)) as client:
        course = post(client, "courses", name="Curso")
        subject = post(client, "subjects", name="Primeira", course_id=course["id"])
        renamed = client.patch(f"/api/subjects/{subject['id']}", json={
            "name": "Segunda", "course_id": course["id"]})
        assert renamed.json()["name"] == "Segunda"
        scheduled = post(client, "events", name="Exame", day="2027-01-04", kind="prova", minutes=30)
        assert client.patch("/api/settings", json={"availability": [65, 0, 0, 0, 0, 0, 0]}).is_success
        first = post(client, "plan", start="2027-01-04", days=1)
        second = post(client, "plan", start="2027-01-04", days=1)
        assert len(first) == len(second) == 2
        assert len(client.get("/api/events").json()) == 3
        assert any(e["id"] == scheduled["id"] for e in client.get("/api/events").json())
        card = post(client, "cards", front="A", back="B", subject_id=subject["id"])
        entry = post(client, f"cards/{card['id']}/reviews", rating=2, scheduled=False)
        assert entry["previous"] == entry["result"] and not entry["scheduled"]
        post(client, f"cards/{card['id']}/reviews", rating=3)
        stats = client.get("/api/stats").json()
        assert stats["reviews"] == 2 and stats["retention_count"] == 1


def test_session_pause_resume_and_cancellation(tmp_path):
    with TestClient(make_app(tmp_path)) as client:
        started = post(client, "sessions", target=180)
        session_id = started["id"]
        assert client.post("/api/sessions", json={"target": 1}).status_code == 409
        assert post(client, f"sessions/{session_id}/pause")["status"] == "paused"
        assert post(client, f"sessions/{session_id}/resume")["status"] == "running"
        assert post(client, f"sessions/{session_id}/cancel")["status"] == "abandoned"
        assert client.get("/api/stats").json()["minutes"] == 0
