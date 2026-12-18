import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { db, UPLOADS_DIR } from './server/db.ts';
import {
  ALGORITHM_CATALOG,
  computeDriftMetrics,
  parseAndProfileCsv,
  predictWithArtifact,
  runAutoMlTraining,
  type SerializedModelArtifact,
} from './server/mlEngine.ts';
import { generateCustomerChurnCsv, generateHousingRegressionCsv } from './server/sampleDatasets.ts';
import type {
  ColumnProfile,
  DatasetRecord,
  DeploymentRecord,
  ExperimentRecord,
  ModelStatus,
  MonitoringAlertRecord,
  MonitoringReport,
  PlatformSettings,
  PredictionLogRecord,
  ProblemType,
  TrainedModelSummary,
} from './src/types/mlops.ts';

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '5mb' }));

// Configure Multer for safe CSV uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const validMime =
      file.mimetype === 'text/csv' ||
      file.mimetype === 'application/csv' ||
      file.mimetype === 'application/vnd.ms-excel' ||
      file.mimetype === 'text/plain';
    if (ext === '.csv' || validMime) {
      cb(null, true);
    } else {
      cb(new Error('Only .csv files are permitted.'));
    }
  },
});

function getPlatformSettings(): PlatformSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    driftPsiThreshold: Number(map.get('driftPsiThreshold') ?? 0.2),
    latencyThresholdMs: Number(map.get('latencyThresholdMs') ?? 250),
    mlflowTrackingUri: map.get('mlflowTrackingUri') ?? 'sqlite:///data/mlflow.db',
    databaseBackend: map.get('databaseBackend') ?? 'SQLite (WAL) · PostgreSQL-Ready Schema',
    autoApproveThreshold: Number(map.get('autoApproveThreshold') ?? 0.8),
  };
}

function mapDatasetRow(r: any): DatasetRecord {
  return {
    id: r.id,
    name: r.name,
    filename: r.filename,
    rowCount: r.row_count,
    colCount: r.col_count,
    duplicateCount: r.duplicate_count,
    missingTotal: r.missing_total,
    targetColumn: r.target_column,
    problemType: r.problem_type as ProblemType,
    columns: JSON.parse(r.columns_json),
    previewRows: JSON.parse(r.preview_json),
    createdAt: r.created_at,
  };
}

function mapModelRow(r: any): TrainedModelSummary {
  return {
    id: r.id,
    experimentId: r.experiment_id,
    datasetId: r.dataset_id,
    datasetName: r.dataset_name,
    name: r.name,
    version: r.version,
    algorithm: r.algorithm,
    algorithmLabel: r.algorithm_label,
    problemType: r.problem_type as ProblemType,
    targetColumn: r.target_column,
    status: r.status as ModelStatus,
    hyperparameters: JSON.parse(r.hyperparameters_json),
    metrics: JSON.parse(r.metrics_json),
    featureSchema: JSON.parse(r.feature_schema_json),
    featureImportance: JSON.parse(r.feature_importance_json),
    trainingTimeMs: r.training_time_ms,
    createdAt: r.created_at,
  };
}

function mapDeploymentRow(r: any): DeploymentRecord {
  return {
    id: r.id,
    modelId: r.model_id,
    modelName: r.model_name,
    modelVersion: r.model_version,
    algorithmLabel: r.algorithm_label,
    problemType: r.problem_type as ProblemType,
    targetColumn: r.target_column,
    endpointPath: r.endpoint_path,
    status: r.status,
    requestCount: r.request_count,
    avgLatencyMs: Number((r.avg_latency_ms || 0).toFixed(2)),
    featureSchema: JSON.parse(r.feature_schema_json),
    createdAt: r.created_at,
    lastCalledAt: r.last_called_at,
  };
}

function persistCsvDataset(name: string, filename: string, csvText: string): DatasetRecord {
  const profiled = parseAndProfileCsv(csvText);
  const id = `ds_${crypto.randomUUID().slice(0, 8)}`;
  const safeFilename = `${id}_${path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const resolvedPath = path.resolve(UPLOADS_DIR, safeFilename);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid file path.');
  }
  fs.writeFileSync(resolvedPath, csvText, 'utf8');

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO datasets (
      id, name, filename, row_count, col_count, duplicate_count, missing_total,
      target_column, problem_type, columns_json, preview_json, file_path, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    name.trim() || filename.replace(/\.csv$/i, ''),
    filename,
    profiled.rows.length,
    profiled.columns.length,
    profiled.duplicateCount,
    profiled.missingTotal,
    profiled.suggestedTarget,
    profiled.suggestedProblemType,
    JSON.stringify(profiled.columns),
    JSON.stringify(profiled.previewRows),
    resolvedPath,
    now
  );

  const row = db.prepare('SELECT * FROM datasets WHERE id = ?').get(id);
  return mapDatasetRow(row);
}

// ============================================================================
// API ROUTES
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), database: 'sqlite' });
});

app.get('/api/overview', (_req, res) => {
  const datasetsCount = (db.prepare('SELECT COUNT(*) as c FROM datasets').get() as any).c;
  const experimentsCount = (db.prepare('SELECT COUNT(*) as c FROM experiments').get() as any).c;
  const modelsCount = (db.prepare('SELECT COUNT(*) as c FROM models').get() as any).c;
  const deploymentsCount = (db.prepare("SELECT COUNT(*) as c FROM deployments WHERE status = 'Active'").get() as any).c;
  const predictionsCount = (db.prepare('SELECT COUNT(*) as c FROM prediction_logs').get() as any).c;
  const activeAlerts = (db.prepare('SELECT COUNT(*) as c FROM monitoring_alerts WHERE acknowledged = 0').get() as any).c;

  const expRows = db.prepare('SELECT * FROM experiments ORDER BY created_at DESC LIMIT 6').all() as any[];
  const recentExperiments: ExperimentRecord[] = expRows.map((exp) => {
    const models = db
      .prepare('SELECT m.*, d.name as dataset_name FROM models m LEFT JOIN datasets d ON m.dataset_id = d.id WHERE m.experiment_id = ? ORDER BY m.created_at DESC')
      .all(exp.id)
      .map(mapModelRow);
    return {
      id: exp.id,
      name: exp.name,
      datasetId: exp.dataset_id,
      datasetName: exp.dataset_name,
      targetColumn: exp.target_column,
      problemType: exp.problem_type,
      mlflowRunId: exp.mlflow_run_id,
      mlflowExperimentId: exp.mlflow_experiment_id,
      testSize: exp.test_size,
      cvFolds: exp.cv_folds,
      status: exp.status,
      durationMs: exp.duration_ms,
      createdAt: exp.created_at,
      models,
    };
  });

  const topModels = db
    .prepare("SELECT m.*, d.name as dataset_name FROM models m LEFT JOIN datasets d ON m.dataset_id = d.id WHERE m.status != 'Archived' ORDER BY m.created_at DESC LIMIT 8")
    .all()
    .map(mapModelRow);

  const recentDeployments = db
    .prepare('SELECT * FROM deployments ORDER BY created_at DESC LIMIT 5')
    .all()
    .map(mapDeploymentRow);

  res.json({
    counts: {
      datasets: datasetsCount,
      experiments: experimentsCount,
      models: modelsCount,
      deployments: deploymentsCount,
      predictions: predictionsCount,
      activeAlerts,
    },
    recentExperiments,
    topModels,
    recentDeployments,
  });
});

// --- DATASETS ---
app.get('/api/datasets', (_req, res) => {
  const rows = db.prepare('SELECT * FROM datasets ORDER BY created_at DESC').all();
  res.json(rows.map(mapDatasetRow));
});

app.post('/api/datasets/upload', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a valid .csv file to upload.' });
    }
    const csvText = req.file.buffer.toString('utf8');
    const customName = typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim()
      : req.file.originalname.replace(/\.csv$/i, '');

    const dataset = persistCsvDataset(customName, req.file.originalname, csvText);
    res.status(201).json(dataset);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to parse CSV dataset.' });
  }
});

app.post('/api/datasets/sample', (req, res) => {
  try {
    const sampleType = req.body?.sampleType === 'housing' ? 'housing' : 'churn';
    if (sampleType === 'housing') {
      const csv = generateHousingRegressionCsv(220);
      const ds = persistCsvDataset('Metro Housing Prices', 'metro_housing_prices.csv', csv);
      return res.status(201).json(ds);
    } else {
      const csv = generateCustomerChurnCsv(240);
      const ds = persistCsvDataset('Telco Customer Churn', 'telco_customer_churn.csv', csv);
      return res.status(201).json(ds);
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to generate sample dataset.' });
  }
});

app.patch('/api/datasets/:id/target', (req, res) => {
  const { id } = req.params;
  const { targetColumn, problemType } = req.body || {};
  const row = db.prepare('SELECT * FROM datasets WHERE id = ?').get(id) as any;
  if (!row) return res.status(404).json({ error: 'Dataset not found.' });

  const columns: ColumnProfile[] = JSON.parse(row.columns_json);
  const col = columns.find((c) => c.name === targetColumn);
  if (!col) return res.status(400).json({ error: 'Selected target column does not exist in dataset.' });

  const validProblem: ProblemType = problemType === 'regression' ? 'regression' : 'classification';
  db.prepare('UPDATE datasets SET target_column = ?, problem_type = ? WHERE id = ?').run(
    targetColumn,
    validProblem,
    id
  );
  const updated = db.prepare('SELECT * FROM datasets WHERE id = ?').get(id);
  res.json(mapDatasetRow(updated));
});

app.delete('/api/datasets/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM datasets WHERE id = ?').get(req.params.id) as any;
  if (!row) return res.status(404).json({ error: 'Dataset not found.' });
  try {
    if (row.file_path && fs.existsSync(row.file_path)) {
      fs.unlinkSync(row.file_path);
    }
  } catch {
    // ignore file unlink failure
  }
  db.prepare('DELETE FROM datasets WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

// --- TRAINING & EXPERIMENTS ---
app.get('/api/algorithms', (_req, res) => {
  res.json(ALGORITHM_CATALOG);
});

app.post('/api/training/run', (req, res) => {
  try {
    const {
      datasetId,
      experimentName,
      targetColumn,
      problemType,
      algorithms,
      testSize = 0.2,
      cvFolds = 3,
    } = req.body || {};

    const dsRow = db.prepare('SELECT * FROM datasets WHERE id = ?').get(datasetId) as any;
    if (!dsRow) return res.status(404).json({ error: 'Selected dataset not found.' });
    if (!fs.existsSync(dsRow.file_path)) {
      return res.status(404).json({ error: 'Dataset CSV file is missing from storage.' });
    }

    const validProblem: ProblemType = problemType === 'regression' ? 'regression' : 'classification';
    const validTestSize = Math.min(0.4, Math.max(0.1, Number(testSize) || 0.2));
    const validCvFolds = Math.min(10, Math.max(2, Math.round(Number(cvFolds) || 3)));
    const selectedAlgos: string[] = Array.isArray(algorithms) ? algorithms : [];
    if (selectedAlgos.length === 0) {
      return res.status(400).json({ error: 'Select at least one algorithm to train.' });
    }

    const columns: ColumnProfile[] = JSON.parse(dsRow.columns_json);
    const chosenTarget = targetColumn || dsRow.target_column;
    if (!columns.some((c) => c.name === chosenTarget)) {
      return res.status(400).json({ error: `Target column "${chosenTarget}" not found in dataset.` });
    }

    const csvText = fs.readFileSync(dsRow.file_path, 'utf8');
    const expStart = performance.now();

    const results = runAutoMlTraining({
      csvText,
      columns,
      targetColumn: chosenTarget,
      problemType: validProblem,
      algorithms: selectedAlgos,
      testSize: validTestSize,
      cvFolds: validCvFolds,
    });

    const durationMs = Math.max(1, Math.round(performance.now() - expStart));
    const expId = `exp_${crypto.randomUUID().slice(0, 8)}`;
    const mlflowRunId = crypto.randomBytes(16).toString('hex');
    const mlflowExperimentId = String(Math.abs(dsRow.id.split('').reduce((a: number, c: string) => a + c.charCodeAt(0), 0)) % 90 + 1);
    const now = new Date().toISOString();
    const cleanExpName =
      typeof experimentName === 'string' && experimentName.trim()
        ? experimentName.trim()
        : `${dsRow.name} · ${validProblem === 'classification' ? 'Classification' : 'Regression'}`;

    db.prepare(`
      INSERT INTO experiments (
        id, name, dataset_id, dataset_name, target_column, problem_type,
        mlflow_run_id, mlflow_experiment_id, test_size, cv_folds, status, duration_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      expId,
      cleanExpName,
      dsRow.id,
      dsRow.name,
      chosenTarget,
      validProblem,
      mlflowRunId,
      mlflowExperimentId,
      validTestSize,
      validCvFolds,
      'Completed',
      durationMs,
      now
    );

    const settings = getPlatformSettings();
    const savedModels: TrainedModelSummary[] = [];

    const insertModel = db.prepare(`
      INSERT INTO models (
        id, experiment_id, dataset_id, name, version, algorithm, algorithm_label,
        problem_type, target_column, status, hyperparameters_json, metrics_json,
        feature_schema_json, feature_importance_json, artifact_json, training_time_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const r of results) {
      const modelId = `mdl_${crypto.randomUUID().slice(0, 8)}`;
      const modelBaseName = `${dsRow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${r.algorithm.replace(/_/g, '-')}`;
      const existingVer = db
        .prepare('SELECT MAX(version) as v FROM models WHERE name = ?')
        .get(modelBaseName) as any;
      const version = (existingVer?.v || 0) + 1;

      const autoApprove = r.metrics.primaryMetricValue >= settings.autoApproveThreshold;
      const status: ModelStatus = autoApprove ? 'Approved' : 'Staging';

      insertModel.run(
        modelId,
        expId,
        dsRow.id,
        modelBaseName,
        version,
        r.algorithm,
        r.algorithmLabel,
        validProblem,
        chosenTarget,
        status,
        JSON.stringify(r.hyperparameters),
        JSON.stringify(r.metrics),
        JSON.stringify(r.featureSchema),
        JSON.stringify(r.featureImportance),
        JSON.stringify(r.artifact),
        r.trainingTimeMs,
        now
      );

      const savedRow = db
        .prepare('SELECT m.*, d.name as dataset_name FROM models m LEFT JOIN datasets d ON m.dataset_id = d.id WHERE m.id = ?')
        .get(modelId);
      savedModels.push(mapModelRow(savedRow));
    }

    // Also update dataset target if changed
    db.prepare('UPDATE datasets SET target_column = ?, problem_type = ? WHERE id = ?').run(
      chosenTarget,
      validProblem,
      dsRow.id
    );

    res.status(201).json({
      experiment: {
        id: expId,
        name: cleanExpName,
        datasetId: dsRow.id,
        datasetName: dsRow.name,
        targetColumn: chosenTarget,
        problemType: validProblem,
        mlflowRunId,
        mlflowExperimentId,
        testSize: validTestSize,
        cvFolds: validCvFolds,
        status: 'Completed',
        durationMs,
        createdAt: now,
        models: savedModels,
      },
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Training pipeline failed.' });
  }
});

app.get('/api/experiments', (_req, res) => {
  const expRows = db.prepare('SELECT * FROM experiments ORDER BY created_at DESC').all() as any[];
  const result: ExperimentRecord[] = expRows.map((exp) => {
    const models = db
      .prepare('SELECT m.*, d.name as dataset_name FROM models m LEFT JOIN datasets d ON m.dataset_id = d.id WHERE m.experiment_id = ? ORDER BY m.created_at DESC')
      .all(exp.id)
      .map(mapModelRow);
    return {
      id: exp.id,
      name: exp.name,
      datasetId: exp.dataset_id,
      datasetName: exp.dataset_name,
      targetColumn: exp.target_column,
      problemType: exp.problem_type,
      mlflowRunId: exp.mlflow_run_id,
      mlflowExperimentId: exp.mlflow_experiment_id,
      testSize: exp.test_size,
      cvFolds: exp.cv_folds,
      status: exp.status,
      durationMs: exp.duration_ms,
      createdAt: exp.created_at,
      models,
    };
  });
  res.json(result);
});

app.delete('/api/experiments/:id', (req, res) => {
  const existing = db.prepare('SELECT id FROM experiments WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Experiment not found.' });
  db.prepare('DELETE FROM experiments WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

// --- MODEL REGISTRY ---
app.get('/api/models', (_req, res) => {
  const rows = db
    .prepare('SELECT m.*, d.name as dataset_name FROM models m LEFT JOIN datasets d ON m.dataset_id = d.id ORDER BY m.created_at DESC')
    .all();
  res.json(rows.map(mapModelRow));
});

app.patch('/api/models/:id/status', (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
  const allowed: ModelStatus[] = ['Staging', 'Approved', 'Deployed', 'Archived'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid model status.' });
  }
  const existing = db.prepare('SELECT * FROM models WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Model not found.' });

  db.prepare('UPDATE models SET status = ? WHERE id = ?').run(status, id);
  const updated = db
    .prepare('SELECT m.*, d.name as dataset_name FROM models m LEFT JOIN datasets d ON m.dataset_id = d.id WHERE m.id = ?')
    .get(id);
  res.json(mapModelRow(updated));
});

app.get('/api/models/:id/artifact', (req, res) => {
  const row = db.prepare('SELECT * FROM models WHERE id = ?').get(req.params.id) as any;
  if (!row) return res.status(404).json({ error: 'Model not found.' });
  res.setHeader('Content-Disposition', `attachment; filename="${row.name}_v${row.version}.json"`);
  res.json({
    mlflowMetadata: {
      modelName: row.name,
      version: row.version,
      algorithm: row.algorithm,
      problemType: row.problem_type,
      targetColumn: row.target_column,
      metrics: JSON.parse(row.metrics_json),
      hyperparameters: JSON.parse(row.hyperparameters_json),
    },
    artifact: JSON.parse(row.artifact_json),
  });
});

// --- DEPLOYMENTS & INFERENCE ---
app.get('/api/deployments', (_req, res) => {
  const rows = db.prepare('SELECT * FROM deployments ORDER BY created_at DESC').all();
  res.json(rows.map(mapDeploymentRow));
});

app.post('/api/deployments', (req, res) => {
  const { modelId } = req.body || {};
  const modelRow = db.prepare('SELECT * FROM models WHERE id = ?').get(modelId) as any;
  if (!modelRow) return res.status(404).json({ error: 'Model not found.' });
  if (modelRow.status === 'Archived') {
    return res.status(400).json({ error: 'Archived models cannot be deployed. Approve or move to Staging first.' });
  }

  // Check if already deployed
  const existingDep = db
    .prepare("SELECT * FROM deployments WHERE model_id = ? AND status = 'Active'")
    .get(modelId) as any;
  if (existingDep) {
    return res.json(mapDeploymentRow(existingDep));
  }

  const depId = `dep_${crypto.randomUUID().slice(0, 8)}`;
  const endpointPath = `/api/deployments/${depId}/predict`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO deployments (
      id, model_id, model_name, model_version, algorithm_label, problem_type,
      target_column, endpoint_path, status, request_count, avg_latency_ms,
      feature_schema_json, created_at, last_called_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', 0, 0, ?, ?, NULL)
  `).run(
    depId,
    modelRow.id,
    modelRow.name,
    modelRow.version,
    modelRow.algorithm_label,
    modelRow.problem_type,
    modelRow.target_column,
    endpointPath,
    modelRow.feature_schema_json,
    now
  );

  db.prepare("UPDATE models SET status = 'Deployed' WHERE id = ?").run(modelRow.id);
  const dep = db.prepare('SELECT * FROM deployments WHERE id = ?').get(depId);
  res.status(201).json(mapDeploymentRow(dep));
});

app.patch('/api/deployments/:id/status', (req, res) => {
  const { status } = req.body || {};
  if (status !== 'Active' && status !== 'Paused') {
    return res.status(400).json({ error: 'Status must be Active or Paused.' });
  }
  const existing = db.prepare('SELECT * FROM deployments WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Deployment not found.' });

  db.prepare('UPDATE deployments SET status = ? WHERE id = ?').run(status, req.params.id);
  const updated = db.prepare('SELECT * FROM deployments WHERE id = ?').get(req.params.id);
  res.json(mapDeploymentRow(updated));
});

app.delete('/api/deployments/:id', (req, res) => {
  const dep = db.prepare('SELECT * FROM deployments WHERE id = ?').get(req.params.id) as any;
  if (!dep) return res.status(404).json({ error: 'Deployment not found.' });
  db.prepare('DELETE FROM deployments WHERE id = ?').run(req.params.id);
  db.prepare("UPDATE models SET status = 'Approved' WHERE id = ? AND status = 'Deployed'").run(dep.model_id);
  res.json({ deleted: true });
});

app.post('/api/deployments/:id/predict', (req, res) => {
  const t0 = performance.now();
  const dep = db.prepare('SELECT * FROM deployments WHERE id = ?').get(req.params.id) as any;
  if (!dep) return res.status(404).json({ error: 'Deployment endpoint not found.' });
  if (dep.status !== 'Active') {
    return res.status(503).json({ error: 'Deployment is currently paused. Activate it to serve predictions.' });
  }

  const modelRow = db.prepare('SELECT * FROM models WHERE id = ?').get(dep.model_id) as any;
  if (!modelRow) return res.status(404).json({ error: 'Underlying model artifact not found.' });

  const artifact: SerializedModelArtifact = JSON.parse(modelRow.artifact_json);
  const featuresPayload = req.body?.features;
  if (!featuresPayload || typeof featuresPayload !== 'object' || Array.isArray(featuresPayload)) {
    return res.status(400).json({
      error: 'Request body must include a "features" JSON object mapping feature names to values.',
    });
  }

  // Validate required features & numerical types
  const validatedInput: Record<string, string | number> = {};
  for (const field of artifact.preprocessor.inputSchema) {
    const val = featuresPayload[field.name];
    if (val === undefined || val === null || String(val).trim() === '') {
      return res.status(400).json({ error: `Missing required input feature "${field.name}".` });
    }
    if (field.type === 'numerical') {
      const n = Number(val);
      if (!Number.isFinite(n)) {
        return res.status(400).json({
          error: `Feature "${field.name}" expects a valid numeric value, received "${val}".`,
        });
      }
      validatedInput[field.name] = n;
    } else {
      validatedInput[field.name] = String(val).trim();
    }
  }

  const result = predictWithArtifact(artifact, [validatedInput]);
  const prediction = result.predictions[0];
  const probabilities = result.probabilities?.[0];
  const latencyMs = Number(Math.max(0.2, performance.now() - t0).toFixed(2));
  const now = new Date().toISOString();
  const logId = `pred_${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(`
    INSERT INTO prediction_logs (
      id, deployment_id, model_id, input_json, prediction_json,
      probabilities_json, actual_value, latency_ms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
  `).run(
    logId,
    dep.id,
    dep.model_id,
    JSON.stringify(validatedInput),
    JSON.stringify(prediction),
    probabilities ? JSON.stringify(probabilities) : null,
    latencyMs,
    now
  );

  // Update running request count and avg latency
  const newCount = dep.request_count + 1;
  const newAvg = (dep.avg_latency_ms * dep.request_count + latencyMs) / newCount;
  db.prepare(
    'UPDATE deployments SET request_count = ?, avg_latency_ms = ?, last_called_at = ? WHERE id = ?'
  ).run(newCount, newAvg, now, dep.id);

  // Check latency & drift alerts
  const settings = getPlatformSettings();
  if (latencyMs > settings.latencyThresholdMs) {
    db.prepare(`
      INSERT INTO monitoring_alerts (
        id, deployment_id, severity, alert_type, feature_name, metric_value, threshold, message, acknowledged, created_at
      ) VALUES (?, ?, 'Warning', 'LatencySpike', NULL, ?, ?, ?, 0, ?)
    `).run(
      `alt_${crypto.randomUUID().slice(0, 8)}`,
      dep.id,
      latencyMs,
      settings.latencyThresholdMs,
      `Inference latency (${latencyMs.toFixed(1)} ms) exceeded configured SLA threshold (${settings.latencyThresholdMs} ms).`,
      now
    );
  }

  // Periodic drift check every 5 requests
  if (newCount >= 5 && newCount % 5 === 0) {
    const dsRow = db.prepare('SELECT columns_json FROM datasets WHERE id = ?').get(modelRow.dataset_id) as any;
    if (dsRow) {
      const baselineCols: ColumnProfile[] = JSON.parse(dsRow.columns_json);
      const recentRows = db
        .prepare('SELECT input_json FROM prediction_logs WHERE deployment_id = ? ORDER BY created_at DESC LIMIT 60')
        .all(dep.id) as any[];
      const recentInputs = recentRows.map((r) => JSON.parse(r.input_json));
      const drifts = computeDriftMetrics(
        baselineCols,
        artifact.preprocessor.inputSchema,
        recentInputs,
        settings.driftPsiThreshold
      );
      for (const d of drifts) {
        if (d.status === 'Drift Detected') {
          db.prepare(`
            INSERT INTO monitoring_alerts (
              id, deployment_id, severity, alert_type, feature_name, metric_value, threshold, message, acknowledged, created_at
            ) VALUES (?, ?, 'Critical', 'DataDrift', ?, ?, ?, ?, 0, ?)
          `).run(
            `alt_${crypto.randomUUID().slice(0, 8)}`,
            dep.id,
            d.feature,
            d.psi,
            settings.driftPsiThreshold,
            `Data drift detected on "${d.feature}" (PSI ${d.psi.toFixed(3)} >= ${settings.driftPsiThreshold}).`,
            now
          );
        }
      }
    }
  }

  res.json({
    predictionId: logId,
    deploymentId: dep.id,
    modelName: dep.model_name,
    modelVersion: dep.model_version,
    targetColumn: dep.target_column,
    prediction,
    probabilities: probabilities ?? null,
    latencyMs,
    timestamp: now,
  });
});

// Send real batch of traffic using dataset rows (normal or shifted) to test live endpoint & drift detection
app.post('/api/deployments/:id/simulate-traffic', (req, res) => {
  const dep = db.prepare('SELECT * FROM deployments WHERE id = ?').get(req.params.id) as any;
  if (!dep) return res.status(404).json({ error: 'Deployment not found.' });
  if (dep.status !== 'Active') {
    return res.status(400).json({ error: 'Deployment must be Active to process traffic.' });
  }

  const modelRow = db.prepare('SELECT * FROM models WHERE id = ?').get(dep.model_id) as any;
  const dsRow = db.prepare('SELECT * FROM datasets WHERE id = ?').get(modelRow.dataset_id) as any;
  if (!modelRow || !dsRow) return res.status(404).json({ error: 'Model or dataset not found.' });

  const artifact: SerializedModelArtifact = JSON.parse(modelRow.artifact_json);
  const mode = req.body?.mode === 'drifted' ? 'drifted' : 'nominal';
  const count = Math.min(25, Math.max(5, Number(req.body?.count) || 12));

  const schema = artifact.preprocessor.inputSchema;
  let totalLatency = 0;

  for (let i = 0; i < count; i++) {
    const t0 = performance.now();
    const input: Record<string, string | number> = {};
    for (const f of schema) {
      if (f.type === 'numerical') {
        const min = f.min ?? 0;
        const max = f.max ?? 100;
        const mean = f.mean ?? (min + max) / 2;
        const span = Math.max(1, max - min);
        // Nominal stays near mean; drifted shifts significantly toward upper tail
        const val =
          mode === 'drifted'
            ? mean + span * (0.45 + Math.random() * 0.45)
            : mean + (Math.random() - 0.5) * span * 0.45;
        input[f.name] = Number(val.toFixed(2));
      } else {
        const cats = f.categories || ['unknown'];
        const idx = mode === 'drifted' ? cats.length - 1 : Math.floor(Math.random() * cats.length);
        input[f.name] = cats[Math.max(0, idx)];
      }
    }

    const predRes = predictWithArtifact(artifact, [input]);
    const latencyMs = Number(Math.max(0.25, performance.now() - t0).toFixed(2));
    totalLatency += latencyMs;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO prediction_logs (
        id, deployment_id, model_id, input_json, prediction_json,
        probabilities_json, actual_value, latency_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(
      `pred_${crypto.randomUUID().slice(0, 8)}`,
      dep.id,
      dep.model_id,
      JSON.stringify(input),
      JSON.stringify(predRes.predictions[0]),
      predRes.probabilities?.[0] ? JSON.stringify(predRes.probabilities[0]) : null,
      latencyMs,
      now
    );
  }

  const newCount = dep.request_count + count;
  const newAvg = (dep.avg_latency_ms * dep.request_count + totalLatency) / newCount;
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE deployments SET request_count = ?, avg_latency_ms = ?, last_called_at = ? WHERE id = ?'
  ).run(newCount, newAvg, now, dep.id);

  // Trigger drift evaluation & alerts immediately
  const settings = getPlatformSettings();
  const baselineCols: ColumnProfile[] = JSON.parse(dsRow.columns_json);
  const recentRows = db
    .prepare('SELECT input_json FROM prediction_logs WHERE deployment_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(dep.id) as any[];
  const drifts = computeDriftMetrics(
    baselineCols,
    schema,
    recentRows.map((r) => JSON.parse(r.input_json)),
    settings.driftPsiThreshold
  );

  let alertsCreated = 0;
  for (const d of drifts) {
    if (d.status === 'Drift Detected') {
      db.prepare(`
        INSERT INTO monitoring_alerts (
          id, deployment_id, severity, alert_type, feature_name, metric_value, threshold, message, acknowledged, created_at
        ) VALUES (?, ?, 'Critical', 'DataDrift', ?, ?, ?, ?, 0, ?)
      `).run(
        `alt_${crypto.randomUUID().slice(0, 8)}`,
        dep.id,
        d.feature,
        d.psi,
        settings.driftPsiThreshold,
        `Data drift detected on "${d.feature}" (PSI ${d.psi.toFixed(3)} >= ${settings.driftPsiThreshold}).`,
        now
      );
      alertsCreated++;
    }
  }

  res.json({ processed: count, mode, alertsCreated });
});

// --- MONITORING ---
app.get('/api/monitoring/:deploymentId', (req, res) => {
  const depRow = db.prepare('SELECT * FROM deployments WHERE id = ?').get(req.params.deploymentId) as any;
  if (!depRow) return res.status(404).json({ error: 'Deployment not found.' });

  const modelRow = db.prepare('SELECT * FROM models WHERE id = ?').get(depRow.model_id) as any;
  const dsRow = db.prepare('SELECT * FROM datasets WHERE id = ?').get(modelRow.dataset_id) as any;
  const settings = getPlatformSettings();

  const logRows = db
    .prepare('SELECT * FROM prediction_logs WHERE deployment_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(depRow.id) as any[];

  const recentLogs: PredictionLogRecord[] = logRows.map((r) => ({
    id: r.id,
    deploymentId: r.deployment_id,
    modelId: r.model_id,
    input: JSON.parse(r.input_json),
    prediction: JSON.parse(r.prediction_json),
    probabilities: r.probabilities_json ? JSON.parse(r.probabilities_json) : undefined,
    actualValue: r.actual_value !== null ? JSON.parse(r.actual_value) : null,
    latencyMs: r.latency_ms,
    createdAt: r.created_at,
  }));

  const latencies = recentLogs.map((l) => l.latencyMs);
  const avgLatencyMs = latencies.length
    ? Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2))
    : 0;
  const sortedLat = [...latencies].sort((a, b) => a - b);
  const p95LatencyMs = sortedLat.length
    ? Number(sortedLat[Math.min(sortedLat.length - 1, Math.floor(sortedLat.length * 0.95))].toFixed(2))
    : 0;

  const latencySeries = [...recentLogs]
    .reverse()
    .slice(-30)
    .map((l, idx) => ({
      index: idx + 1,
      timestamp: new Date(l.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      latencyMs: l.latencyMs,
    }));

  // Feature drift
  const baselineCols: ColumnProfile[] = dsRow ? JSON.parse(dsRow.columns_json) : [];
  const schema = JSON.parse(depRow.feature_schema_json);
  const featureDrifts = computeDriftMetrics(
    baselineCols,
    schema,
    recentLogs.map((l) => l.input),
    settings.driftPsiThreshold
  );
  const maxPsi = featureDrifts.length ? Math.max(...featureDrifts.map((d) => d.psi)) : 0;
  let overallDriftStatus: MonitoringReport['overallDriftStatus'] = 'Insufficient Data';
  if (recentLogs.length >= 3) {
    if (featureDrifts.some((d) => d.status === 'Drift Detected')) overallDriftStatus = 'Drift Detected';
    else if (featureDrifts.some((d) => d.status === 'Moderate')) overallDriftStatus = 'Moderate';
    else overallDriftStatus = 'Nominal';
  }

  // Live performance on labeled predictions
  const modelMetrics = JSON.parse(modelRow.metrics_json);
  const baselineValue = modelMetrics.primaryMetricValue ?? 0;
  const labeled = recentLogs.filter((l) => l.actualValue !== null && l.actualValue !== '');
  let liveValue: number | null = null;
  if (labeled.length > 0) {
    if (depRow.problem_type === 'classification') {
      const correct = labeled.filter((l) => String(l.prediction) === String(l.actualValue)).length;
      liveValue = Number((correct / labeled.length).toFixed(4));
    } else {
      const yT = labeled.map((l) => Number(l.actualValue));
      const yP = labeled.map((l) => Number(l.prediction));
      const meanT = yT.reduce((a, b) => a + b, 0) / yT.length;
      const ssRes = yT.reduce((s, v, i) => s + (v - yP[i]) ** 2, 0);
      const ssTot = yT.reduce((s, v) => s + (v - meanT) ** 2, 0);
      liveValue = ssTot > 1e-9 ? Number((1 - ssRes / ssTot).toFixed(4)) : 1;
    }
  }

  const alertsRows = db
    .prepare('SELECT * FROM monitoring_alerts WHERE deployment_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(depRow.id) as any[];
  const alerts: MonitoringAlertRecord[] = alertsRows.map((a) => ({
    id: a.id,
    deploymentId: a.deployment_id,
    severity: a.severity,
    alertType: a.alert_type,
    featureName: a.feature_name,
    metricValue: a.metric_value,
    threshold: a.threshold,
    message: a.message,
    acknowledged: Boolean(a.acknowledged),
    createdAt: a.created_at,
  }));

  const report: MonitoringReport = {
    deployment: mapDeploymentRow(depRow),
    totalPredictions: depRow.request_count,
    avgLatencyMs,
    p95LatencyMs,
    labeledCount: labeled.length,
    livePerformance: {
      metricName: depRow.problem_type === 'classification' ? 'Live Accuracy' : 'Live R² Score',
      baselineValue,
      liveValue,
      delta: liveValue !== null ? Number((liveValue - baselineValue).toFixed(4)) : null,
    },
    overallDriftStatus,
    maxPsi: Number(maxPsi.toFixed(4)),
    featureDrifts,
    latencySeries,
    recentLogs: recentLogs.slice(0, 25),
    alerts,
  };

  res.json(report);
});

app.post('/api/predictions/:logId/feedback', (req, res) => {
  const { actualValue } = req.body || {};
  if (actualValue === undefined || actualValue === null || String(actualValue).trim() === '') {
    return res.status(400).json({ error: 'Actual label/value cannot be empty.' });
  }
  const existing = db.prepare('SELECT * FROM prediction_logs WHERE id = ?').get(req.params.logId) as any;
  if (!existing) return res.status(404).json({ error: 'Prediction log entry not found.' });

  db.prepare('UPDATE prediction_logs SET actual_value = ? WHERE id = ?').run(
    JSON.stringify(actualValue),
    req.params.logId
  );
  res.json({ updated: true });
});

app.patch('/api/alerts/:id/acknowledge', (req, res) => {
  db.prepare('UPDATE monitoring_alerts SET acknowledged = 1 WHERE id = ?').run(req.params.id);
  res.json({ acknowledged: true });
});

// --- SETTINGS ---
app.get('/api/settings', (_req, res) => {
  res.json(getPlatformSettings());
});

app.put('/api/settings', (req, res) => {
  const body = req.body || {};
  const upsert = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  if (body.driftPsiThreshold !== undefined) {
    const val = Math.max(0.05, Math.min(1.0, Number(body.driftPsiThreshold) || 0.2));
    upsert.run('driftPsiThreshold', String(val));
  }
  if (body.latencyThresholdMs !== undefined) {
    const val = Math.max(10, Math.min(10000, Number(body.latencyThresholdMs) || 250));
    upsert.run('latencyThresholdMs', String(val));
  }
  if (typeof body.mlflowTrackingUri === 'string' && body.mlflowTrackingUri.trim()) {
    upsert.run('mlflowTrackingUri', body.mlflowTrackingUri.trim());
  }
  if (typeof body.databaseBackend === 'string' && body.databaseBackend.trim()) {
    upsert.run('databaseBackend', body.databaseBackend.trim());
  }
  if (body.autoApproveThreshold !== undefined) {
    const val = Math.max(0.1, Math.min(1.0, Number(body.autoApproveThreshold) || 0.8));
    upsert.run('autoApproveThreshold', String(val));
  }
  res.json(getPlatformSettings());
});

// Multer & API error handler
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err) {
    return res.status(400).json({ error: err.message || 'Bad request' });
  }
  next();
});

// ============================================================================
// VITE / STATIC SERVING
// ============================================================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MLOpsFlow AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
