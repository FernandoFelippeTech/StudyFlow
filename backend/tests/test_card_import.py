from fastapi.testclient import TestClient

from app.main import make_app


def test_csv_import_deduplicates_and_reports_invalid_lines(tmp_path):
    with TestClient(make_app(tmp_path)) as client:
        response = client.post("/api/cards/import", files={"file": ("cartoes.csv",
            "Frente,Verso\nTermo,Definição\nTERMO,DEFINIÇÃO\nInválido,\n".encode())})
        assert response.status_code == 201, response.text
        assert response.json() == {"imported": 1, "duplicates": 1, "invalid": [4]}
        assert client.get("/api/cards").json()[0]["back"] == "Definição"
