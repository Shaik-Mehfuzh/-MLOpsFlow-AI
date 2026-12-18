import { useEffect, useState } from 'react';
import { Check, Moon, Save, Sun } from 'lucide-react';
import { api } from '../api/client';
import type { PlatformSettings } from '../types/mlops';

export function SettingsPage({
  theme,
  onToggleTheme,
}: {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}) {
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then(setSettings)
      .catch((err: any) => setError(err.message || 'Failed to load settings'));
  }, []);

  const handleSave = async () => {
    if (!settings) return;
    try {
      setSaving(true);
      setError(null);
      setSavedMsg(null);
      const updated = await api.saveSettings(settings);
      setSettings(updated);
      setSavedMsg('Platform configuration saved to SQLite.');
    } catch (err: any) {
      setError(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {savedMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      {/* Appearance */}
      <section className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Interface Theme
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Switch between crisp light surfaces and low-glare dark slate mode
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
        </button>
      </section>

      {/* Monitoring & Tracking Thresholds */}
      {settings && (
        <section className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Monitoring, Registry & MLflow Configuration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Thresholds control automatic alert generation and model approval promotion
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Data Drift PSI Alert Threshold
              </label>
              <input
                type="number"
                step="0.05"
                min="0.05"
                max="1.0"
                value={settings.driftPsiThreshold}
                onChange={(e) =>
                  setSettings({ ...settings, driftPsiThreshold: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Inference Latency SLA Threshold (ms)
              </label>
              <input
                type="number"
                step="10"
                min="10"
                value={settings.latencyThresholdMs}
                onChange={(e) =>
                  setSettings({ ...settings, latencyThresholdMs: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Auto-Approve Primary Score Threshold (0–1)
              </label>
              <input
                type="number"
                step="0.05"
                min="0.1"
                max="1.0"
                value={settings.autoApproveThreshold}
                onChange={(e) =>
                  setSettings({ ...settings, autoApproveThreshold: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                MLflow Tracking URI
              </label>
              <input
                type="text"
                value={settings.mlflowTrackingUri}
                onChange={(e) =>
                  setSettings({ ...settings, mlflowTrackingUri: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Architecture & CI/CD Repository Reference */}
      <section className="p-6 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Repository Architecture & CI/CD Stack
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          This workspace runs a live full-stack TypeScript + SQLite ML engine on port 3000 and
          ships with a complete open-source Python FastAPI + Scikit-learn + XGBoost + MLflow +
          PostgreSQL-ready backend (<span className="font-mono">backend/</span>), Docker Compose
          orchestration (<span className="font-mono">docker-compose.yml</span>), and GitHub Actions
          CI/CD pipeline (<span className="font-mono">.github/workflows/ci-cd.yml</span>). See{' '}
          <span className="font-mono">README.md</span> for deployment steps and architectural
          differences from <span className="font-mono">aws-samples/sample-mlops-bestpractices</span>.
        </p>
      </section>
    </div>
  );
}
