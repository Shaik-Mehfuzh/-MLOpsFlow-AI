import io
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_full_mlops_lifecycle():
    rows = ["age,income,churn"]
    for i in range(30):
        age = 20 + i
        income = 35000 + i * 1500
        churn = "Yes" if i % 3 == 0 else "No"
        rows.append(f"{age},{income},{churn}")
    csv_bytes = "\n".join(rows).encode("utf-8")

    up = client.post(
        "/api/datasets/upload",
        files={"file": ("sample.csv", io.BytesIO(csv_bytes), "text/csv")},
    )
    assert up.status_code == 200
    ds_id = up.json()["id"]

    tr = client.post(
        "/api/training/run",
        json={
            "dataset_id": ds_id,
            "experiment_name": "pytest-exp",
            "target_column": "churn",
            "problem_type": "classification",
            "algorithms": ["logistic_regression", "random_forest"],
            "test_size": 0.2,
            "cv_folds": 3,
        },
    )
    assert tr.status_code == 200
    models = tr.json()["models"]
    assert len(models) == 2

    model_id = models[0]["id"]
    pred = client.post(
        f"/api/models/{model_id}/predict",
        json={"features": {"age": 34, "income": 62000}},
    )
    assert pred.status_code == 200
    assert pred.json()["prediction"] in ("Yes", "No")
