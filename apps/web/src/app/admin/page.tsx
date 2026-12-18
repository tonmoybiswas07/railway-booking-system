"use client";

import Link from "next/link";

const modules = [
  { href: "/admin/stations", title: "Stations", description: "Manage station codes, names, city, and active state." },
  { href: "/admin/trains", title: "Trains", description: "Manage unique train numbers, names, and active state." },
  { href: "/admin/routes", title: "Routes", description: "Build ordered station stops with arrival/departure offsets." },
  { href: "/admin/schedules", title: "Schedules & seats", description: "Configure journey templates, generate occurrences, and inspect coaches/seats." },
  { href: "/admin/refunds", title: "Refunds", description: "Track passenger refund requests and record refund progress and outcomes." },
];

export default function AdminPage() {
  return (
    <div>
      <h2 className="font-display text-2xl font-semibold text-navy-950">Operations console</h2>
      <p className="mt-2 max-w-2xl text-sm text-navy-700">All management endpoints are protected by backend RBAC.</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {modules.map((m) => (
          <Link key={m.href} href={m.href} className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm hover:border-coral-500">
            <h3 className="font-display text-xl font-semibold text-navy-950">{m.title}</h3>
            <p className="mt-2 text-sm text-navy-700">{m.description}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
