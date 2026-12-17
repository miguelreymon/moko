import './utils/tvCompatPolyfills';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { installGlobalToonInkPipeline } from './three/tvToonInkPipeline';
import { isDynamicImportError, tryRecoverWithSingleReload } from './utils/lazyWithRetry';
import App from './App.tsx';
import './index.css';

installGlobalToonInkPipeline();

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RootErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Error inesperado al renderizar la aplicación.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Moko ErrorBoundary:', error, info);
    if (isDynamicImportError(error)) {
      tryRecoverWithSingleReload();
    }
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            backgroundColor: '#090d16',
            color: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            fontFamily: 'system-ui, sans-serif',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              maxWidth: '460px',
              width: '100%',
              backgroundColor: '#0f172a',
              border: '2px solid #334155',
              borderRadius: '20px',
              padding: '24px',
            }}
          >
            <h1 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 10px', color: '#fbbf24' }}>
              Algo falló en este navegador
            </h1>
            <p style={{ fontSize: '14px', color: '#cbd5e1', margin: '0 0 18px', lineHeight: 1.5 }}>
              {this.state.message}
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  window.location.href = '/?mode=tv&game=jump-contest';
                }}
                style={{
                  padding: '10px 16px',
                  borderRadius: '12px',
                  border: 0,
                  backgroundColor: '#38bdf8',
                  color: '#082f49',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Abrir modo 2D seguro
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  padding: '10px 16px',
                  borderRadius: '12px',
                  border: '1px solid #475569',
                  backgroundColor: '#1e293b',
                  color: '#f8fafc',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Recargar
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

(window as Window & { __MOKO_BOOTED__?: boolean }).__MOKO_BOOTED__ = true;

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>,
);
