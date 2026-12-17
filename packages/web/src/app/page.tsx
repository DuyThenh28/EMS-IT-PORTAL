import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { PublicHomePage } from "@/components/public/PublicHomePage";

export default async function Home(props: { searchParams?: Promise<{ q?: string; request?: string }> }) {
  const searchParams = await props.searchParams;
  const q = searchParams?.q?.trim();

  // If public tracking query 'q' is present, render PublicHomePage so everyone sees progress on public tracking page
  if (!q) {
    const session = await getServerSession(authOptions);
    const role = String(session?.user?.role ?? "").trim().toUpperCase();

    // Staff go to request detail or portal dashboard when no ?q= is present
    if (role === "AGENT" || role === "IT" || role === "ADMIN") {
      const reqId = searchParams?.request;
      if (reqId) {
        redirect(`/it?request=${encodeURIComponent(reqId)}`);
      }
      redirect("/dashboard");
    }
  }

  // Unauthenticated or USER role or tracking via ?q= → public request page
  return <PublicHomePage />;
}
