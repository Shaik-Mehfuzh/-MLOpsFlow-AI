import React, { useEffect, useState } from 'react';
import {
  Check,
  Database,
  FileSpreadsheet,
  Sparkles,
  Trash2,
  Upload,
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
import { formatTimeAgo } from '../components/StatusText';
import type { ColumnProfile, DatasetRecord, ProblemType } from '../types/mlops';

interface DatasetsPageProps {
  onNavigate: (page: NavPage) => void;
  onSelectDatasetForTraining: (datasetId: string) => void;
}

export function DatasetsPage({ onNavigate, onSelectDatasetForTraining }: DatasetsPageProps) {
  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedColName, setSelectedColName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [customName, setCustomName] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadDatasets = async (selectId?: string) => {
    try {
      setLoading(true);
      const list = await api.getDatasets();
      setDatasets(list);
      const target = selectId
        ? list.find((d) => d.id === selectId)
        : list.find((d) => d.id === selectedId) ?? list[0];
      if (target) {
        setSelectedId(target.id);
        setSelectedColName(target.columns[0]?.name ?? null);
      } else {
        setSelectedId(null);
        setSelectedColName(null);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load datasets');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDatasets();
  }, []);

  const handleFileUpload = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Invalid file type. Please upload a .csv file.');
      return;
    }
    try {
      setUploading(true);
      setError(null);
      setSuccessMsg(null);
      const created = await api.uploadDataset(file, customName.trim() || undefined);
      setCustomName('');
      setSuccessMsg(`Uploaded and profiled "${created.name}" (${created.rowCount} rows, ${created.colCount} columns).`);
      await loadDatasets(created.id);
    } catch (err: any) {
      setError(err.message || 'CSV upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleSample = async (sampleType: 'churn' | 'housing') => {
    try {
      setUploading(true);
      setError(null);
      setSuccessMsg(null);
      const created = await api.loadSampleDataset(sampleType);
      setSuccessMsg(`Loaded sample dataset "${created.name}" (${created.rowCount} rows).`);
      await loadDatasets(created.id);
    } catch (err: any) {
      setError(err.message || 'Failed to load sample dataset');
    } finally {
      setUploading(false);
    }
  };

  const handleUpdateTarget = async (dataset: DatasetRecord, targetColumn: string, problemType: ProblemType) => {
    try {
      setError(null);
      const updated = await api.updateDatasetTarget(dataset.id, targetColumn, problemType);
      setDatasets((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setSuccessMsg(`Target set to "${updated.targetColumn}" (${updated.problemType}).`);
    } catch (err: any) {
      setError(err.message || 'Failed to update target column');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      setError(null);
      await api.deleteDataset(id);
      setSuccessMsg('Dataset deleted.');
      await loadDatasets();
    } catch (err: any) {
      setError(err.message || 'Failed to delete dataset');
    }
  };

  const activeDataset = datasets.find((d) => d.id === selectedId) ?? null;
  const activeColumn: ColumnProfile | null =
    activeDataset?.columns.find((c) => c.name === selectedColName) ??
    activeDataset?.columns[0] ??
    null;

  const numCount = activeDataset?.columns.filter((c) => c.inferredType === 'numerical').length ?? 0;
  const catCount = activeDataset?.columns.filter((c) => c.inferredType === 'categorical').length ?? 0;

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Upload & Sample Ingestion Panel */}
      <section className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex flex-col lg:flex-row gap-6 items-stretch">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFileUpload(f);
            }}
            className={`flex-1 rounded-lg border-2 border-dashed p-6 flex flex-col items-center justify-center text-center transition-colors ${
              dragOver
                ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/20'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
            }`}
          >
            <Upload className="w-7 h-7 text-blue-600 dark:text-blue-400 mb-2" />
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Drag and drop a CSV dataset here, or browse from disk
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Validates headers, types, missing values, and duplicate rows (max 10 MB)
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Optional dataset name"
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap">
                <FileSpreadsheet className="w-4 h-4" />
                <span>{uploading ? 'Processing CSV...' : 'Select CSV File'}</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={uploading}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileUpload(file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          <div className="lg:w-80 flex flex-col justify-between p-5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Benchmark Sample Datasets
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Generate real CSV files with realistic missingness and non-linear feature
                relationships to evaluate the full pipeline.
              </p>
            </div>
            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                disabled={uploading}
                onClick={() => handleSample('churn')}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-left text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
              >
                <span>Telco Customer Churn (240 rows)</span>
                <Sparkles className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => handleSample('housing')}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-left text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
              >
                <span>Metro Housing Prices (220 rows)</span>
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Persisted Datasets & Profiler */}
      {loading ? (
        <div className="h-64 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : datasets.length === 0 ? (
        <div className="p-10 text-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <Database className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No datasets uploaded yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Upload a CSV or load one of the benchmark datasets above to inspect schema and profile
            statistics.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Dataset Catalog List */}
          <aside className="xl:col-span-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 self-start">
            <div className="px-4 py-3.5 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Persisted Datasets ({datasets.length})
              </h2>
            </div>
            {datasets.map((ds) => {
              const active = ds.id === activeDataset?.id;
              return (
                <div
                  key={ds.id}
                  className={`px-4 py-3.5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                    active
                      ? 'bg-blue-50/70 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                  onClick={() => {
                    setSelectedId(ds.id);
                    setSelectedColName(ds.columns[0]?.name ?? null);
                  }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {ds.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                      {ds.rowCount} rows · {ds.colCount} cols · {ds.problemType}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                      Target: {ds.targetColumn} · {formatTimeAgo(ds.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(ds.id);
                    }}
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                    title="Delete dataset"
                    aria-label={`Delete ${ds.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </aside>

          {/* Active Dataset Inspector */}
          {activeDataset && (
            <div className="xl:col-span-8 space-y-6 min-w-0">
              {/* Quality Summary + Target Selection */}
              <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      {activeDataset.name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      File: {activeDataset.filename} · {numCount} numerical · {catCount} categorical
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectDatasetForTraining(activeDataset.id);
                      onNavigate('training');
                    }}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap self-start"
                  >
                    Train on Dataset
                  </button>
                </div>

                {/* Quality Metrics Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">Rows</span>
                    <p className="font-mono text-lg font-semibold tabular-nums">
                      {activeDataset.rowCount}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">Columns</span>
                    <p className="font-mono text-lg font-semibold tabular-nums">
                      {activeDataset.colCount}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">Missing Cells</span>
                    <p className="font-mono text-lg font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                      {activeDataset.missingTotal}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">Duplicate Rows</span>
                    <p className="font-mono text-lg font-semibold tabular-nums">
                      {activeDataset.duplicateCount}
                    </p>
                  </div>
                </div>

                {/* Target Column & Problem Type Selector */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Target Column
                    </label>
                    <select
                      value={activeDataset.targetColumn}
                      onChange={(e) => {
                        const col = activeDataset.columns.find((c) => c.name === e.target.value);
                        const inferred: ProblemType =
                          col && (col.inferredType === 'categorical' || col.uniqueCount <= 10)
                            ? 'classification'
                            : 'regression';
                        handleUpdateTarget(activeDataset, e.target.value, inferred);
                      }}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {activeDataset.columns.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name} ({c.inferredType})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Problem Type
                    </label>
                    <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {(['classification', 'regression'] as const).map((pt) => (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => handleUpdateTarget(activeDataset, activeDataset.targetColumn, pt)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                            activeDataset.problemType === pt
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {pt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Column Statistics & Distribution Chart */}
              <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      Column Statistics & Distribution
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Click any column row to inspect its baseline distribution histogram
                    </p>
                  </div>
                  {activeColumn && (
                    <span className="text-xs font-mono text-violet-600 dark:text-violet-400">
                      Inspecting: {activeColumn.name}
                    </span>
                  )}
                </div>

                {activeColumn && activeColumn.histogram.length > 0 && (
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeColumn.histogram} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.18)" />
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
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
                        <Bar dataKey="count" name="Rows" fill="#7c3aed" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-3">Column</th>
                        <th className="py-2 pr-3">Type</th>
                        <th className="py-2 pr-3 text-right">Missing</th>
                        <th className="py-2 pr-3 text-right">Unique</th>
                        <th className="py-2 pr-3 text-right">Mean / Mode</th>
                        <th className="py-2 text-right">Range (Min–Max)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {activeDataset.columns.map((col) => {
                        const isSelected = col.name === activeColumn?.name;
                        return (
                          <tr
                            key={col.name}
                            onClick={() => setSelectedColName(col.name)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-blue-50/70 dark:bg-blue-950/30'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                              {col.name}
                              {col.name === activeDataset.targetColumn && (
                                <span className="ml-1.5 text-[11px] font-mono text-blue-600 dark:text-blue-400">
                                  (target)
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-3 capitalize text-slate-600 dark:text-slate-300">
                              {col.inferredType}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">
                              {col.missingCount} ({col.missingPct}%)
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">
                              {col.uniqueCount}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">
                              {col.inferredType === 'numerical'
                                ? col.mean?.toFixed(2)
                                : col.topValues?.[0]?.value ?? '—'}
                            </td>
                            <td className="py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {col.inferredType === 'numerical'
                                ? `${col.min?.toFixed(1)} – ${col.max?.toFixed(1)}`
                                : `${col.topValues?.length ?? 0} categories`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Dataset Preview Table */}
              <section className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                  Dataset Preview (First {activeDataset.previewRows.length} Rows)
                </h3>
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950">
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        {activeDataset.columns.map((c) => (
                          <th key={c.name} className="py-2 px-2.5 font-medium whitespace-nowrap">
                            {c.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {activeDataset.previewRows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          {activeDataset.columns.map((c) => {
                            const val = row[c.name];
                            return (
                              <td
                                key={c.name}
                                className={`py-1.5 px-2.5 whitespace-nowrap ${
                                  c.inferredType === 'numerical' ? 'font-mono tabular-nums' : ''
                                }`}
                              >
                                {val === null ? (
                                  <span className="text-amber-600 dark:text-amber-400 font-mono">
                                    null
                                  </span>
                                ) : (
                                  String(val)
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
