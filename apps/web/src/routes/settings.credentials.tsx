import { createRoute } from '@tanstack/react-router';

import { rootRoute } from '../app/root-route.js';
import { CredentialsSurface } from '../surfaces/settings/credentials/credentials-route.js';

export interface CredentialsSearch {
  /** `?add=<name>`: open the side panel on that credential (Health links here). */
  readonly add?: string | undefined;
}

/** A credential name a link may carry (`CREDENTIAL_KEY_PATTERN`). */
const CREDENTIAL_NAME = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/u;

function CredentialsRouteView(): React.ReactNode {
  const { add } = credentialsRoute.useSearch();
  return (
    <CredentialsSurface
      addKey={typeof add === 'string' && CREDENTIAL_NAME.test(add) ? add : undefined}
    />
  );
}

export const credentialsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/credentials',
  validateSearch: (search: Record<string, unknown>): CredentialsSearch => ({
    add:
      typeof search.add === 'string' && CREDENTIAL_NAME.test(search.add) ? search.add : undefined,
  }),
  component: CredentialsRouteView,
});
