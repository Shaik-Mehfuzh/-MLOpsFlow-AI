# MLOpsFlow AI — End-to-End Open-Source MLOps Platform

**MLOpsFlow AI** is an end-to-end, open-source MLOps platform for dataset ingestion and profiling, automated machine learning training with cross-validation, experiment tracking, versioned model registry management, REST API deployment, and live inference drift monitoring.

---

## 1. Architecture Pipeline

```
Dataset Upload (CSV)
  └─▶ Data Validation & Profiling (Missing values, duplicates, types, baseline histograms)
        └─▶ Leak-Free Preprocessing (Median/mode imputation, one-hot encoding, z-score scaling)
              └─▶ Automated ML Training (Classification & Regression + K-Fold Cross-Validation)
                    └─▶ Experiment Tracking (Metrics, hyperparameters, MLflow run IDs)
                          └─▶ Model Registry (Versioning, Staging / Approved / Deployed / Archived)
                                └─▶ REST API Deployment (Live validation + JSON inference)
                                      └─▶ Monitoring (Latency SLA, PSI Drift Detection, Ground-Truth Feedback)
```

### Dual-Runtime Structure
- **Interactive Full-Stack Workspace (`server.ts` + `server/` + `src/`)**: Runs directly on port `3000` with Express, Node `node:sqlite`, real CSV profiling, real TypeScript ML training/inference/PSI drift algorithms, and a React + TypeScript + Tailwind CSS + Recharts dashboard.
- **Standalone Python FastAPI Microservice (`backend/`)**: Complete FastAPI + Pandas + NumPy + Scikit-learn + XGBoost + MLflow + SQLAlchemy (SQLite & PostgreSQL-ready) backend with `pytest` tests and Docker support.

---

## 2. Differences vs. `aws-samples/sample-mlops-bestpractices`

| Dimension | `aws-samples/sample-mlops-bestpractices` | **MLOpsFlow AI (Original Implementation)** |
| :--- | :--- | :--- |
| **Cloud Dependency** | Tightly coupled to AWS SageMaker Pipelines, S3, CodePipeline, CloudFormation, and IAM | 100% open-source, local/self-hosted with zero paid cloud services or API keys |
| **Orchestration & Serving** | SageMaker Processing/Training Jobs + SageMaker Endpoints | Unified Express/FastAPI REST APIs with instant local training and interactive testing |
| **Experiment & Registry** | SageMaker Experiments & SageMaker Model Registry | SQLite/PostgreSQL persistence paired with MLflow tracking compatibility |
| **Data Drift & Monitoring** | SageMaker Model Monitor schedules on S3 capture logs | Real-time Population Stability Index (PSI), KS-test drift checks, latency tracking, and live ground-truth labeling UI |
| **User Experience** | AWS Console & Jupyter notebooks | Dedicated 8-page React + TypeScript + Tailwind + Recharts control plane with Dark/Light themes |

---

## 3. Running Locally

### Option A: Node/TypeScript Full-Stack Workspace (Port 3000)
```bash
npm install
npm run dev
```
Open `http://localhost:3000`. All datasets, experiments, model artifacts, prediction logs, and monitoring alerts persist in `./data/mlopsflow.db`.

### Option B: Docker Compose (Web + FastAPI + MLflow + Optional PostgreSQL)
```bash
docker compose up --build
```
To enable PostgreSQL instead of SQLite:
```bash
DATABASE_URL=postgresql://mlops:mlops_local_dev@postgres:5432/mlopsflow docker compose --profile postgres up --build
```

### Option C: Python FastAPI Backend & Tests
```bash
cd backend
pip install -r requirements.txt
pytest -v
uvicorn app.main:app --reload --port 8000
```

---

## 4. CI/CD Automation

`.github/workflows/ci-cd.yml` runs automatically on pushes and pull requests to `main`:
1. **Frontend & Full-Stack Validation**: `tsc --noEmit` typechecking and `vite build`.
2. **Backend Quality & Tests**: `ruff check` linting and `pytest` end-to-end API lifecycle tests.
3. **Container Build Verification**: Multi-stage Docker builds for both the web app and FastAPI backend.
