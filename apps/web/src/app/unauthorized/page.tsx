import Link from "next/link";
import { IconShieldCheck } from "@/components/icons";

export default function UnauthorizedPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-20">
      <div className="rounded-3xl border border-[#E7E2DA] bg-white p-8 text-center shadow-card sm:p-10">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-coral-50 text-coral-600">
          <IconShieldCheck className="h-6 w-6" />
        </div>
        <p className="mt-4 text-xs font-semibold uppercase tracking-[0.22em] text-coral-600">
          403 · Restricted area
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-navy-950 sm:text-4xl">
          You don’t have access to this area
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-navy-700">
          Your account is signed in, but this page requires a different permission role.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/"
            className="rounded-xl bg-navy-950 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-navy-900"
          >
            Go home
          </Link>
          <Link
            href="/dashboard"
            className="rounded-xl border border-[#D6DDE6] bg-white px-5 py-2.5 text-sm font-medium text-navy-900 transition hover:bg-ivory-100"
          >
            Open dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
