import type { ProjectRecord } from "@/lib/types";
import { SecurityError } from "@/lib/security/types";

export function extractMobileAppId(req: Request): string | null {
  const primary = req.headers.get("x-mobile-app-id");
  if (primary && primary.trim().length > 0) {
    return primary.trim();
  }
  const fallback = req.headers.get("x-app-id");
  if (fallback && fallback.trim().length > 0) {
    return fallback.trim();
  }
  return null;
}

export function evaluateMobileAccess(
  project: ProjectRecord,
  req: Request
): string | null {
  if (!project.security.mobile.enabled) {
    throw new SecurityError(
      "MOBILE_ACCESS_DISABLED",
      403,
      "Mobile API access is disabled for this project."
    );
  }

  const appId = extractMobileAppId(req);
  const { requireAppId, allowedAppIds } = project.security.mobile;

  if (requireAppId || allowedAppIds.length > 0) {
    if (!appId || !allowedAppIds.includes(appId)) {
      throw new SecurityError(
        "MOBILE_APP_NOT_ALLOWED",
        403,
        "Mobile app identifier is missing or not allowed for this project."
      );
    }
  }

  return appId;
}
