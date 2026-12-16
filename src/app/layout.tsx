import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";
import { getDb } from "@/lib/db";
import { plaidConfigured } from "@/lib/plaid";

export const metadata: Metadata = {
  title: "Ledgerly · Personal finance",
  description: "Every account, every dollar, and who still owes you.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const db = getDb();
  const reimb = (
    db
      .prepare("SELECT COUNT(*) AS n FROM claim_view WHERE status = 'open' AND received < amount - 0.005")
      .get() as { n: number }
  ).n;
  return (
    <html lang="en">
      <body>
        <div className="flex min-h-screen flex-col lg:flex-row">
          <Sidebar counts={{ reimb }} canSync={plaidConfigured()} />
          <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:py-8">
            <div className="mx-auto max-w-[1200px]">{children}</div>
          </main>
        </div>
      </body>
    </html>
  );
}
