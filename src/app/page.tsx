import { getServerAuthState } from "@/lib/auth/session";
import { getStorageProvider } from "@/lib/storage";
import { AuthGate } from "@/components/auth/AuthGate";
import { DashboardClient } from "@/components/dashboard/DashboardClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const authState = await getServerAuthState();

  if (authState.status === "unauthenticated") {
    return <AuthGate />;
  }

  if (authState.status === "forbidden") {
    return <AuthGate forbiddenMessage={authState.message} />;
  }

  const storage = getStorageProvider();
  const [meta, projects] = await Promise.all([
    storage.ensureAppMeta(authState.session.email),
    storage.listProjects(),
  ]);

  return (
    <DashboardClient
      initialMeta={meta}
      initialProjects={projects}
      ownerEmail={authState.session.email}
    />
  );
}
