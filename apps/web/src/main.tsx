import { ChakraProvider } from '@chakra-ui/react';
import { ConvexAuthProvider } from '@convex-dev/auth/react';
import { ConvexReactClient } from 'convex/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from '@convex/_generated/api';
import { App } from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { ColorModeProvider } from './theme/ColorModeContext';
import { system } from './theme/system';

const convexUrl =
  import.meta.env.VITE_CONVEX_URL ??
  import.meta.env.CONVEX_URL ??
  'http://127.0.0.1:3210';

const convex = new ConvexReactClient(convexUrl);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ColorModeProvider>
      <ChakraProvider value={system}>
        <ToastProvider>
          <AppErrorBoundary scopeLabel="Synko">
            <ConvexAuthProvider
              client={convex}
              api={{
                refreshSession: api.auth.refreshSession,
                signOut: api.auth.signOut,
                isAuthenticated: api.auth.isAuthenticated,
              }}
            >
              <App />
            </ConvexAuthProvider>
          </AppErrorBoundary>
        </ToastProvider>
      </ChakraProvider>
    </ColorModeProvider>
  </StrictMode>,
);
