export type ProblemType = 'classification' | 'regression';
export type ModelStatus = 'Staging' | 'Approved' | 'Deployed' | 'Archived';
export type DeploymentStatus = 'Active' | 'Paused';

export interface HistogramBin {
  label: string;
  count: number;
  proportion: number;
  min?: number;
  max?: number;
}

export interface ColumnProfile {
  name: string;
  inferredType: 'numerical' | 'categorical';
  missingCount: number;
  missingPct: number;
  uniqueCount: number;
  mean?: number;
  std?: number;
  min?: number;
  max?: number;
  median?: number;
  topValues?: { value: string; count: number }[];
  histogram: HistogramBin[];
}

export interface DatasetRecord {
  id: string;
  name: string;
  filename: string;
  rowCount: number;
  colCount: number;
  duplicateCount: number;
  missingTotal: number;
  targetColumn: string;
  problemType: ProblemType;
  columns: ColumnProfile[];
  previewRows: Record<string, string | number | null>[];
  createdAt: string;
}

export interface ModelMetrics {
  // Classification
  accuracy?: number;
  precision?: number;
  recall?: number;
  f1Score?: number;
  rocAuc?: number;
  confusionMatrix?: {
    labels: string[];
    matrix: number[][];
  };
  // Regression
  r2?: number;
  rmse?: number;
  mae?: number;
  mape?: number;
  // Cross-validation
  cvMean: number;
  cvStd: number;
  cvScores: number[];
  primaryMetricName: string;
  primaryMetricValue: number;
}

export interface FeatureSchemaItem {
  name: string;
  type: 'numerical' | 'categorical';
  required: boolean;
  defaultValue: string | number;
  min?: number;
  max?: number;
  mean?: number;
  categories?: string[];
}

export interface FeatureImportanceItem {
  feature: string;
  importance: number;
}

export interface TrainedModelSummary {
  id: string;
  experimentId: string;
  datasetId: string;
  datasetName?: string;
  name: string;
  version: number;
  algorithm: string;
  algorithmLabel: string;
  problemType: ProblemType;
  targetColumn: string;
  status: ModelStatus;
  hyperparameters: Record<string, string | number>;
  metrics: ModelMetrics;
  featureSchema: FeatureSchemaItem[];
  featureImportance: FeatureImportanceItem[];
  trainingTimeMs: number;
  createdAt: string;
}

export interface ExperimentRecord {
  id: string;
  name: string;
  datasetId: string;
  datasetName: string;
  targetColumn: string;
  problemType: ProblemType;
  mlflowRunId: string;
  mlflowExperimentId: string;
  testSize: number;
  cvFolds: number;
  status: 'Completed' | 'Failed';
  durationMs: number;
  createdAt: string;
  models: TrainedModelSummary[];
}

export interface DeploymentRecord {
  id: string;
  modelId: string;
  modelName: string;
  modelVersion: number;
  algorithmLabel: string;
  problemType: ProblemType;
  targetColumn: string;
  endpointPath: string;
  status: DeploymentStatus;
  requestCount: number;
  avgLatencyMs: number;
  featureSchema: FeatureSchemaItem[];
  createdAt: string;
  lastCalledAt: string | null;
}

export interface PredictionLogRecord {
  id: string;
  deploymentId: string;
  modelId: string;
  input: Record<string, string | number>;
  prediction: string | number;
  probabilities?: Record<string, number>;
  actualValue: string | number | null;
  latencyMs: number;
  createdAt: string;
}

export interface FeatureDriftMetric {
  feature: string;
  type: 'numerical' | 'categorical';
  psi: number;
  meanShiftZ?: number;
  referenceMean?: number;
  currentMean?: number;
  status: 'Nominal' | 'Moderate' | 'Drift Detected';
}

export interface MonitoringAlertRecord {
  id: string;
  deploymentId: string;
  severity: 'Warning' | 'Critical';
  alertType: 'DataDrift' | 'LatencySpike' | 'PerformanceDrop';
  featureName: string | null;
  metricValue: number;
  threshold: number;
  message: string;
  acknowledged: boolean;
  createdAt: string;
}

export interface MonitoringReport {
  deployment: DeploymentRecord;
  totalPredictions: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  labeledCount: number;
  livePerformance: {
    metricName: string;
    baselineValue: number;
    liveValue: number | null;
    delta: number | null;
  };
  overallDriftStatus: 'Nominal' | 'Moderate' | 'Drift Detected' | 'Insufficient Data';
  maxPsi: number;
  featureDrifts: FeatureDriftMetric[];
  latencySeries: { timestamp: string; latencyMs: number; index: number }[];
  recentLogs: PredictionLogRecord[];
  alerts: MonitoringAlertRecord[];
}

export interface PlatformSettings {
  driftPsiThreshold: number;
  latencyThresholdMs: number;
  mlflowTrackingUri: string;
  databaseBackend: string;
  autoApproveThreshold: number;
}

export interface DashboardOverview {
  counts: {
    datasets: number;
    experiments: number;
    models: number;
    deployments: number;
    predictions: number;
    activeAlerts: number;
  };
  recentExperiments: ExperimentRecord[];
  topModels: TrainedModelSummary[];
  recentDeployments: DeploymentRecord[];
}
