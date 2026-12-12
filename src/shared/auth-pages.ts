/**
 * Sign-in and authorisation pages are left completely alone: no recolouring, no
 * ad filtering, no script injection, no popup juggling. Embedded browsers break
 * these flows when anything gets between the page and the site's own scripts,
 * so Harbor steps out of the way and lets them load exactly as the provider
 * intends.
 */

/** Hosts that exist to authenticate you (used to leave their traffic unfiltered). */
const AUTH_PROVIDER_HOSTS = [
  /^accounts\.google\.com$/i,
  /^accounts\.youtube\.com$/i,
  /^login\.microsoftonline\.com$/i,
  /^login\.live\.com$/i,
  /^login\.microsoft\.com$/i,
  /^appleid\.apple\.com$/i,
  /^idmsa\.apple\.com$/i,
  /^signin\.aws\.amazon\.com$/i,
  /^auth0\.com$/i,
  /^[a-z0-9-]+\.auth0\.com$/i,
  /^[a-z0-9-]+\.okta\.com$/i,
  /^[a-z0-9-]+\.onelogin\.com$/i,
  /^[a-z0-9-]+\.duosecurity\.com$/i,
  /^login\.gov$/i,
  /^id\.epicgames\.com$/i,
  /^accounts\.epicgames\.com$/i,
  /^login\.steampowered\.com$/i,
  /^login\.twitch\.tv$/i,
  /^passport\.twitch\.tv$/i
]

/** Paths that mean "this page is a sign-in flow", on any host. */
const AUTH_PATHS = [
  /(^|\/)(login|log-in|signin|sign-in|sign_in|auth|authenticate|authorization|authorize|oauth2?|sso|saml|users\/sign_in|account\/login|id\/login|connect\/authorize)(\/|$)/i,
  /(^|\/)i\/flow\/login(\/|$)/i,
  /(^|\/)o\/oauth2(\/|$)/i,
  /(^|\/)v3\/signin(\/|$)/i
]

/** Providers whose root path is itself the sign-in form. */
const BARE_AUTH_HOSTS =
  /(^|\.)(accounts\.google\.com|accounts\.youtube\.com|login\.microsoftonline\.com|login\.live\.com|appleid\.apple\.com|login\.gov|id\.epicgames\.com|accounts\.epicgames\.com|login\.steampowered\.com|login\.twitch\.tv)$/i

/**
 * True for any URL that belongs to a sign-in / authorisation flow. Paths are
 * checked on every site (so `example.com/login` counts too), then the handful
 * of providers that serve the form from their root.
 */
export function isAuthPage(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }

  if (AUTH_PATHS.some((pattern) => pattern.test(url.pathname))) return true

  const host = url.hostname.toLowerCase()
  if (BARE_AUTH_HOSTS.test(host)) {
    return url.pathname === '/' || url.pathname === ''
  }
  return false
}

/** True when the host itself is an authentication provider. */
export function isAuthHost(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase()
    return AUTH_PROVIDER_HOSTS.some((pattern) => pattern.test(host))
  } catch {
    return false
  }
}
