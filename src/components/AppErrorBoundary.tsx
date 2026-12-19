import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { BATCH_QUEUE_STORAGE_KEY, QUEUE_SERVERS_STORAGE_KEY } from '../services/batchQueue';
import { HISTORY_KEY, SETTINGS_KEY } from '../services/historyStorage';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('KinoFlow Studio render error:', error, info.componentStack);
  }

  private getSavedHistoryRaw(): string | null {
    try {
      return window.localStorage.getItem(HISTORY_KEY);
    } catch {
      return null;
    }
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleExportHistory = (): void => {
    const raw = this.getSavedHistoryRaw();
    if (!raw) return;
    try {
      const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `kinoflow-history-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Failed to export history backup:', error);
    }
  };

  private handleResetSettingsAndQueue = (): void => {
    try {
      window.localStorage.removeItem(SETTINGS_KEY);
      window.localStorage.removeItem(BATCH_QUEUE_STORAGE_KEY);
      window.localStorage.removeItem(QUEUE_SERVERS_STORAGE_KEY);
    } catch {
      // Ignore storage access failures
    }
    window.location.reload();
  };

  private handleResetAllLocalData = (): void => {
    try {
      window.localStorage.removeItem(HISTORY_KEY);
      window.localStorage.removeItem(SETTINGS_KEY);
      window.localStorage.removeItem(BATCH_QUEUE_STORAGE_KEY);
      window.localStorage.removeItem(QUEUE_SERVERS_STORAGE_KEY);
    } catch {
      // Ignore storage access failures
    }
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const hasHistoryBackup = Boolean(this.getSavedHistoryRaw());

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0D11] p-6 text-[#E6E9F0]">
        <div
          role="alert"
          className="w-full max-w-lg rounded-lg border border-[#7F1D1D] bg-[#141821] p-6"
        >
          <h1 className="font-[var(--font-display)] text-lg font-bold text-[#F8FAFC]">
            Ошибка запуска интерфейса KinoFlow Studio
          </h1>
          <p className="mt-2 text-sm text-[#CBD5E1]">
            После обновления в сохранённых данных приложения могла остаться несовместимая запись.
            Попробуйте перезагрузить окно или сбросить настройки и очередь, сохранив историю
            генераций.
          </p>
          <pre className="mt-3 max-h-40 overflow-auto rounded-md border border-[#222734] bg-[#0B0D11] p-3 font-mono text-xs text-[#FCA5A5]">
            {this.state.error.message || String(this.state.error)}
          </pre>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-md bg-[#E58E26] px-4 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-[#EE9B38]"
            >
              Перезагрузить
            </button>
            <button
              type="button"
              onClick={this.handleResetSettingsAndQueue}
              className="rounded-md border border-[#3A4358] bg-[#1A1F2B] px-3.5 py-2 text-xs font-medium text-[#E2E8F0] hover:bg-[#222838]"
            >
              Сбросить настройки и очередь
            </button>
            {hasHistoryBackup && (
              <button
                type="button"
                onClick={this.handleExportHistory}
                className="rounded-md border border-[#3A4358] bg-[#141821] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:bg-[#1E2433]"
              >
                Скачать историю (JSON)
              </button>
            )}
            <button
              type="button"
              onClick={this.handleResetAllLocalData}
              className="rounded-md border border-[#7F1D1D] bg-[#1A1216] px-3.5 py-2 text-xs font-medium text-[#FCA5A5] hover:bg-[#2B171D]"
            >
              Сбросить всё (с историей)
            </button>
          </div>
        </div>
      </div>
    );
  }
}
