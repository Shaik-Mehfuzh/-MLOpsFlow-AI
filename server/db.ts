import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'mlopsflow.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    filename TEXT NOT NULL,
    row_count INTEGER NOT NULL,
    col_count INTEGER NOT NULL,
    duplicate_count INTEGER NOT NULL,
    missing_total INTEGER NOT NULL,
    target_column TEXT NOT NULL,
    problem_type TEXT NOT NULL,
    columns_json TEXT NOT NULL,
    preview_json TEXT NOT NULL,
    file_path TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS experiments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    dataset_id TEXT NOT NULL,
    dataset_name TEXT NOT NULL,
    target_column TEXT NOT NULL,
    problem_type TEXT NOT NULL,
    mlflow_run_id TEXT NOT NULL,
    mlflow_experiment_id TEXT NOT NULL,
    test_size REAL NOT NULL,
    cv_folds INTEGER NOT NULL,
    status TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS models (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    dataset_id TEXT NOT NULL,
    name TEXT NOT NULL,
    version INTEGER NOT NULL,
    algorithm TEXT NOT NULL,
    algorithm_label TEXT NOT NULL,
    problem_type TEXT NOT NULL,
    target_column TEXT NOT NULL,
    status TEXT NOT NULL,
    hyperparameters_json TEXT NOT NULL,
    metrics_json TEXT NOT NULL,
    feature_schema_json TEXT NOT NULL,
    feature_importance_json TEXT NOT NULL,
    artifact_json TEXT NOT NULL,
    training_time_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE,
    FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS deployments (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL,
    model_name TEXT NOT NULL,
    model_version INTEGER NOT NULL,
    algorithm_label TEXT NOT NULL,
    problem_type TEXT NOT NULL,
    target_column TEXT NOT NULL,
    endpoint_path TEXT NOT NULL,
    status TEXT NOT NULL,
    request_count INTEGER NOT NULL DEFAULT 0,
    avg_latency_ms REAL NOT NULL DEFAULT 0,
    feature_schema_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_called_at TEXT,
    FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS prediction_logs (
    id TEXT PRIMARY KEY,
    deployment_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    input_json TEXT NOT NULL,
    prediction_json TEXT NOT NULL,
    probabilities_json TEXT,
    actual_value TEXT,
    latency_ms REAL NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (deployment_id) REFERENCES deployments(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS monitoring_alerts (
    id TEXT PRIMARY KEY,
    deployment_id TEXT NOT NULL,
    severity TEXT NOT NULL,
    alert_type TEXT NOT NULL,
    feature_name TEXT,
    metric_value REAL NOT NULL,
    threshold REAL NOT NULL,
    message TEXT NOT NULL,
    acknowledged INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (deployment_id) REFERENCES deployments(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const defaultSettings: Record<string, string> = {
  driftPsiThreshold: '0.2',
  latencyThresholdMs: '250',
  mlflowTrackingUri: 'sqlite:///data/mlflow.db',
  databaseBackend: 'SQLite (WAL) · PostgreSQL-Ready Schema',
  autoApproveThreshold: '0.80',
};

const insertSetting = db.prepare(
  'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
);
for (const [k, v] of Object.entries(defaultSettings)) {
  insertSetting.run(k, v);
}
