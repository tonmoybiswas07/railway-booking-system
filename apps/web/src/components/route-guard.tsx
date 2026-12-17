"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./auth-provider";
import type { Role } from "@/lib/auth";

export function RouteGuard({
  children,
  allow,
}: {
  children: React.ReactNode;
  allow: Role[];
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!allow.includes(user.role)) {
      router.replace("/unauthorized");
    }
  }, [user, loading, allow, router]);

  if (loading) return <div className="p-8 text-navy-700">Loading...</div>;
  if (!user || !allow.includes(user.role)) return <div className="p-8 text-navy-700">Checking access...</div>;
  return <>{children}</>;
}
