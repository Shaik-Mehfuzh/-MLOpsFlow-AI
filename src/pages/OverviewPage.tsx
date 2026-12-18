import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Boxes,
  Cpu,
  Database,
  FlaskConical,
  Rocket,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client';
import type { NavPage } from '../components/LayoutShell';
import { StatusIndicator, formatTimeAgo } from '../components/StatusText';
import type { DashboardOverview } from '../types/mlops';

interface OverviewPageProps {
  onNavigate: (page: NavPage) => void;
  onQuickStartSample: (type: 'churn' | 'housing') => Promise<void>;
}

export function OverviewPage({ onNavigate, onQuickStartSample }: OverviewPageProps) {
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState<'churn' | 'housing' | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getOverview();
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load dashboard overview');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleLoadSample = async (type: 'churn' | 'housing') => {
    try {
      setSeeding(type);
      await onQuickStartSample(type);
      await load();
    } catch (err: any) {
      setError(err.message || 'Failed to create sample dataset');
    } finally {
      setSeeding(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-80 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  const counts = data?.counts ?? {
    datasets: 0,
    experiments: 0,
    models: 0,
    deployments: 0,
    predictions: 0,
    activeAlerts: 0,
  };

  const chartData = (data?.topModels ?? [])
    .slice(0, 6)
    .reverse()
    .map((m) => ({
      name: `${m.algorithmLabel.split(' ')[0]} v${m.version}`,
      fullName: `${m.name} v${m.version}`,
      testScore: Number((m.metrics.primaryMetricValue * 100).toFixed(1)),
      cvMean: Number((m.metrics.cvMean * 100).toFixed(1)),
    }));

  const kpis: {
    label: string;
    value: number;
    subtext: string;
    page: NavPage;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      label: 'Total Datasets',
      value: counts.datasets,
      subtext: 'Validated & profiled CSVs',
      page: 'datasets',
      icon: Database,
    },
    {
      label: 'Total Experiments',
      value: counts.experiments,
      subtext: 'Tracked MLflow runs',
      page: 'experiments',
      icon: FlaskConical,
    },
    {
      label: 'Trained Models',
      value: counts.models,
      subtext: 'Registered artifacts',
      page: 'registry',
      icon: Boxes,
    },
    {
      label: 'Deployed Models',
      value: counts.deployments,
      subtext: `${counts.predictions.toLocaleString()} predictions · ${counts.activeAlerts} alerts`,
      page: 'deployment',
      icon: Rocket,
    },
  ];

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Top KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.page)}
              className="text-left p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 dark:hover:border-blue-500/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </span>
                <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {kpi.value}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                {kpi.subtext}
              </div>
            </button>
          );
        })}
      </div>

      {/* Empty Workspace Onboarding */}
      {counts.datasets === 0 && (
        <div className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Start Your First End-to-End MLOps Pipeline
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Upload a CSV dataset or load a real benchmark CSV below to inspect missing values, run
              cross-validated AutoML training, register versioned artifacts, deploy a live REST
              endpoint, and monitor feature drift.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={seeding !== null}
              onClick={() => handleLoadSample('churn')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              <span>{seeding === 'churn' ? 'Loading Churn CSV...' : 'Load Telco Churn CSV'}</span>
            </button>
            <button
              type="button"
              disabled={seeding !== null}
              onClick={() => handleLoadSample('housing')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm font-medium transition-colors whitespace-nowrap"
            >
              <span>{seeding === 'housing' ? 'Loading Housing CSV...' : 'Load Housing CSV'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('datasets')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <span>Upload Custom CSV</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Split: Performance Chart + Latest Training Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Model Performance Overview */}
        <section className="xl:col-span-7 p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Model Performance Overview
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Held-out test score vs. K-Fold cross-validation mean (%)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('training')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Launch Training
            </button>
          </div>

          {chartData.length === 0 ? (
            <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
              <Cpu className="w-8 h-8 text-slate-400 mb-2" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No trained models yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                Run Automated Training on an uploaded dataset to compare algorithms and inspect CV
                metrics here.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('training')}
                className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors"
              >
                Go to Automated Training
              </button>
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="testScore" name="Test Score (%)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="cvMean" name="CV Mean (%)" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Latest Training Activity */}
        <section className="xl:col-span-5 p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Latest Training Activity
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Recent AutoML experiment runs persisted in SQLite
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('experiments')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              View All
            </button>
          </div>

          {!data?.recentExperiments.length ? (
            <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
              <FlaskConical className="w-8 h-8 text-slate-400 mb-2" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No experiments logged
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Experiment runs and MLflow run IDs appear here after training.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.recentExperiments.map((exp) => {
                const best = exp.models[0];
                return (
                  <div key={exp.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {exp.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {exp.datasetName} · {exp.models.length} models ·{' '}
                        <span className="font-mono tabular-nums">{exp.durationMs}ms</span>
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      {best && (
                        <div className="font-mono text-xs font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                          {best.metrics.primaryMetricName}:{' '}
                          {(best.metrics.primaryMetricValue * 100).toFixed(1)}%
                        </div>
                      )}
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {formatTimeAgo(exp.createdAt)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Active Deployments Strip */}
      <section className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Active Prediction Endpoints
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live REST inference endpoints serving registered models
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('deployment')}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            Manage Endpoints
          </button>
        </div>

        {!data?.recentDeployments.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No models deployed yet. Train and approve a model, then deploy it from the Model
            Registry.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4">Model</th>
                  <th className="py-2.5 pr-4">Endpoint</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4 text-right">Requests</th>
                  <th className="py-2.5 text-right">Avg Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {data.recentDeployments.map((dep) => (
                  <tr key={dep.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {dep.modelName} <span className="text-slate-400 font-mono text-xs">v{dep.modelVersion}</span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {dep.endpointPath}
                    </td>
                    <td className="py-2.5 pr-4">
                      <StatusIndicator status={dep.status} />
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                      {dep.requestCount}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {dep.avgLatencyMs.toFixed(2)} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
