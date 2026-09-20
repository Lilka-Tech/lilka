/**
 * Login return-path handoff. Features that defer authentication to the moment
 * of an action (e.g. a marketplace purchase) store where the user should land
 * after signing in; the login page consumes it instead of the default route.
 */
export const LOGIN_RETURN_PATH_KEY = 'lilka:login-return-path';

/** Persist the current in-app location so login can return to it afterwards. */
export function saveLoginReturnPath(path: string = `${window.location.pathname}${window.location.search}${window.location.hash}`): string {
  window.localStorage.setItem(LOGIN_RETURN_PATH_KEY, path);
  return path;
}

/** Read and consume the stored login return path. Only in-app paths are honored. */
export function consumeLoginReturnPath(): string | null {
  const path = window.localStorage.getItem(LOGIN_RETURN_PATH_KEY);
  if (path) window.localStorage.removeItem(LOGIN_RETURN_PATH_KEY);
  return path?.startsWith('/') ? path : null;
}
