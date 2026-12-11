import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: React.ReactNode;
}
interface State {
  hasError: boolean;
  message: string;
}

/**
 * Red de seguridad a nivel de app: si un error de render escapara (en
 * producción, con datos inesperados del caché o de Supabase), la página NO se
 * queda en blanco: muestra un aviso con opción de recargar y registra el error
 * en consola para diagnóstico.
 */
export class AppErrorBoundary extends React.Component<Props, State> {
  props: Props;
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): State {
    return { hasError: true, message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[DURÁN] Error capturado por AppErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md w-full text-center space-y-4 bg-white border border-slate-200 rounded-3xl shadow-xl p-8">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h1 className="text-lg font-extrabold text-slate-900">Algo salió mal</h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              Ocurrió un error inesperado al mostrar esta vista. No perdiste nada: recarga la
              página para continuar explorando el catálogo DURÁN.
            </p>
            <p className="text-[10px] text-slate-400 font-mono break-all">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-[#0214a4] hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-2 transition-all shadow-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Recargar página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
