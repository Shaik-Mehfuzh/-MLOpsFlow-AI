import { useEffect, useState } from 'react';
import { Activity, Check, RefreshCw } from 'lucide-react';
import {
  Area,
  AreaChart,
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
import type { DeploymentRecord, MonitoringReport } from '../types/mlops';

export function MonitoringPage({
  initialDeploymentId,
  onNavigate,
}: {
  initialDeploymentId: string | null;
  onNavigate: (p: NavPage) => void;
}) {
  const [deployments, setDeployments] = useState<DeploymentRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialDeploymentId);
  const [report, setReport] = useState<MonitoringReport | null>(null);
  const [feedbackDraft, setFeedbackDraft] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = async (depId: string) => {
    try {
      setLoading(true);
      setError(null);
      const rep = await api.getMonitoringReport(depId);
      setReport(rep);
    } catch (err: any) {
      setError(err.message || 'Failed to load monitoring telemetry');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const list = await api.getDeployments();
        setDeployments(list);
        const target =
          (initialDeploymentId && list.find((d) => d.id === initialDeploymentId)) || list[0];
        if (target) {
          setSelectedId(target.id);
          await loadReport(target.id);
        } else {
          setLoading(false);
        }
      } catch (err: any) {
        setError(err.message || 'Failed to load deployments');
        setLoading(false);
      }
    })();
  }, [initialDeploymentId]);

  const handleSaveFeedback = async (logId: string) => {
    const val = feedbackDraft[logId];
    if (!val || !val.trim()) return;
    try {
      await api.submitPredictionFeedback(logId, val.trim());
      if (selectedId) await loadReport(selectedId);
    } catch (err: any) {
      setError(err.message || 'Failed to save ground truth label');
    }
  };

  const handleAckAlert = async (alertId: string) => {
    try {
      await api.acknowledgeAlert(alertId);
      if (selectedId) await loadReport(selectedId);
    } catch (err: any) {
      setError(err.message || 'Failed to acknowledge alert');
    }
  };

  if (deployments.length === 0 && !loading) {
    return (
      <div className="p-10 text-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <Activity className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
          No deployments available to monitor
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Deploy a trained model first to track request latency, feature drift (PSI), and live
          ground-truth performance.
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

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Endpoint Selector Bar */}
      <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Monitored Endpoint:
          </label>
          <select
            value={selectedId ?? ''}
            onChange={(e) => {
              setSelectedId(e.target.value);
              loadReport(e.target.value);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
          >
            {deployments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.modelName} v{d.modelVersion} ({d.requestCount} requests)
              </option>
            ))}
          </select>
        </div>
        {selectedId && (
          <button
            type="button"
            onClick={() => loadReport(selectedId)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Telemetry</span>
          </button>
        )}
      </div>

      {loading && !report ? (
        <div className="h-72 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : (
        report && (
          <>
            {/* Monitoring KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">Total Requests</span>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
                  {report.totalPredictions}
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {report.labeledCount} labeled ground-truth
                </div>
              </div>

              <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">Latency (Avg / P95)</span>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
                  {report.avgLatencyMs.toFixed(1)} ms
                </div>
                <div className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  P95: {report.p95LatencyMs.toFixed(1)} ms
                </div>
              </div>

              <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">Feature Data Drift</span>
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="font-mono text-2xl font-semibold tabular-nums">
                    {report.maxPsi.toFixed(3)}
                  </span>
                  <StatusIndicator status={report.overallDriftStatus} />
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Max PSI across {report.featureDrifts.length} features
                </div>
              </div>

              <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {report.livePerformance.metricName}
                </span>
                <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
                  {report.livePerformance.liveValue !== null
                    ? `${(report.livePerformance.liveValue * 100).toFixed(1)}%`
                    : 'Awaiting labels'}
                </div>
                <div className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  Baseline test: {(report.livePerformance.baselineValue * 100).toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Latency & Drift Charts */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <section className="xl:col-span-6 p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                  Inference Latency Trend (ms)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                  Per-request execution time across recent predictions
                </p>
                {report.latencySeries.length === 0 ? (
                  <p className="text-xs text-slate-500 py-14 text-center">
                    Send prediction requests from the Deployment tab to record latency telemetry.
                  </p>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={report.latencySeries} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" />
                        <XAxis dataKey="timestamp" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            borderColor: '#334155',
                            borderRadius: '8px',
                            color: '#f8fafc',
                            fontSize: '12px',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="latencyMs"
                          name="Latency (ms)"
                          stroke="#2563eb"
                          fill="#2563eb"
                          fillOpacity={0.18}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>

              <section className="xl:col-span-6 p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                  Feature Population Stability Index (PSI)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                  Compares live inference inputs against training dataset baseline distributions
                </p>
                {report.featureDrifts.length === 0 ? (
                  <p className="text-xs text-slate-500 py-14 text-center">
                    At least 3 prediction requests are required to compute feature drift PSI.
                  </p>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={report.featureDrifts} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" />
                        <XAxis dataKey="feature" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            borderColor: '#334155',
                            borderRadius: '8px',
                            color: '#f8fafc',
                            fontSize: '12px',
                          }}
                        />
                        <Bar dataKey="psi" name="PSI" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>
            </div>

            {/* Feature Drift Table & Alerts */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <section className="xl:col-span-7 p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                  Feature Drift Breakdown
                </h3>
                {report.featureDrifts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Waiting for at least 3 live predictions to compute drift statistics.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-3">Feature</th>
                          <th className="py-2 pr-3 text-right">PSI</th>
                          <th className="py-2 pr-3 text-right">Ref Mean</th>
                          <th className="py-2 pr-3 text-right">Live Mean</th>
                          <th className="py-2 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {report.featureDrifts.map((fd) => (
                          <tr key={fd.feature}>
                            <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                              {fd.feature}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">
                              {fd.psi.toFixed(4)}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">
                              {fd.referenceMean !== undefined ? fd.referenceMean.toFixed(2) : '—'}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">
                              {fd.currentMean !== undefined ? fd.currentMean.toFixed(2) : '—'}
                            </td>
                            <td className="py-2 text-right">
                              <StatusIndicator status={fd.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="xl:col-span-5 p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                  Monitoring Alerts ({report.alerts.length})
                </h3>
                {report.alerts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No threshold alerts triggered for this deployment.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
                    {report.alerts.map((a) => (
                      <div key={a.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                        <div className="space-y-0.5">
                          <StatusIndicator status={a.severity} />
                          <p className="text-xs text-slate-700 dark:text-slate-300">{a.message}</p>
                          <p className="text-[11px] text-slate-400">{formatTimeAgo(a.createdAt)}</p>
                        </div>
                        {!a.acknowledged && (
                          <button
                            type="button"
                            onClick={() => handleAckAlert(a.id)}
                            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                          >
                            Acknowledge
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Prediction Logs & Ground Truth Feedback */}
            <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                Prediction Audit Log & Ground-Truth Feedback
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                Submit actual observed outcomes below to compute live production performance against
                baseline test scores
              </p>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3">Time</th>
                      <th className="py-2 pr-3">Input Payload</th>
                      <th className="py-2 pr-3">Prediction</th>
                      <th className="py-2 pr-3 text-right">Latency</th>
                      <th className="py-2 text-right">Actual Label / Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {report.recentLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-500 dark:text-slate-400">
                          {formatTimeAgo(log.createdAt)}
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 max-w-xs truncate">
                          {JSON.stringify(log.input)}
                        </td>
                        <td className="py-2 pr-3 font-mono font-semibold text-blue-600 dark:text-blue-400">
                          {String(log.prediction)}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">
                          {log.latencyMs.toFixed(2)} ms
                        </td>
                        <td className="py-2 text-right">
                          {log.actualValue !== null ? (
                            <span className="font-mono text-emerald-600 dark:text-emerald-400">
                              {String(log.actualValue)}
                            </span>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="text"
                                value={feedbackDraft[log.id] ?? ''}
                                onChange={(e) =>
                                  setFeedbackDraft((prev) => ({ ...prev, [log.id]: e.target.value }))
                                }
                                placeholder="Actual value"
                                className="w-24 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveFeedback(log.id)}
                                className="p-1 rounded bg-blue-600 hover:bg-blue-700 text-white"
                                title="Record ground truth"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )
      )}
    </div>
  );
}
