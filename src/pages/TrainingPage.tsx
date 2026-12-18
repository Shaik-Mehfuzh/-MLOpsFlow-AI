import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Play,
  Rocket,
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
import { StatusIndicator } from '../components/StatusText';
import type {
  DatasetRecord,
  ExperimentRecord,
  ProblemType,
  TrainedModelSummary,
} from '../types/mlops';

interface TrainingPageProps {
  initialDatasetId: string | null;
  onNavigate: (page: NavPage) => void;
}

export function TrainingPage({ initialDatasetId, onNavigate }: TrainingPageProps) {
  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [algorithmsCatalog, setAlgorithmsCatalog] = useState<
    Record<
      ProblemType,
      { id: string; label: string; description: string; defaultHyperparams: Record<string, string | number> }[]
    > | null
  >(null);

  const [datasetId, setDatasetId] = useState<string>('');
  const [targetColumn, setTargetColumn] = useState<string>('');
  const [problemType, setProblemType] = useState<ProblemType>('classification');
  const [experimentName, setExperimentName] = useState<string>('');
  const [testSize, setTestSize] = useState<number>(0.2);
  const [cvFolds, setCvFolds] = useState<number>(3);
  const [selectedAlgos, setSelectedAlgos] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [training, setTraining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<ExperimentRecord | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const [dsList, catalog] = await Promise.all([api.getDatasets(), api.getAlgorithms()]);
        setDatasets(dsList);
        setAlgorithmsCatalog(catalog);

        const picked = (initialDatasetId && dsList.find((d) => d.id === initialDatasetId)) || dsList[0];
        if (picked) {
          setDatasetId(picked.id);
          setTargetColumn(picked.targetColumn);
          setProblemType(picked.problemType);
          setExperimentName(`${picked.name} AutoML`);
          setSelectedAlgos(catalog[picked.problemType].slice(0, 4).map((a) => a.id));
        }
      } catch (err: any) {
        setError(err.message || 'Failed to initialize AutoML workspace');
      } finally {
        setLoading(false);
      }
    })();
  }, [initialDatasetId]);

  const activeDataset = datasets.find((d) => d.id === datasetId) ?? null;

  const handleDatasetChange = (newId: string) => {
    setDatasetId(newId);
    const ds = datasets.find((d) => d.id === newId);
    if (ds && algorithmsCatalog) {
      setTargetColumn(ds.targetColumn);
      setProblemType(ds.problemType);
      setExperimentName(`${ds.name} AutoML`);
      setSelectedAlgos(algorithmsCatalog[ds.problemType].slice(0, 4).map((a) => a.id));
    }
  };

  const handleProblemTypeChange = (pt: ProblemType) => {
    setProblemType(pt);
    if (algorithmsCatalog) {
      setSelectedAlgos(algorithmsCatalog[pt].slice(0, 4).map((a) => a.id));
    }
  };

  const toggleAlgo = (id: string) => {
    setSelectedAlgos((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const handleRunTraining = async () => {
    if (!datasetId) {
      setError('Please select a dataset first.');
      return;
    }
    if (selectedAlgos.length === 0) {
      setError('Select at least one machine learning algorithm.');
      return;
    }
    try {
      setTraining(true);
      setError(null);
      setActionMsg(null);
      const { experiment } = await api.runTraining({
        datasetId,
        experimentName: experimentName.trim() || `${activeDataset?.name ?? 'Experiment'} Run`,
        targetColumn,
        problemType,
        algorithms: selectedAlgos,
        testSize,
        cvFolds,
      });
      setLatestResult(experiment);
      setActionMsg(
        `Completed "${experiment.name}" in ${experiment.durationMs}ms · MLflow Run ${experiment.mlflowRunId.slice(0, 10)}.`
      );
    } catch (err: any) {
      setError(err.message || 'Training pipeline failed');
    } finally {
      setTraining(false);
    }
  };

  const handleApproveAndDeploy = async (model: TrainedModelSummary) => {
    try {
      setError(null);
      await api.deployModel(model.id);
      setLatestResult((prev) =>
        prev
          ? {
              ...prev,
              models: prev.models.map((m) => (m.id === model.id ? { ...m, status: 'Deployed' } : m)),
            }
          : prev
      );
      setActionMsg(`Deployed ${model.name} v${model.version} to live REST endpoint.`);
    } catch (err: any) {
      setError(err.message || 'Failed to deploy model');
    }
  };

  if (loading) {
    return (
      <div className="h-80 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
    );
  }

  if (datasets.length === 0) {
    return (
      <div className="p-10 text-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <Cpu className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
          Upload a dataset before running Automated Training
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Go to Datasets to upload a CSV or load a benchmark sample dataset.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('datasets')}
          className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
        >
          Open Datasets
        </button>
      </div>
    );
  }

  const availableAlgos = algorithmsCatalog ? algorithmsCatalog[problemType] : [];
  const bestModel = latestResult?.models[0] ?? null;

  const comparisonChartData =
    latestResult?.models.map((m) => ({
      name: m.algorithmLabel,
      testScore: Number((m.metrics.primaryMetricValue * 100).toFixed(2)),
      cvMean: Number((m.metrics.cvMean * 100).toFixed(2)),
    })) ?? [];

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {actionMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionMsg}</span>
          </div>
          {latestResult && (
            <button
              type="button"
              onClick={() => onNavigate('deployment')}
              className="text-xs font-medium underline whitespace-nowrap"
            >
              Open Deployments
            </button>
          )}
        </div>
      )}

      {/* Pipeline Configuration Form */}
      <section className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Configure Automated Training Pipeline
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Automatically imputes missing values, one-hot encodes categoricals, standardizes
            numerical features, runs K-Fold CV, and registers artifacts.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Dataset
            </label>
            <select
              value={datasetId}
              onChange={(e) => handleDatasetChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.rowCount} rows)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Target Column
            </label>
            <select
              value={targetColumn}
              onChange={(e) => setTargetColumn(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {activeDataset?.columns.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.inferredType})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Problem Type
            </label>
            <div className="flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['classification', 'regression'] as const).map((pt) => (
                <button
                  key={pt}
                  type="button"
                  onClick={() => handleProblemTypeChange(pt)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                    problemType === pt
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {pt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Experiment Name
            </label>
            <input
              type="text"
              value={experimentName}
              onChange={(e) => setExperimentName(e.target.value)}
              placeholder="e.g. Churn Baseline v1"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {/* Split & CV Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              <span>Train / Test Split Ratio</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                {Math.round((1 - testSize) * 100)}% Train / {Math.round(testSize * 100)}% Test
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.4}
              step={0.05}
              value={testSize}
              onChange={(e) => setTestSize(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              <span>K-Fold Cross-Validation</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                {cvFolds} Folds
              </span>
            </div>
            <div className="flex items-center gap-2">
              {[2, 3, 5, 10].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCvFolds(k)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium border transition-colors ${
                    cvFolds === k
                      ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {k}-Fold
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Algorithm Selection */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Select Algorithms to Train & Benchmark ({selectedAlgos.length} selected)
            </span>
            <button
              type="button"
              onClick={() => setSelectedAlgos(availableAlgos.map((a) => a.id))}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Select All
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {availableAlgos.map((algo) => {
              const checked = selectedAlgos.includes(algo.id);
              return (
                <button
                  key={algo.id}
                  type="button"
                  onClick={() => toggleAlgo(algo.id)}
                  className={`p-3.5 rounded-lg border text-left transition-colors ${
                    checked
                      ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-white">
                      {algo.label}
                    </span>
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] ${
                        checked
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {checked ? '✓' : ''}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {algo.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={training}
            onClick={handleRunTraining}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            <span>{training ? 'Training Models & Evaluating...' : 'Start Automated Training'}</span>
          </button>
        </div>
      </section>

      {/* Training Results Leaderboard & Charts */}
      {latestResult && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Algorithm Benchmark Chart */}
            <section className="xl:col-span-7 p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                Cross-Validation vs. Held-Out Test Performance
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Primary metric ({bestModel?.metrics.primaryMetricName}) scaled 0–100%
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonChartData} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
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
            </section>

            {/* Feature Importance for Best Model */}
            <section className="xl:col-span-5 p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                Top Feature Importance ({bestModel?.algorithmLabel})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                Normalized feature contribution in the top-ranked model
              </p>
              {bestModel && (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      layout="vertical"
                      data={bestModel.featureImportance.map((f) => ({
                        feature: f.feature,
                        pct: Number((f.importance * 100).toFixed(1)),
                      }))}
                      margin={{ top: 4, right: 16, left: 24, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="feature" width={105} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '8px',
                          color: '#f8fafc',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="pct" name="Importance (%)" fill="#7c3aed" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Model Comparison Table */}
          <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Trained Model Comparison ({latestResult.models.length} models)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4">Algorithm</th>
                    <th className="py-2.5 pr-4">Version</th>
                    <th className="py-2.5 pr-4">Status</th>
                    {problemType === 'classification' ? (
                      <>
                        <th className="py-2.5 pr-4 text-right">Accuracy</th>
                        <th className="py-2.5 pr-4 text-right">F1 Score</th>
                        <th className="py-2.5 pr-4 text-right">ROC-AUC</th>
                      </>
                    ) : (
                      <>
                        <th className="py-2.5 pr-4 text-right">R² Score</th>
                        <th className="py-2.5 pr-4 text-right">RMSE</th>
                        <th className="py-2.5 pr-4 text-right">MAE</th>
                      </>
                    )}
                    <th className="py-2.5 pr-4 text-right">CV Mean ± Std</th>
                    <th className="py-2.5 pr-4 text-right">Train Time</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {latestResult.models.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                        {m.algorithmLabel}
                      </td>
                      <td className="py-2.5 pr-4 font-mono">v{m.version}</td>
                      <td className="py-2.5 pr-4">
                        <StatusIndicator status={m.status} />
                      </td>
                      {problemType === 'classification' ? (
                        <>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                            {((m.metrics.accuracy ?? 0) * 100).toFixed(1)}%
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                            {((m.metrics.f1Score ?? 0) * 100).toFixed(1)}%
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                            {((m.metrics.rocAuc ?? 0) * 100).toFixed(1)}%
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                            {m.metrics.r2?.toFixed(3)}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                            {m.metrics.rmse?.toFixed(2)}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                            {m.metrics.mae?.toFixed(2)}
                          </td>
                        </>
                      )}
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                        {(m.metrics.cvMean * 100).toFixed(1)}% ± {(m.metrics.cvStd * 100).toFixed(1)}%
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                        {m.trainingTimeMs}ms
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleApproveAndDeploy(m)}
                          disabled={m.status === 'Deployed'}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap"
                        >
                          <Rocket className="w-3 h-3" />
                          <span>{m.status === 'Deployed' ? 'Deployed' : 'Deploy'}</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
