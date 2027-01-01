import { notFound } from "next/navigation";
import { getServerAuthState } from "@/lib/auth/session";
import { getStorageProvider } from "@/lib/storage";
import type { PublicApiKey } from "@/lib/types";
import { AuthGate } from "@/components/auth/AuthGate";
import { ProjectDetailClient } from "@/components/projects/ProjectDetailClient";

export const dynamic = "force-dynamic";

interface ProjectPageProps {
  params: Promise<{ projectId: string }>;
}

export default async function ProjectDetailPage({ params }: ProjectPageProps) {
  const authState = await getServerAuthState();

  if (authState.status === "unauthenticated") {
    return <AuthGate />;
  }

  if (authState.status === "forbidden") {
    return <AuthGate forbiddenMessage={authState.message} />;
  }

  const { projectId } = await params;
  const storage = getStorageProvider();
  const project = await storage.getProject(projectId);

  if (!project) {
    notFound();
  }

  const [rawApiKeys, collections, recentUploads, users] = await Promise.all([
    storage.listApiKeys(projectId),
    storage.listCollections(projectId),
    storage.listUploads(projectId, 30),
    storage.listUsers(projectId, 100),
  ]);

  const apiKeys: PublicApiKey[] = rawApiKeys.map(
    ({ keyHash: _omitted, ...rest }) => {
      void _omitted;
      return rest;
    }
  );

  return (
    <ProjectDetailClient
      initialProject={project}
      initialApiKeys={apiKeys}
      initialCollections={collections}
      initialUploads={recentUploads}
      initialUsers={users}
      ownerEmail={authState.session.email}
    />
  );
}
