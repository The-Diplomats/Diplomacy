import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, StrictMode } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router';
import { render } from 'vitest-browser-react';

import type { GameSocket } from '../api/socket';
import { Toaster } from '../components/ui/sonner';
import { SocketFactoryContext } from '../features/game/socket/context';
import { createFakeSocket } from './fake-socket';

type Options = {
  route?: string;
  /** The route pattern `ui` is mounted on, for components that read `useParams`. */
  path?: string;
  /** The game socket handed to `GameSocketProvider`; an unused fake by default. */
  socket?: GameSocket;
};

/**
 * Renders `ui` with a fresh query client and a router. Navigating to `/game/:id` shows "Game page
 * <id>" and anywhere else shows "Now at <path><query>", so tests can assert where a click led.
 */
export async function renderWithProviders(
  ui: ReactNode,
  { route = '/', path = '/', socket = createFakeSocket().socket }: Options = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const createSocket = () => socket;
  // Strict Mode as in main.tsx, so effects run twice here too and double-firing shows up.
  const result = await render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <SocketFactoryContext.Provider value={createSocket}>
          <MemoryRouter initialEntries={[route]}>
            <Routes>
              <Route path={path} element={ui} />
              {path !== '/game/:id' && <Route path="/game/:id" element={<GameMarker />} />}
              <Route path="*" element={<LocationMarker />} />
            </Routes>
          </MemoryRouter>
        </SocketFactoryContext.Provider>
        <Toaster />
      </QueryClientProvider>
    </StrictMode>,
  );
  return { result, queryClient };
}

function GameMarker() {
  const { id } = useParams();
  return <p>Game page {id}</p>;
}

function LocationMarker() {
  const location = useLocation();
  return (
    <p>
      Now at {location.pathname}
      {location.search}
    </p>
  );
}
