import { useEffect, useState } from 'react';
import { api } from './api/client';
import { LayoutShell, type NavPage } from './components/LayoutShell';
import { DatasetsPage } from './pages/DatasetsPage';
import { DeploymentPage } from './pages/DeploymentPage';
import { ExperimentsPage } from './pages/ExperimentsPage';
import { MonitoringPage } from './pages/MonitoringPage';
import { OverviewPage } from './pages/OverviewPage';
import { RegistryPage } from './pages/RegistryPage';
import { SettingsPage } from './pages/SettingsPage';
import { TrainingPage } from './pages/TrainingPage';

export default function App() {
  const [activePage, setActivePage] = useState<NavPage>('overview');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('mlopsflow_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(null);
  const [selectedDeploymentId, setSelectedDeploymentId] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('mlopsflow_theme', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const handleQuickStartSample = async (sampleType: 'churn' | 'housing') => {
    const created = await api.loadSampleDataset(sampleType);
    setSelectedDatasetId(created.id);
    setActivePage('datasets');
  };

  return (
    <LayoutShell
      activePage={activePage}
      onNavigate={setActivePage}
      theme={theme}
      onToggleTheme={toggleTheme}
    >
      {activePage === 'overview' && (
        <OverviewPage
          onNavigate={setActivePage}
          onQuickStartSample={handleQuickStartSample}
        />
      )}
      {activePage === 'datasets' && (
        <DatasetsPage
          onNavigate={setActivePage}
          onSelectDatasetForTraining={(id) => setSelectedDatasetId(id)}
        />
      )}
      {activePage === 'training' && (
        <TrainingPage
          initialDatasetId={selectedDatasetId}
          onNavigate={setActivePage}
        />
      )}
      {activePage === 'experiments' && <ExperimentsPage onNavigate={setActivePage} />}
      {activePage === 'registry' && (
        <RegistryPage
          onNavigate={setActivePage}
          onDeployed={(depId) => {
            setSelectedDeploymentId(depId);
            setActivePage('deployment');
          }}
        />
      )}
      {activePage === 'deployment' && (
        <DeploymentPage
          initialDeploymentId={selectedDeploymentId}
          onNavigate={setActivePage}
          onSelectForMonitoring={(depId) => setSelectedDeploymentId(depId)}
        />
      )}
      {activePage === 'monitoring' && (
        <MonitoringPage
          initialDeploymentId={selectedDeploymentId}
          onNavigate={setActivePage}
        />
      )}
      {activePage === 'settings' && (
        <SettingsPage theme={theme} onToggleTheme={toggleTheme} />
      )}
    </LayoutShell>
  );
}
