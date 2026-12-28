import { Lock } from 'lucide-react';
import { useState } from 'react';

interface LoginScreenProps {
  onSignIn: (email: string, password: string) => Promise<string | null>;
}

export function LoginScreen({ onSignIn }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const err = await onSignIn(email.trim(), password);
      if (err) {
        setError(err);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#FAF9F7] text-[#1F1B18]">
      <div className="w-full max-w-md bg-white border border-[#E6E2DB] rounded-lg p-7 sm:p-8 space-y-6">
        <div className="space-y-3 text-center">
          <img
            src="./icons/icon-192.png"
            alt="Logo Flor de Baunilha"
            className="w-14 h-14 rounded-xl mx-auto shadow-xs"
          />
          <div className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            Flor de Baunilha
          </div>
          <p className="text-sm text-[#6B645C]">
            Acesso restrito. Entre com seu email e senha cadastrados para abrir a calculadora.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium text-[#6B645C] mb-1">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className="w-full h-11 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-[#6B645C] mb-1">
              Senha
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full h-11 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="text-sm text-[#A83232] bg-[#FBECEC] border border-[#E5B8B8] px-3 py-2 rounded-md"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Entrando...' : 'Entrar'}</span>
          </button>
        </form>

        <p className="text-xs text-center text-[#8C847B]">
          Sem cadastro público. Os usuários são gerenciados manualmente no painel do Supabase.
        </p>
      </div>
    </div>
  );
}
