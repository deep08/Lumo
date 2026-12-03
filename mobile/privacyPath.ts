export function isPrivacyPath(pathname: string): boolean {
  return pathname === "/privacy" || pathname === "/privacy/";
}

export function currentPathIsPrivacy(): boolean {
  if (typeof window === "undefined") return false;
  return isPrivacyPath(window.location.pathname);
}
