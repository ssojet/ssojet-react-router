// In an app this is `import { createSSOJet } from '@ssojet/react-router/server'`.
import { createSSOJet } from '../../../../src/server'

// Reads SSOJET_* and APP_BASE_URL from process.env, and throws at startup when
// they are missing.
export const ssojet = createSSOJet({ forwardLoginParams: ['login_hint'] })
