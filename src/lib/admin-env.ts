export function normalizeAdminIdentifier(value: string) {
  return value.trim().toLowerCase();
}

export function getSeedAdminIdentifiers() {
  return (process.env.ADMIN_USERS ?? '')
    .split(',')
    .map(normalizeAdminIdentifier)
    .filter(Boolean);
}

export function isOktaConfigured() {
  return Boolean(process.env.OKTA_CLIENT_ID && process.env.OKTA_ISSUER);
}

export function isLocalAdminCredentialsEnabled() {
  return process.env.NODE_ENV !== 'production' && !isOktaConfigured() && getSeedAdminIdentifiers().length > 0;
}

export function hasAdminAuthProvider() {
  return isOktaConfigured() || isLocalAdminCredentialsEnabled();
}
