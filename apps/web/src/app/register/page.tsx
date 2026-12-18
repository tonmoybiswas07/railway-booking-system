"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { register } from "@/lib/auth";
import { useAuth } from "@/components/auth-provider";
import { IconTicket, IconTrain } from "@/components/icons";

export default function RegisterPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await register({ name, email, phone: phone || undefined, password });
      await refresh();
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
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
              Passenger registration
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold text-white">
              Travel smarter with RailLedger
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#C9D3DF]">
              Create your passenger account to reserve railway seats across routes, track holds,
              and carry printable QR e-tickets.
            </p>
          </div>

          <div className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-4 text-xs text-[#C9D3DF]">
            <div className="flex items-center gap-2 font-semibold text-white">
              <IconTicket className="h-4 w-4 text-coral-500" />
              Instant e-ticket hub
            </div>
            <p className="mt-1.5 leading-relaxed">
              Your bookings, payment history, and cancellation refunds stay organized in one dashboard.
            </p>
          </div>
        </aside>

        <div className="p-8 sm:p-10">
          <h2 className="font-display text-2xl font-semibold text-navy-950">Create account</h2>
          <p className="mt-1 text-sm text-navy-700">Register as a passenger to book railway tickets.</p>

          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            {error && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                {error}
              </div>
            )}

            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
                Full name
              </span>
              <input
                className="mt-1.5 w-full rounded-xl border border-[#D6DDE6] bg-ivory-50 px-3.5 py-2.5 text-sm text-navy-950 transition focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-950/10"
                placeholder="Arif Rahman"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
              />
            </label>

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
              <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
                Phone number <span className="font-normal text-navy-500">(optional)</span>
              </span>
              <input
                className="mt-1.5 w-full rounded-xl border border-[#D6DDE6] bg-ivory-50 px-3.5 py-2.5 text-sm text-navy-950 transition focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-950/10"
                placeholder="+880 1XXX-XXXXXX"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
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
                placeholder="At least 8 characters"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </label>

            <button
              disabled={loading}
              className="w-full rounded-xl bg-coral-500 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-coral-600 disabled:opacity-60"
            >
              {loading ? "Creating account..." : "Create passenger account"}
            </button>

            <p className="border-t border-[#EFEAE3] pt-4 text-center text-sm text-navy-700">
              Already have an account?{" "}
              <Link className="font-semibold text-coral-600 hover:underline" href="/login">
                Sign in
              </Link>
            </p>
          </form>
        </div>
      </div>
    </main>
  );
}
