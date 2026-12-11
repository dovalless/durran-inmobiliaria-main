import React, { useState } from 'react';
import { Lock, Mail, Loader2, ShieldCheck, ArrowLeft } from 'lucide-react';
import { signInAdmin } from '../lib/auth';

function translateAuthError(msg: string): string {
  if (/invalid login credentials/i.test(msg)) return 'Email o contraseña incorrectos.';
  if (/email not confirmed/i.test(msg))
    return 'El email aún no está confirmado. Revisa tu bandeja de entrada.';
  if (/too many requests/i.test(msg))
    return 'Demasiados intentos. Espera un momento y vuelve a intentar.';
  if (/not configured/i.test(msg)) return 'Supabase no está configurado correctamente.';
  return msg;
}

export const AdminLogin: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await signInAdmin(email.trim(), password);
    setLoading(false);
    if (res.error) {
      setError(translateAuthError(res.error));
    }
    // Si entra bien, el estado de sesión lo detecta AdminPage vía onAuthStateChange.
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <form
          onSubmit={handleSubmit}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl"
        >
          <div className="flex items-center justify-center mb-4">
            <div className="w-12 h-12 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-blue-400" />
            </div>
          </div>
          <h1 className="text-center text-lg font-extrabold text-white">Acceso al Panel Admin</h1>
          <p className="text-center text-xs text-slate-400 mt-1 mb-5">
            Ingresa con las credenciales de administrador
          </p>

          <label className="block text-[11px] font-bold text-slate-400 mb-1">Email</label>
          <div className="relative mb-4">
            <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
              className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none text-sm"
              autoComplete="username"
            />
          </div>

          <label className="block text-[11px] font-bold text-slate-400 mb-1">Contraseña</label>
          <div className="relative mb-5">
            <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 focus:border-blue-500 focus:outline-none text-sm"
              autoComplete="current-password"
            />
          </div>

          {error && (
            <div className="mb-4 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-all"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
            {loading ? 'Verificando...' : 'Entrar'}
          </button>

          <a
            href="/"
            className="mt-4 flex items-center justify-center gap-1 text-[11px] text-slate-500 hover:text-slate-300 transition-colors"
          >
            <ArrowLeft className="w-3 h-3" /> Volver a la web
          </a>
        </form>
      </div>
    </div>
  );
};
