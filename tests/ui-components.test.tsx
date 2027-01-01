// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AppMeta,
  CollectionMeta,
  ProjectRecord,
  PublicApiKey,
  UploadRecord,
} from "@/lib/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/auth/firebase-client", () => ({
  signInWithGooglePopup: vi.fn(),
  signOutFirebase: vi.fn(),
}));

import { AuthGate } from "@/components/auth/AuthGate";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { ProjectDetailClient } from "@/components/projects/ProjectDetailClient";

const SAMPLE_META: AppMeta = {
  schemaVersion: 1,
  ownerEmail: "owner@example.com",
  totalProjectsCreated: 2,
  activeProjectCount: 2,
  totalCollectionsCreated: 3,
  totalDocumentsCreated: 12,
  totalDocumentsCount: 10,
  totalUploadsCount: 4,
  totalUploadBytes: 20480,
  totalApiRequests: 48,
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T01:00:00.000Z",
};

const SAMPLE_PROJECT: ProjectRecord = {
  id: "proj_demo123456",
  name: "Portfolio Backend",
  slug: "portfolio-backend",
  description: "Personal site CMS & gallery",
  status: "active",
  provider: "firestore",
  security: {
    web: {
      enabled: true,
      enforceOrigin: true,
      allowedOrigins: ["https://portfolio.example.com"],
    },
    mobile: {
      enabled: true,
      requireAppId: true,
      allowedAppIds: ["com.example.portfolio"],
    },
  },
  stats: {
    collectionsCount: 1,
    documentsCount: 5,
    documentsCreatedTotal: 5,
    uploadsCount: 1,
    uploadBytesTotal: 4096,
    apiRequestsTotal: 22,
    lastRequestAt: "2027-01-01T01:00:00.000Z",
  },
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T01:00:00.000Z",
};

const SAMPLE_KEYS: PublicApiKey[] = [
  {
    id: "key_web123456",
    projectId: SAMPLE_PROJECT.id,
    name: "Production Web",
    scope: "web",
    prefix: "ed_web_",
    last4: "9f2a",
    status: "active",
    createdAt: "2027-01-01T00:00:00.000Z",
    lastUsedAt: null,
  },
];

const SAMPLE_COLLECTIONS: CollectionMeta[] = [
  {
    name: "posts",
    projectId: SAMPLE_PROJECT.id,
    documentsCount: 5,
    documentsCreatedTotal: 5,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T01:00:00.000Z",
  },
];

const SAMPLE_UPLOADS: UploadRecord[] = [
  {
    id: "upl_123456",
    projectId: SAMPLE_PROJECT.id,
    publicId: "easydb/proj_demo123456/hero",
    url: "https://res.cloudinary.com/demo/image/upload/v1/hero.png",
    format: "png",
    mimeType: "image/png",
    bytes: 4096,
    width: 800,
    height: 600,
    folder: "easydb/proj_demo123456",
    createdAt: "2027-01-01T01:00:00.000Z",
  },
];

describe("Responsive UI components", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ documents: [], total: 0 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("renders AuthGate with Google Sign-In only and zero public landing/dashboard data", () => {
    render(<AuthGate />);

    expect(screen.getByText("EasyDB Console")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /sign in with google/i })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Active Projects/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Portfolio Backend/i)).not.toBeInTheDocument();

    cleanup();

    render(
      <AuthGate forbiddenMessage="This Google account is not authorized." />
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This Google account is not authorized."
    );
    expect(
      screen.getByRole("button", { name: /sign out & switch account/i })
    ).toBeInTheDocument();
  });

  it("renders DashboardClient with mobile/desktop responsive layout, metrics, and search filtering", () => {
    const { container } = render(
      <DashboardClient
        initialMeta={SAMPLE_META}
        initialProjects={[
          SAMPLE_PROJECT,
          {
            ...SAMPLE_PROJECT,
            id: "proj_second999",
            name: "Mobile Notes",
            slug: "mobile-notes",
            status: "disabled",
          },
        ]}
        ownerEmail="owner@example.com"
      />
    );

    expect(screen.getByRole("heading", { name: "Projects" })).toBeInTheDocument();
    expect(screen.getByText("Active Projects")).toBeInTheDocument();
    expect(screen.getByText("Portfolio Backend")).toBeInTheDocument();
    expect(screen.getByText("Mobile Notes")).toBeInTheDocument();

    // Responsive grid & mobile navigation assertions
    const statsGrid = screen.getByLabelText("Global storage metrics");
    expect(statsGrid.className).toContain("grid-cols-1");
    expect(statsGrid.className).toContain("sm:grid-cols-2");
    expect(statsGrid.className).toContain("lg:grid-cols-4");

    const mobileMenuButton = screen.getByRole("button", { name: /open menu/i });
    expect(mobileMenuButton.className).toContain("min-h-[44px]");
    expect(container.querySelector("div.md\\:hidden")).toBeTruthy();
    expect(container.querySelector("div.md\\:flex")).toBeTruthy();

    // Search filters projects cleanly
    const searchInput = screen.getByLabelText("Search projects");
    fireEvent.change(searchInput, { target: { value: "Portfolio" } });
    expect(screen.getByText("Portfolio Backend")).toBeInTheDocument();
    expect(screen.queryByText("Mobile Notes")).not.toBeInTheDocument();
  });

  it("renders ProjectDetailClient across Integration, Data Explorer, Uploads, and Security & Keys tabs", () => {
    const { container } = render(
      <ProjectDetailClient
        initialProject={SAMPLE_PROJECT}
        initialApiKeys={SAMPLE_KEYS}
        initialCollections={SAMPLE_COLLECTIONS}
        initialUploads={SAMPLE_UPLOADS}
        ownerEmail="owner@example.com"
      />
    );

    expect(
      screen.getByRole("heading", { name: "Portfolio Backend" })
    ).toBeInTheDocument();
    expect(screen.getByText("Web: 1 origin(s)")).toBeInTheDocument();
    expect(screen.getByText("Mobile: 1 app(s)")).toBeInTheDocument();

    // Responsive header flex direction
    expect(container.querySelector(".sm\\:flex-row")).toBeTruthy();

    // Switch through all tabs without errors
    fireEvent.click(screen.getByRole("tab", { name: /data explorer/i }));
    expect(
      screen.getByRole("heading", { name: "posts" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /authentication/i }));
    expect(screen.getByText("Authenticated users")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /uploads/i }));
    expect(screen.getByText(/easydb\/proj_demo123456\/hero/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /security & keys/i }));
    expect(screen.getByText("Production Web")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /integration/i }));
    expect(screen.getAllByText(/proj_demo123456/i).length).toBeGreaterThan(0);
  });
});
