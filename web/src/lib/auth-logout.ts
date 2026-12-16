export type AuthProviderType = "sso" | "local" | null | undefined;
export type LaunchOriginType = "portal" | "direct" | null | undefined;
export type LogoutReasonType = "manual" | "idle_timeout" | "expired";

export interface LogoutNavigationParams {
  authProvider: AuthProviderType;
  launchOrigin: LaunchOriginType;
  ciamBaseUrl?: string | null;
  reason: LogoutReasonType;
  currentPath?: string | null;
  origin: string;
}

export interface LogoutNavigationResult {
  targetUrl: string;
  setManualLogin: boolean;
}

/**
 * Resolves the post-logout navigation target strictly per Central IAM Framework v2.19.0:
 * 1) Local / Break-Glass sessions (authProvider !== 'sso') -> ALWAYS stay on Spoke /backoffice login.
 * 2) SSO + Idle Timeout -> CIAM coordinated logout (?full_logout=1&reason=idle_timeout) -> Spoke /backoffice?reason=idle_timeout.
 * 3) SSO + Portal Launch (launchOrigin === 'portal') Manual/Expired Logout -> CIAM (?return_to_portal=1&post_logout_redirect_uri=...).
 * 4) SSO + Direct Launch (launchOrigin !== 'portal') Manual/Expired Logout -> CIAM (?full_logout=1&post_logout_redirect_uri=<spoke_/backoffice?local=1>).
 */
export function resolveLogoutNavigation(
  params: LogoutNavigationParams,
): LogoutNavigationResult {
  const { authProvider, launchOrigin, ciamBaseUrl, reason, currentPath, origin } = params;
  const cleanOrigin = String(origin || "").replace(/\/+$/, "");
  const cleanBase = String(ciamBaseUrl || "").trim().replace(/\/+$/, "");
  const isIdle = reason === "idle_timeout";

  const safeRedirectPath =
    currentPath && currentPath.startsWith("/backoffice/")
      ? currentPath
      : "/backoffice/dashboard";

  // Case 1: Strict Local Logout Isolation (never route to CIAM /portal or /oauth/logout)
  if (authProvider !== "sso" || !cleanBase) {
    if (isIdle) {
      return {
        targetUrl: `/backoffice?reason=idle_timeout&redirect_uri=${encodeURIComponent(safeRedirectPath)}`,
        setManualLogin: false,
      };
    }
    return {
      targetUrl: "/backoffice?local=1",
      setManualLogin: true,
    };
  }

  // Case 2: SSO + Idle Timeout -> Coordinated full logout and return to Spoke idle notice
  if (isIdle) {
    const spokeIdleLoginUrl = `${cleanOrigin}/backoffice?reason=idle_timeout&redirect_uri=${encodeURIComponent(safeRedirectPath)}`;
    return {
      targetUrl: `${cleanBase}/api/v1/oauth/logout?full_logout=1&reason=idle_timeout&post_logout_redirect_uri=${encodeURIComponent(spokeIdleLoginUrl)}`,
      setManualLogin: false,
    };
  }

  // Case 3 & 4: Manual / Session Expired SSO Logout (Entry-Origin-Aware)
  const spokeManualLoginUrl = `${cleanOrigin}/backoffice?local=1`;
  if (launchOrigin === "portal") {
    return {
      targetUrl: `${cleanBase}/api/v1/oauth/logout?return_to_portal=1&post_logout_redirect_uri=${encodeURIComponent(spokeManualLoginUrl)}`,
      setManualLogin: false,
    };
  }

  return {
    targetUrl: `${cleanBase}/api/v1/oauth/logout?full_logout=1&post_logout_redirect_uri=${encodeURIComponent(spokeManualLoginUrl)}`,
    setManualLogin: true,
  };
}
