import { useEffect, useState } from 'react';
import {
  Activity,
  Copy,
  Pause,
  Play,
  Rocket,
  Send,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '../api/client';
import type { NavPage } from '../components/LayoutShell';
import { StatusIndicator, formatTimeAgo } from '../components/StatusText';
import type { DeploymentRecord } from '../types/mlops';

export function DeploymentPage({
  initialDeploymentId,
  onNavigate,
  onSelectForMonitoring,
}: {
  initialDeploymentId: string | null;
  onNavigate: (p: NavPage) => void;
  onSelectForMonitoring: (deploymentId: string) => void;
}) {
  const [deployments, setDeployments] = useState<DeploymentRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialDeploymentId);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [predictionResult, setPredictionResult] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [predicting, setPredicting] = useState(false);
  const [simulating, setSimulating] = useState<'nominal' | 'drifted' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = async (preferId?: string | null) => {
    try {
      setLoading(true);
      const list = await api.getDeployments();
      setDeployments(list);
      const target =
        (preferId && list.find((d) => d.id === preferId)) ||
        (selectedId && list.find((d) => d.id === selectedId)) ||
        list[0];
      if (target) {
        setSelectedId(target.id);
        initForm(target);
      } else {
        setSelectedId(null);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load deployments');
    } finally {
      setLoading(false);
    }
  };

  const initForm = (dep: DeploymentRecord) => {
    const defaults: Record<string, string> = {};
    for (const f of dep.featureSchema) {
      defaults[f.name] = String(f.defaultValue ?? '');
    }
    setFormValues(defaults);
    setPredictionResult(null);
  };

  useEffect(() => {
    load(initialDeploymentId);
  }, [initialDeploymentId]);

  const activeDep = deployments.find((d) => d.id === selectedId) ?? null;

  const handleToggleStatus = async (dep: DeploymentRecord) => {
    try {
      setError(null);
      const next = dep.status === 'Active' ? 'Paused' : 'Active';
      const updated = await api.toggleDeploymentStatus(dep.id, next);
      setDeployments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    } catch (err: any) {
      setError(err.message || 'Failed to update deployment status');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      setError(null);
      await api.deleteDeployment(id);
      const next = deployments.filter((d) => d.id !== id);
      setDeployments(next);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
        if (next[0]) initForm(next[0]);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to remove deployment');
    }
  };

  const handlePredict = async () => {
    if (!activeDep) return;
    try {
      setPredicting(true);
      setError(null);

      // Parse & validate client-side + server-side
      const payloadFeatures: Record<string, string | number> = {};
      for (const f of activeDep.featureSchema) {
        const raw = formValues[f.name] ?? '';
        if (raw.trim() === '') {
          throw new Error(`Feature "${f.name}" is required.`);
        }
        if (f.type === 'numerical') {
          const num = Number(raw);
          if (!Number.isFinite(num)) {
            throw new Error(`Feature "${f.name}" must be a valid number.`);
          }
          payloadFeatures[f.name] = num;
        } else {
          payloadFeatures[f.name] = raw;
        }
      }

      const res = await api.predict(activeDep.id, payloadFeatures);
      setPredictionResult(res);
      // Refresh counts
      const list = await api.getDeployments();
      setDeployments(list);
    } catch (err: any) {
      setError(err.message || 'Prediction request failed');
    } finally {
      setPredicting(false);
    }
  };

  const handleSimulateBatch = async (mode: 'nominal' | 'drifted') => {
    if (!activeDep) return;
    try {
      setSimulating(mode);
      setError(null);
      await api.simulateTraffic(activeDep.id, mode, 12);
      const list = await api.getDeployments();
      setDeployments(list);
      onSelectForMonitoring(activeDep.id);
    } catch (err: any) {
      setError(err.message || 'Failed to send inference batch');
    } finally {
      setSimulating(null);
    }
  };

  if (loading) {
    return (
      <div className="h-72 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
    );
  }

  if (deployments.length === 0) {
    return (
      <div className="p-10 text-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <Rocket className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
          No active model deployments
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Approve and deploy a model from the Model Registry to generate a REST prediction API.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('registry')}
          className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
        >
          Open Model Registry
        </button>
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const samplePayload = JSON.stringify(
    {
      features: Object.fromEntries(
        (activeDep?.featureSchema ?? []).map((f) => [
          f.name,
          f.type === 'numerical' ? Number(formValues[f.name] || f.defaultValue || 0) : formValues[f.name] || f.defaultValue,
        ])
      ),
    },
    null,
    2
  );
  const curlExample = activeDep
    ? `curl -X POST "${origin}${activeDep.endpointPath}" \\\n  -H "Content-Type: application/json" \\\n  -d '${samplePayload.replace(/\n/g, ' ')}'`
    : '';

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Deployed Endpoints List */}
        <aside className="xl:col-span-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 self-start">
          <div className="px-4 py-3.5">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Deployed Endpoints ({deployments.length})
            </h2>
          </div>
          {deployments.map((dep) => {
            const active = dep.id === activeDep?.id;
            return (
              <div
                key={dep.id}
                onClick={() => {
                  setSelectedId(dep.id);
                  initForm(dep);
                }}
                className={`px-4 py-3.5 cursor-pointer space-y-2 transition-colors ${
                  active
                    ? 'bg-blue-50/70 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {dep.modelName}{' '}
                      <span className="font-mono text-xs text-slate-400">v{dep.modelVersion}</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {dep.algorithmLabel} · Target: {dep.targetColumn}
                    </p>
                  </div>
                  <StatusIndicator status={dep.status} />
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  <span>
                    {dep.requestCount} reqs · {dep.avgLatencyMs.toFixed(1)}ms
                  </span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(dep)}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                      title={dep.status === 'Active' ? 'Pause endpoint' : 'Activate endpoint'}
                    >
                      {dep.status === 'Active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(dep.id)}
                      className="p-1 rounded hover:text-rose-600"
                      title="Remove deployment"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </aside>

        {/* Interactive Prediction Tester & API Reference */}
        {activeDep && (
          <div className="xl:col-span-8 space-y-6">
            <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Interactive Inference Tester
                  </h2>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    POST {activeDep.endpointPath} · Last called: {formatTimeAgo(activeDep.lastCalledAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={simulating !== null || activeDep.status !== 'Active'}
                    onClick={() => handleSimulateBatch('nominal')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium"
                  >
                    <Zap className="w-3.5 h-3.5 text-blue-600" />
                    <span>{simulating === 'nominal' ? 'Sending...' : 'Send 12 Nominal Reqs'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={simulating !== null || activeDep.status !== 'Active'}
                    onClick={() => handleSimulateBatch('drifted')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium"
                  >
                    <Activity className="w-3.5 h-3.5 text-amber-600" />
                    <span>{simulating === 'drifted' ? 'Sending...' : 'Send 12 Drifted Reqs'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectForMonitoring(activeDep.id);
                      onNavigate('monitoring');
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    View Monitoring
                  </button>
                </div>
              </div>

              {/* Feature Inputs Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {activeDep.featureSchema.map((field) => (
                  <div key={field.name}>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {field.name}{' '}
                      <span className="text-[11px] font-mono text-slate-400">
                        ({field.type === 'numerical' ? 'number' : 'category'})
                      </span>
                    </label>
                    {field.type === 'categorical' && field.categories?.length ? (
                      <select
                        value={formValues[field.name] ?? ''}
                        onChange={(e) =>
                          setFormValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {field.categories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="number"
                        step="any"
                        value={formValues[field.name] ?? ''}
                        onChange={(e) =>
                          setFormValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={predicting || activeDep.status !== 'Active'}
                  onClick={handlePredict}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors"
                >
                  <Send className="w-4 h-4" />
                  <span>{predicting ? 'Running Inference...' : 'Run Prediction'}</span>
                </button>
              </div>

              {predictionResult && (
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Predicted {predictionResult.targetColumn}
                    </span>
                    <span className="font-mono text-xs text-emerald-600 dark:text-emerald-400 tabular-nums">
                      Latency: {predictionResult.latencyMs} ms · ID: {predictionResult.predictionId}
                    </span>
                  </div>
                  <div className="font-mono text-2xl font-bold text-blue-600 dark:text-blue-400">
                    {String(predictionResult.prediction)}
                  </div>
                  {predictionResult.probabilities && (
                    <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                      Class Probabilities:{' '}
                      {Object.entries(predictionResult.probabilities)
                        .map(([k, v]) => `${k}: ${(Number(v) * 100).toFixed(1)}%`)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* REST API Request & Response Examples */}
            <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  REST API Request & Response Reference
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(curlExample);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'Copied cURL' : 'Copy cURL'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Request Example (cURL)
                  </p>
                  <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
                    {curlExample}
                  </pre>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Response JSON
                  </p>
                  <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
                    {JSON.stringify(
                      predictionResult ?? {
                        predictionId: 'pred_example',
                        deploymentId: activeDep.id,
                        modelName: activeDep.modelName,
                        modelVersion: activeDep.modelVersion,
                        targetColumn: activeDep.targetColumn,
                        prediction: activeDep.problemType === 'classification' ? 'Yes' : 342.5,
                        latencyMs: 1.4,
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
