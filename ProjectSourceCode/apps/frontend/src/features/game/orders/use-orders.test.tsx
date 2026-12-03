import type { OrderInput } from '@diplomacy/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { describe, expect, test, vi } from 'vitest';
import { renderHook } from 'vitest-browser-react';

import { worker } from '../../../test/msw';
import { useOrders } from './use-orders';

const GAME_ID = 'game-1';
const PHASE_ID = 'phase-1';

const builds: OrderInput[] = [
  { action: 'build', unit: 'stp', unitType: 'army' },
  { action: 'build', unit: 'stp/nc', unitType: 'fleet' },
];

describe('useOrders', () => {
  test('offers no orders until the saved set has loaded, since a save replaces it', async () => {
    let releaseSaved = () => {};
    const savedServed = new Promise<void>((resolve) => (releaseSaved = resolve));
    mockServer({ legal: builds, beforeSaved: savedServed });
    const { result } = await renderOrders();

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.legal).toEqual([]);
    releaseSaved();
    await expect.poll(() => result.current.legal).toEqual(builds);
  });

  test('a fleet build replaces an army build in the same province', async () => {
    const server = mockServer({ legal: builds });
    const { result } = await renderOrders();
    await expect.poll(() => result.current.legal).toEqual(builds);

    result.current.setOrder(builds[0]!);
    result.current.setOrder(builds[1]!);

    await expect.poll(() => server.saved).toEqual([builds[1]]);
    expect(result.current.orders).toEqual([builds[1]]);
  });

  test('says when a build is refused, since its row goes once the orders reload', async () => {
    const server = mockServer({ legal: builds });
    const { result } = await renderOrders();
    await expect.poll(() => result.current.legal).toEqual(builds);
    server.refuse('owed only 1 build');
    const toastError = vi.spyOn(toast, 'error');

    result.current.setOrder(builds[0]!);

    await expect
      .poll(() => toastError.mock.calls)
      .toEqual([['Build not saved: owed only 1 build']]);
    await expect.poll(() => result.current.orders).toEqual([]);
  });
});

function renderOrders() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return renderHook(() => useOrders(GAME_ID, PHASE_ID), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

function mockServer({ legal, beforeSaved }: { legal: OrderInput[]; beforeSaved?: Promise<void> }) {
  let saved: OrderInput[] = [];
  let refusal: string | undefined;
  const asOrders = (orders: OrderInput[]) =>
    orders.map((order) => ({ id: order.unit, order, result: null }));
  worker.use(
    http.get('/api/games/:gameId/phases/current/legal-orders', () =>
      HttpResponse.json({ orders: legal }),
    ),
    http.get('/api/games/:gameId/phases/current/orders', async () => {
      await beforeSaved;
      return HttpResponse.json(asOrders(saved));
    }),
    http.put('/api/games/:gameId/phases/:phaseId/orders', async ({ request }) => {
      const { orders } = (await request.json()) as { orders: OrderInput[] };
      if (refusal) {
        return HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Invalid orders',
            status: 422,
            problems: orders.map((_, index) => ({ index, reason: refusal })),
          },
          { status: 422 },
        );
      }
      saved = orders;
      return HttpResponse.json(asOrders(orders));
    }),
  );
  return {
    get saved() {
      return saved;
    },
    refuse(reason: string) {
      refusal = reason;
    },
  };
}
