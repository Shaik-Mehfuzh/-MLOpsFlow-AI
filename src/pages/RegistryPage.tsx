import { useEffect, useState } from 'react';
import { Archive, Boxes, CheckCircle2, Download, Rocket, Search } from 'lucide-react';
import { api } from '../api/client';
import type { NavPage } from '../components/LayoutShell';
import { StatusIndicator, formatTimeAgo } from '../components/StatusText';
import type { ModelStatus, TrainedModelSummary } from '../types/mlops';

export function RegistryPage({
  onNavigate,
  onDeployed,
}: {
  onNavigate: (p: NavPage) => void;
  onDeployed: (deploymentId: string) => void;
}) {
  const [models, setModels] = useState<TrainedModelSummary[]>([]);
  const [filter, setFilter] = useState<'All' | ModelStatus>('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      const list = await api.getModels();
      setModels(list);
    } catch (err: any) {
      setError(err.message || 'Failed to load model registry');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleStatusChange = async (model: TrainedModelSummary, nextStatus: ModelStatus) => {
    try {
      setBusyId(model.id);
      setError(null);
      const updated = await api.updateModelStatus(model.id, nextStatus);
      setModels((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setMsg(`${model.name} v${model.version} marked as ${nextStatus}.`);
    } catch (err: any) {
      setError(err.message || 'Failed to update model status');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeploy = async (model: TrainedModelSummary) => {
    try {
      setBusyId(model.id);
      setError(null);
      const dep = await api.deployModel(model.id);
      setModels((prev) => prev.map((m) => (m.id === model.id ? { ...m, status: 'Deployed' } : m)));
      setMsg(`Deployed ${model.name} v${model.version} to ${dep.endpointPath}.`);
      onDeployed(dep.id);
    } catch (err: any) {
      setError(err.message || 'Failed to deploy model');
    } finally {
      setBusyId(null);
    }
  };

  const filtered = models.filter((m) => {
    if (filter !== 'All' && m.status !== filter) return false;
    if (
      search &&
      !m.name.toLowerCase().includes(search.toLowerCase()) &&
      !m.algorithmLabel.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  if (loading) {
    return (
      <div className="h-72 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
    );
  }

  if (models.length === 0) {
    return (
      <div className="p-10 text-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <Boxes className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
          Model Registry is empty
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Trained models are automatically versioned and registered here after Automated Training.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('training')}
          className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
        >
          Train First Model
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
      {msg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{msg}</span>
          <button
            type="button"
            onClick={() => onNavigate('deployment')}
            className="text-xs font-medium underline whitespace-nowrap"
          >
            Go to Deployment
          </button>
        </div>
      )}

      <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1">
            {(['All', 'Approved', 'Deployed', 'Staging', 'Archived'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search model or algorithm..."
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4">Model Name</th>
                <th className="py-2.5 pr-4">Version</th>
                <th className="py-2.5 pr-4">Algorithm · Task</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4 text-right">Primary Metric</th>
                <th className="py-2.5 pr-4 text-right">CV Mean</th>
                <th className="py-2.5 pr-4 text-right">Registered</th>
                <th className="py-2.5 text-right">Lifecycle Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                    {m.name}
                    <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                      Target: {m.targetColumn}
                    </div>
                  </td>
                  <td className="py-3 pr-4 font-mono">v{m.version}</td>
                  <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">
                    {m.algorithmLabel} · <span className="capitalize">{m.problemType}</span>
                  </td>
                  <td className="py-3 pr-4">
                    <StatusIndicator status={m.status} />
                  </td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                    {m.metrics.primaryMetricName}: {(m.metrics.primaryMetricValue * 100).toFixed(1)}%
                  </td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums">
                    {(m.metrics.cvMean * 100).toFixed(1)}%
                  </td>
                  <td className="py-3 pr-4 text-right text-slate-500 dark:text-slate-400">
                    {formatTimeAgo(m.createdAt)}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {m.status !== 'Approved' && m.status !== 'Deployed' && (
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleStatusChange(m, 'Approved')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
                          title="Approve model"
                        >
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Approve</span>
                        </button>
                      )}
                      {m.status !== 'Archived' && (
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleDeploy(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium transition-colors"
                        >
                          <Rocket className="w-3 h-3" />
                          <span>{m.status === 'Deployed' ? 'Open Endpoint' : 'Deploy'}</span>
                        </button>
                      )}
                      {m.status !== 'Archived' ? (
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleStatusChange(m, 'Archived')}
                          className="p-1.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Archive model"
                          aria-label={`Archive ${m.name} v${m.version}`}
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleStatusChange(m, 'Staging')}
                          className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Restore
                        </button>
                      )}
                      <a
                        href={`/api/models/${m.id}/artifact`}
                        download
                        className="p-1.5 rounded text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Download serialized artifact JSON"
                        aria-label={`Download ${m.name} v${m.version}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
