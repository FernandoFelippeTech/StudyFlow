from fastapi.testclient import TestClient

from app.main import make_app


def test_academic_material_and_review(tmp_path):
    with TestClient(make_app(tmp_path)) as client:
        def create(path, **data):
            response = client.post(f"/api/{path}", json=data)
            assert response.status_code < 300, response.text
            return response.json()

        course = create("courses", name="Computação")
        subject = create("subjects", name="Algoritmos", course_id=course["id"])
        assert subject["color"] == "#1EF170"
        topic = create("topics", name="Busca", subject_id=subject["id"])
        files = {"file": ("busca.txt", b"Busca binaria divide o intervalo.")}
        response = client.post("/api/materials", files=files, data={"subject_id": subject["id"]})
        assert response.status_code == 201, response.text
        material = response.json()
        assert client.post("/api/materials", files=files).status_code == 409
        card = create("cards", front="O que a busca divide?", back="O intervalo", subject_id=subject["id"], topic_id=topic["id"])
        review = create(f"cards/{card['id']}/reviews", rating=1)
        assert review["scheduled"]
        assert client.get("/api/errors").json()[0]["count"] == 1
        assert client.get(f"/api/materials/{material['id']}/original").content == files["file"][1]
    with TestClient(make_app(tmp_path)) as client:
        assert len(client.get("/api/cards").json()) == 1
