"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import { ShieldCheck, Lock, User, AlertTriangle } from "lucide-react";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    // Se já estiver logado, vai para a home
    if (api.isAuthenticated()) {
      router.push("/");
    }
  }, [router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      await api.login(username, password);
      router.push("/");
    } catch (err: any) {
      setError(err.message || "Erro ao fazer login");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-950 p-6">
      <Card className="w-full max-w-md p-8 space-y-8 bg-gray-900 border-gray-800">
        <div className="text-center space-y-2">
          <div className="mx-auto w-12 h-12 bg-solar-500/20 text-solar-400 rounded-full flex items-center justify-center mb-4">
            <ShieldCheck size={24} />
          </div>
          <h1 className="text-2xl font-bold text-white">Deye Bridge</h1>
          <p className="text-sm text-gray-400">Acesse o painel de monitoramento</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-6">
          <div className="space-y-4">
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-500">
                <User size={16} />
              </div>
              <input
                type="text"
                placeholder="Usuário"
                className="w-full bg-gray-800 border border-gray-700 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-solar-500 transition-all text-sm"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-500">
                <Lock size={16} />
              </div>
              <input
                type="password"
                placeholder="Senha"
                className="w-full bg-gray-800 border border-gray-700 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-solar-500 transition-all text-sm"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          </div>

          {error && (
            <div className="bg-red-900/30 border border-red-800 text-red-300 rounded-lg px-4 py-3 text-xs flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              {error}
            </div>
          )}

          <Button
            type="submit"
            className="w-full h-11 text-base font-semibold"
            loading={loading}
          >
            Entrar
          </Button>
        </form>

        <div className="text-center">
          <p className="text-[10px] text-gray-600 uppercase tracking-widest font-bold">
            Monitoramento Solar v2.0
          </p>
        </div>
      </Card>
    </div>
  );
}
