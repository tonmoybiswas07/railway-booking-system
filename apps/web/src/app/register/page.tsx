"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { register } from "@/lib/auth";
import { useAuth } from "@/components/auth-provider";

export default function RegisterPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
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
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="font-display text-4xl font-semibold text-navy-950">Create account</h1>
      <p className="mt-2 text-navy-700">Register as a passenger to book railway tickets.</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4 rounded-2xl border border-[#E7E2DA] bg-white p-6 shadow-sm">
        {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        <label className="block">
          <span className="text-sm font-medium text-navy-900">Full name</span>
          <input className="mt-1 w-full rounded-md border border-[#D6DDE6] px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-navy-900">Email</span>
          <input className="mt-1 w-full rounded-md border border-[#D6DDE6] px-3 py-2" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-navy-900">Phone (optional)</span>
          <input className="mt-1 w-full rounded-md border border-[#D6DDE6] px-3 py-2" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-navy-900">Password</span>
          <input className="mt-1 w-full rounded-md border border-[#D6DDE6] px-3 py-2" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
        </label>
        <button disabled={loading} className="w-full rounded-md bg-coral-500 px-4 py-3 font-medium text-white hover:bg-coral-600 disabled:opacity-60">
          {loading ? "Creating account..." : "Create passenger account"}
        </button>
        <p className="text-sm text-navy-700">Already have an account? <Link className="text-coral-600 underline" href="/login">Sign in</Link></p>
      </form>
    </main>
  );
}
