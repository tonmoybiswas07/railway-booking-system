import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/auth-provider";
import { SiteNav } from "@/components/site-nav";

export const metadata: Metadata = {
  title: "RailLedger — Express Railway Ticketing & Operations",
  description:
    "Search routes, reserve segment-aware railway seats, pay securely with server-side verification, and board with signed QR e-tickets.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-ivory-50 text-navy-950 ivory-subtle-bg selection:bg-coral-500/20 selection:text-navy-950">
        <AuthProvider>
          <SiteNav />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
