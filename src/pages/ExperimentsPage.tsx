import { useEffect, useState } from 'react';
import { FlaskConical, Search, Trash2 } from 'lucide-react';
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
import type { ExperimentRecord } from '../types/mlops';

export function ExperimentsPage({ onNavigate }: { onNavigate: (p: NavPage) => void }) {
  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);
  const [selectedExpId, setSelectedExpId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      const list = await api.getExperiments();
      setExperiments(list);
      if (list.length > 0 && !selectedExpId) {
        setSelectedExpId(list[0].id);
        setCompareIds(list.slice(0, 3).map((e) => e.id));
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load experiments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleDelete = async (id: string) => {
    try {
      await api.deleteExperiment(id);
      const next = experiments.filter((e) => e.id !== id);
      setExperiments(next);
      setCompareIds((prev) => prev.filter((c) => c !== id));
      if (selectedExpId === id) setSelectedExpId(next[0]?.id ?? null);
    } catch (err: any) {
      setError(err.message || 'Failed to delete experiment');
    }
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 5 ? [...prev, id] : prev
    );
  };

  const filtered = experiments.filter(
    (e) =>
      e.name.toLowerCase().includes(search.toLowerCase()) ||
      e.datasetName.toLowerCase().includes(search.toLowerCase()) ||
      e.mlflowRunId.toLowerCase().includes(search.toLowerCase())
  );

  const activeExp = experiments.find((e) => e.id === selectedExpId) ?? filtered[0] ?? null;

  const compareChartData = experiments
    .filter((e) => compareIds.includes(e.id) && e.models.length > 0)
    .map((e) => {
      const best = e.models[0];
      return {
        name: e.name.slice(0, 18),
        bestScore: Number((best.metrics.primaryMetricValue * 100).toFixed(2)),
        cvMean: Number((best.metrics.cvMean * 100).toFixed(2)),
      };
    });

  if (loading) {
    return (
      <div className="h-72 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
    );
  }

  if (experiments.length === 0) {
    return (
      <div className="p-10 text-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <FlaskConical className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
          No experiments recorded yet
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Train models in Automated Training to log MLflow-style run IDs, hyperparameters, and
          metrics.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('training')}
          className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
        >
          Start Training Run
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Search & Experiment History Table */}
      <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Experiment Tracking History
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Check boxes to compare top-performing models across experiments
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter name, dataset, run ID..."
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3">Compare</th>
                <th className="py-2 pr-4">Experiment</th>
                <th className="py-2 pr-4">MLflow Run ID</th>
                <th className="py-2 pr-4">Dataset · Target</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4 text-right">Best Metric</th>
                <th className="py-2 pr-4 text-right">Duration</th>
                <th className="py-2 pr-4 text-right">Timestamp</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((exp) => {
                const best = exp.models[0];
                const isSelected = exp.id === activeExp?.id;
                return (
                  <tr
                    key={exp.id}
                    onClick={() => setSelectedExpId(exp.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 pr-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={compareIds.includes(exp.id)}
                        onChange={() => toggleCompare(exp.id)}
                        className="accent-blue-600 rounded"
                        aria-label={`Compare ${exp.name}`}
                      />
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                      {exp.name}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-500 dark:text-slate-400">
                      {exp.mlflowRunId.slice(0, 12)}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300">
                      {exp.datasetName} · <span className="font-mono">{exp.targetColumn}</span>
                    </td>
                    <td className="py-2.5 pr-4">
                      <StatusIndicator status={exp.status} />
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                      {best
                        ? `${best.metrics.primaryMetricName}: ${(best.metrics.primaryMetricValue * 100).toFixed(1)}%`
                        : '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                      {exp.durationMs}ms
                    </td>
                    <td className="py-2.5 pr-4 text-right text-slate-500 dark:text-slate-400">
                      {formatTimeAgo(exp.createdAt)}
                    </td>
                    <td className="py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => handleDelete(exp.id)}
                        className="p-1 rounded text-slate-400 hover:text-rose-600 transition-colors"
                        title="Delete experiment"
                        aria-label={`Delete ${exp.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Side-by-Side Comparison Chart + Selected Run Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-5 p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
            Cross-Experiment Comparison
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Comparing {compareChartData.length} checked experiment runs
          </p>
          {compareChartData.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-12 text-center">
              Check one or more experiments above to compare them.
            </p>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={compareChartData} margin={{ top: 4, right: 8, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="bestScore" name="Best Test (%)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="cvMean" name="CV Mean (%)" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Detailed Run & Hyperparameters Inspector */}
        {activeExp && (
          <section className="xl:col-span-7 p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Run Details: {activeExp.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                  mlflow_exp_id={activeExp.mlflowExperimentId} · run_id={activeExp.mlflowRunId} · split=
                  {Math.round((1 - activeExp.testSize) * 100)}/{Math.round(activeExp.testSize * 100)} · cv={activeExp.cvFolds}
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {activeExp.models.map((m) => (
                <div key={m.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-white">
                      {m.algorithmLabel}{' '}
                      <span className="font-mono text-xs text-slate-400">v{m.version}</span>
                    </span>
                    <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                      <span className="text-blue-600 dark:text-blue-400 font-semibold">
                        {m.metrics.primaryMetricName}: {(m.metrics.primaryMetricValue * 100).toFixed(2)}%
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        CV: [{m.metrics.cvScores.map((s) => (s * 100).toFixed(1)).join(', ')}]%
                      </span>
                    </div>
                  </div>
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
                    Hyperparameters:{' '}
                    {Object.entries(m.hyperparameters)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(' · ')}
                  </div>
                  {m.metrics.confusionMatrix && (
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Confusion Matrix ({m.metrics.confusionMatrix.labels.join(' / ')}):{' '}
                      <span className="font-mono">
                        {JSON.stringify(m.metrics.confusionMatrix.matrix)}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
