const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000/api/v1";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-ivory-50 text-navy-950">
      <div className="mx-auto flex max-w-5xl flex-col gap-10 px-6 py-16">
        <header className="space-y-4">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">
            Railway Ticket System
          </p>
          <h1 className="max-w-3xl font-display text-4xl font-semibold leading-tight sm:text-6xl">
            A premium railway booking foundation, ready for the next milestone.
          </h1>
          <p className="max-w-2xl text-lg text-navy-700">
            The monorepo, Next.js frontend, Express API, shared types, and health checks are in
            place. Authentication and booking features come next.
          </p>
        </header>

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
            <p className="text-sm text-navy-700">Frontend</p>
            <p className="mt-2 text-xl font-semibold">Next.js + Tailwind</p>
          </div>
          <div className="rounded-xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
            <p className="text-sm text-navy-700">Backend</p>
            <p className="mt-2 text-xl font-semibold">Express + TypeScript</p>
          </div>
          <div className="rounded-xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
            <p className="text-sm text-navy-700">Data</p>
            <p className="mt-2 text-xl font-semibold">MongoDB + Mongoose</p>
          </div>
        </section>

        <section className="rounded-2xl bg-navy-950 p-6 text-ivory-50">
          <p className="text-sm uppercase tracking-[0.16em] text-[#C9D3DF]">API health check</p>
          <p className="mt-3 text-lg">
            Start the API and open{" "}
            <a
              className="text-coral-500 underline underline-offset-4"
              href={`${apiBase}/health`}
            >
              {apiBase}/health
            </a>
          </p>
        </section>
      </div>
    </main>
  );
}
