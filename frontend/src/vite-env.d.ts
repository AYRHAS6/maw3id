/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the api-gateway when it is not the app's own origin (default: same origin, /api proxied). */
  readonly VITE_API_BASE_URL?: string;
  /** Host name of the provider's portal (TIKO_PORTAL_HOST), besides localhost. */
  readonly VITE_PORTAL_HOST?: string;
  /** Host name of the staff space (TIKO_APP_HOST). Empty: the portal serves the staff pages too. */
  readonly VITE_APP_HOST?: string;
  /** Keycloak, as the browser reaches it. */
  readonly VITE_KEYCLOAK_URL?: string;
  readonly VITE_KEYCLOAK_REALM?: string;
  readonly VITE_KEYCLOAK_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
