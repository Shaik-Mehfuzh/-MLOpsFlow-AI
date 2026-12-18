import json
import os
import time
import uuid
import joblib
import pandas as pd
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .database import Base, engine, get_db
from .ml_pipeline import detect_numerical_drift, profile_dataframe, train_and_track
from .models import DatasetORM, ExperimentORM, ModelORM, PredictionLogORM

os.makedirs("./data/uploads", exist_ok=True)
os.makedirs("./data/artifacts", exist_ok=True)
Base.metadata.create_all(bind=engine)

app = FastAPI(title="MLOpsFlow AI API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class TrainRequest(BaseModel):
    dataset_id: str
    experiment_name: str
    target_column: str
    problem_type: str
    algorithms: list[str]
    test_size: float = 0.2
    cv_folds: int = 3


class PredictRequest(BaseModel):
    features: dict


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "mlopsflow-fastapi"}


@app.post("/api/datasets/upload")
async def upload_dataset(file: UploadFile = File(...), db: Session = Depends(get_db)):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv files are supported.")
    content = await file.read()
    ds_id = f"ds_{uuid.uuid4().hex[:8]}"
    safe_name = os.path.basename(file.filename)
    file_path = os.path.join("./data/uploads", f"{ds_id}_{safe_name}")
    with open(file_path, "wb") as f:
        f.write(content)

    try:
        df = pd.read_csv(file_path)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid CSV format: {exc}") from exc

    if len(df) < 10 or len(df.columns) < 2:
        raise HTTPException(status_code=400, detail="CSV must have at least 10 rows and 2 columns.")

    profile = profile_dataframe(df)
    record = DatasetORM(
        id=ds_id,
        name=safe_name.rsplit(".", 1)[0],
        filename=safe_name,
        row_count=profile["row_count"],
        col_count=profile["col_count"],
        duplicate_count=profile["duplicate_count"],
        missing_total=profile["missing_total"],
        target_column=profile["suggested_target"],
        problem_type=profile["problem_type"],
        columns_json=json.dumps(profile["columns"]),
        file_path=file_path,
    )
    db.add(record)
    db.commit()
    return {"id": ds_id, **profile}


@app.post("/api/training/run")
def run_training(payload: TrainRequest, db: Session = Depends(get_db)):
    ds = db.query(DatasetORM).filter(DatasetORM.id == payload.dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    df = pd.read_csv(ds.file_path)
    if payload.target_column not in df.columns:
        raise HTTPException(status_code=400, detail="Target column not found in dataset.")

    t0 = time.perf_counter()
    results = train_and_track(
        df=df,
        target_column=payload.target_column,
        problem_type=payload.problem_type,
        algorithms=payload.algorithms,
        experiment_name=payload.experiment_name,
        artifact_dir="./data/artifacts",
        test_size=payload.test_size,
        cv_folds=payload.cv_folds,
    )
    if not results:
        raise HTTPException(status_code=400, detail="No valid algorithms trained.")

    exp_id = f"exp_{uuid.uuid4().hex[:8]}"
    exp = ExperimentORM(
        id=exp_id,
        name=payload.experiment_name,
        dataset_id=ds.id,
        mlflow_run_id=results[0]["mlflow_run_id"],
        target_column=payload.target_column,
        problem_type=payload.problem_type,
        duration_ms=int((time.perf_counter() - t0) * 1000),
    )
    db.add(exp)

    saved_models = []
    for r in results:
        mdl_id = f"mdl_{uuid.uuid4().hex[:8]}"
        mdl_name = f"{ds.name}-{r['algorithm']}"
        latest_ver = db.query(ModelORM).filter(ModelORM.name == mdl_name).count()
        mdl = ModelORM(
            id=mdl_id,
            experiment_id=exp_id,
            dataset_id=ds.id,
            name=mdl_name,
            version=latest_ver + 1,
            algorithm=r["algorithm"],
            status="Staging",
            metrics_json=json.dumps(r["metrics"]),
            artifact_path=r["artifact_path"],
        )
        db.add(mdl)
        saved_models.append({"id": mdl_id, "name": mdl_name, "version": latest_ver + 1, **r})

    db.commit()
    return {"experiment_id": exp_id, "models": saved_models}


@app.post("/api/models/{model_id}/predict")
def predict(model_id: str, payload: PredictRequest, db: Session = Depends(get_db)):
    mdl = db.query(ModelORM).filter(ModelORM.id == model_id).first()
    if not mdl:
        raise HTTPException(status_code=404, detail="Model not found.")

    t0 = time.perf_counter()
    pipe = joblib.load(mdl.artifact_path)
    df_in = pd.DataFrame([payload.features])
    try:
        pred = pipe.predict(df_in)[0]
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Inference input validation failed: {exc}") from exc

    latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    pred_val = pred.item() if hasattr(pred, "item") else pred

    log = PredictionLogORM(
        id=f"pred_{uuid.uuid4().hex[:8]}",
        model_id=mdl.id,
        input_json=json.dumps(payload.features),
        prediction_json=json.dumps(pred_val),
        latency_ms=latency_ms,
    )
    db.add(log)
    db.commit()
    return {"model_id": mdl.id, "prediction": pred_val, "latency_ms": latency_ms}


@app.get("/api/models/{model_id}/drift")
def model_drift(model_id: str, db: Session = Depends(get_db)):
    mdl = db.query(ModelORM).filter(ModelORM.id == model_id).first()
    if not mdl:
        raise HTTPException(status_code=404, detail="Model not found.")
    ds = db.query(DatasetORM).filter(DatasetORM.id == mdl.dataset_id).first()
    ref_df = pd.read_csv(ds.file_path)

    logs = db.query(PredictionLogORM).filter(PredictionLogORM.model_id == model_id).all()
    if len(logs) < 5:
        return {"status": "Insufficient Data", "drifts": []}

    cur_df = pd.DataFrame([json.loads(l.input_json) for l in logs])
    drifts = []
    for col in ref_df.select_dtypes(include="number").columns:
        if col in cur_df.columns and col != ds.target_column:
            res = detect_numerical_drift(ref_df[col], cur_df[col])
            drifts.append({"feature": col, **res})
    return {"status": "Evaluated", "drifts": drifts}
