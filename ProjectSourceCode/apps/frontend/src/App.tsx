import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';

import { shouldRetryQuery } from './api/errors.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LoadFailedScreen } from './components/LoadFailedScreen.tsx';
import { LoadingOverlay } from './components/LoadingOverlay.tsx';
import { LoadingScreen } from './components/LoadingScreen.tsx';
import { Toaster } from './components/ui/sonner.tsx';
import { AuthGate } from './features/auth/AuthGate.tsx';
import { reportIfUnavailable } from './features/maintenance/maintenance.ts';
import { MaintenanceOverlay } from './features/maintenance/MaintenanceOverlay.tsx';
import { MapBackdrop } from './features/map/MapBackdrop.tsx';
import { afterNextPaint } from './lib/after-paint.ts';
import {
  AuthPanel,
  GamePage,
  GameRules,
  JoinGameLinkPage,
  JoinLinkPage,
  LobbyPage,
  preloadPages,
} from './pages.ts';

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: reportIfUnavailable }),
  mutationCache: new MutationCache({ onError: reportIfUnavailable }),
  defaultOptions: { queries: { retry: shouldRetryQuery } },
});

export function App() {
  usePreloadedPages();

  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="light"
      enableSystem={false}
      enableColorScheme={false}
      disableTransitionOnChange
    >
      <QueryClientProvider client={queryClient}>
        <LoadingOverlay />
        <MaintenanceOverlay />
        <Toaster position="top-center" />
        <BrowserRouter>
          <MapBackdrop />
          {/* Pages are preloaded after the first paint, so this only shows on the first load. */}
          {/* A page's chunk can fail to load, e.g. after a deploy; reloading picks up the new one. */}
          <ErrorBoundary
            fallback={
              <LoadFailedScreen
                title="Couldn't load the page"
                onRetry={() => window.location.reload()}
              />
            }
          >
            <Suspense fallback={<LoadingScreen label="Loading the page" />}>
              <Routes>
                <Route path="/" element={<Navigate to="/lobby" replace />} />
                <Route path="/auth/login" element={<AuthPanel mode="login" />} />
                <Route path="/auth/register" element={<AuthPanel mode="register" />} />
                <Route
                  path="/auth/register/verify"
                  element={<AuthPanel mode="register-verify" />}
                />
                <Route path="/auth/password-reset" element={<AuthPanel mode="password-reset" />} />
                <Route path="/auth/oauth/complete" element={<AuthPanel mode="oauth-complete" />} />
                <Route
                  path="/auth/password-reset/verify"
                  element={<AuthPanel mode="password-reset-verify" />}
                />
                <Route
                  path="/lobby"
                  element={
                    <AuthGate>
                      <LobbyPage />
                    </AuthGate>
                  }
                />
                <Route
                  path="/join/:code"
                  element={
                    <AuthGate>
                      <JoinLinkPage />
                    </AuthGate>
                  }
                />
                <Route
                  path="/game/:id"
                  element={
                    <AuthGate>
                      <GamePage />
                    </AuthGate>
                  }
                />
                <Route
                  path="/game/:id/join"
                  element={
                    <AuthGate>
                      <JoinGameLinkPage />
                    </AuthGate>
                  }
                />
                <Route path="/rules" element={<GameRules />} />
                <Route path="*" element={<Navigate to="/lobby" replace />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

// Fetched once the first page has painted, so moving between pages never waits on the network.
function usePreloadedPages() {
  useEffect(() => afterNextPaint(preloadPages), []);
}
