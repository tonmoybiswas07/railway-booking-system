import Link from "next/link";

export default function UnauthorizedPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-20">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">403</p>
      <h1 className="mt-3 font-display text-4xl font-semibold text-navy-950">You don’t have access to this area</h1>
      <p className="mt-3 text-navy-700">Your account is signed in, but this page requires a different role.</p>
      <Link href="/" className="mt-6 inline-block rounded-md bg-navy-950 px-4 py-3 text-white">Go home</Link>
    </main>
  );
}
