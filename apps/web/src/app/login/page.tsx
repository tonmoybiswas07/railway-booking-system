"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { login } from "@/lib/auth";
import { useAuth } from "@/components/auth-provider";
import { IconQr, IconShieldCheck, IconTrain } from "@/components/icons";

export default function LoginPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login({ email, password });
      await refresh();
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:py-16">
      <div className="grid overflow-hidden rounded-3xl border border-[#E7E2DA] bg-white shadow-elevated lg:grid-cols-[0.95fr_1.05fr]">
        <aside className="railway-grid-bg flex flex-col justify-between bg-navy-950 p-8 text-ivory-50 sm:p-10">
          <div>
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-coral-500 text-white">
              <IconTrain className="h-6 w-6" />
            </div>
            <p className="mt-6 text-xs font-semibold uppercase tracking-[0.22em] text-coral-500">
              Welcome back
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold text-white">
              Sign in to RailLedger
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#C9D3DF]">
              Manage active seat holds, complete checkout, download QR e-tickets, or access railway
              operations.
            </p>
          </div>

          <div className="mt-8 space-y-3 border-t border-white/10 pt-6 text-xs text-[#C9D3DF]">
            <div className="flex items-center gap-2.5">
              <IconShieldCheck className="h-4 w-4 shrink-0 text-coral-500" />
              <span>HttpOnly encrypted cookie session with role-based access</span>
            </div>
            <div className="flex items-center gap-2.5">
              <IconQr className="h-4 w-4 shrink-0 text-coral-500" />
              <span>Instant access to verified RLT1 boarding passes</span>
            </div>
          </div>
        </aside>

        <div className="p-8 sm:p-10">
          <h2 className="font-display text-2xl font-semibold text-navy-950">Account sign in</h2>
          <p className="mt-1 text-sm text-navy-700">Enter your registered email and password.</p>

          <form onSubmit={onSubmit} className="mt-6 space-y-5">
            {error && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                {error}
              </div>
            )}

            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
                Email address
              </span>
              <input
                className="mt-1.5 w-full rounded-xl border border-[#D6DDE6] bg-ivory-50 px-3.5 py-2.5 text-sm text-navy-950 transition focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-950/10"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>

            <label className="block">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
                  Password
                </span>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-xs font-semibold text-coral-600 hover:underline"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                className="mt-1.5 w-full rounded-xl border border-[#D6DDE6] bg-ivory-50 px-3.5 py-2.5 text-sm text-navy-950 transition focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-950/10"
                type={showPassword ? "text" : "password"}
                placeholder="••••••••"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>

            <button
              disabled={loading}
              className="w-full rounded-xl bg-coral-500 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-coral-600 disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>

            <p className="border-t border-[#EFEAE3] pt-4 text-center text-sm text-navy-700">
              New to RailLedger?{" "}
              <Link className="font-semibold text-coral-600 hover:underline" href="/register">
                Create a passenger account
              </Link>
            </p>
          </form>
        </div>
      </div>
    </main>
  );
}
