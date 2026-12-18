import type {
  DashboardOverview,
  DatasetRecord,
  DeploymentRecord,
  ExperimentRecord,
  MonitoringReport,
  PlatformSettings,
  ProblemType,
  TrainedModelSummary,
} from '../types/mlops';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }
  return data as T;
}

export const api = {
  getOverview: () => request<DashboardOverview>('/api/overview'),

  getDatasets: () => request<DatasetRecord[]>('/api/datasets'),

  uploadDataset: (file: File, name?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (name) form.append('name', name);
    return request<DatasetRecord>('/api/datasets/upload', {
      method: 'POST',
      body: form,
    });
  },

  loadSampleDataset: (sampleType: 'churn' | 'housing') =>
    request<DatasetRecord>('/api/datasets/sample', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sampleType }),
    }),

  updateDatasetTarget: (id: string, targetColumn: string, problemType: ProblemType) =>
    request<DatasetRecord>(`/api/datasets/${id}/target`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetColumn, problemType }),
    }),

  deleteDataset: (id: string) =>
    request<{ deleted: boolean }>(`/api/datasets/${id}`, { method: 'DELETE' }),

  getAlgorithms: () =>
    request<
      Record<
        ProblemType,
        { id: string; label: string; description: string; defaultHyperparams: Record<string, string | number> }[]
      >
    >('/api/algorithms'),

  runTraining: (payload: {
    datasetId: string;
    experimentName: string;
    targetColumn: string;
    problemType: ProblemType;
    algorithms: string[];
    testSize: number;
    cvFolds: number;
  }) =>
    request<{ experiment: ExperimentRecord }>('/api/training/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getExperiments: () => request<ExperimentRecord[]>('/api/experiments'),

  deleteExperiment: (id: string) =>
    request<{ deleted: boolean }>(`/api/experiments/${id}`, { method: 'DELETE' }),

  getModels: () => request<TrainedModelSummary[]>('/api/models'),

  updateModelStatus: (id: string, status: TrainedModelSummary['status']) =>
    request<TrainedModelSummary>(`/api/models/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }),

  getDeployments: () => request<DeploymentRecord[]>('/api/deployments'),

  deployModel: (modelId: string) =>
    request<DeploymentRecord>('/api/deployments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId }),
    }),

  toggleDeploymentStatus: (id: string, status: 'Active' | 'Paused') =>
    request<DeploymentRecord>(`/api/deployments/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }),

  deleteDeployment: (id: string) =>
    request<{ deleted: boolean }>(`/api/deployments/${id}`, { method: 'DELETE' }),

  predict: (deploymentId: string, features: Record<string, string | number>) =>
    request<{
      predictionId: string;
      deploymentId: string;
      modelName: string;
      modelVersion: number;
      targetColumn: string;
      prediction: string | number;
      probabilities: Record<string, number> | null;
      latencyMs: number;
      timestamp: string;
    }>(`/api/deployments/${deploymentId}/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ features }),
    }),

  simulateTraffic: (deploymentId: string, mode: 'nominal' | 'drifted', count = 12) =>
    request<{ processed: number; mode: string; alertsCreated: number }>(
      `/api/deployments/${deploymentId}/simulate-traffic`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, count }),
      }
    ),

  getMonitoringReport: (deploymentId: string) =>
    request<MonitoringReport>(`/api/monitoring/${deploymentId}`),

  submitPredictionFeedback: (logId: string, actualValue: string | number) =>
    request<{ updated: boolean }>(`/api/predictions/${logId}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actualValue }),
    }),

  acknowledgeAlert: (alertId: string) =>
    request<{ acknowledged: boolean }>(`/api/alerts/${alertId}/acknowledge`, {
      method: 'PATCH',
    }),

  getSettings: () => request<PlatformSettings>('/api/settings'),

  saveSettings: (settings: Partial<PlatformSettings>) =>
    request<PlatformSettings>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    }),
};
