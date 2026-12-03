import type { OrderInput, Phase } from '@diplomacy/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { describe, expect, test, vi } from 'vitest';
import { renderHook } from 'vitest-browser-react';

import { makePhase, problemResponse, worker } from '../../../test/msw';
import { currentPhaseQueryKey } from '../hooks';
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

  test('keeps a change still saving when a refetch lands first, so the next save carries it', async () => {
    const moves: OrderInput[] = [
      { action: 'hold', unit: 'par' },
      { action: 'hold', unit: 'bre' },
    ];
    let releaseFirstSave = () => {};
    const server = mockServer({
      legal: moves,
      firstSave: new Promise<void>((resolve) => (releaseFirstSave = resolve)),
    });
    const { result, queryClient } = await renderOrders();
    await expect.poll(() => result.current.legal).toEqual(moves);

    result.current.setOrder(moves[0]!);
    await queryClient.refetchQueries({ queryKey: ['games', GAME_ID] });
    result.current.setOrder(moves[1]!);
    releaseFirstSave();

    await expect.poll(() => server.saved).toEqual(moves);
  });

  test("doesn't let a refetch sent before a save bring back the set it replaced", async () => {
    const moves: OrderInput[] = [
      { action: 'hold', unit: 'par' },
      { action: 'hold', unit: 'bre' },
    ];
    let releaseFirstSave = () => {};
    const server = mockServer({
      legal: moves,
      firstSave: new Promise<void>((resolve) => (releaseFirstSave = resolve)),
    });
    const { result, queryClient } = await renderOrders();
    await expect.poll(() => result.current.legal).toEqual(moves);

    result.current.setOrder(moves[0]!);
    const releaseLoad = server.holdLoads();
    void queryClient.refetchQueries({ queryKey: ['games', GAME_ID, 'orders'] });
    await expect.poll(() => server.heldLoads).toBe(1);
    releaseFirstSave();
    await expect.poll(() => result.current.saving).toBe(false);
    releaseLoad();
    await new Promise((resolve) => setTimeout(resolve, 50));
    result.current.setOrder(moves[1]!);

    await expect.poll(() => server.saved).toEqual(moves);
  });

  test('takes back a ready when an order is saved, as the server does', async () => {
    mockServer({ legal: builds });
    const { result, queryClient } = await renderOrders();
    await expect.poll(() => result.current.legal).toEqual(builds);
    const phase = makePhase({ id: PHASE_ID });
    queryClient.setQueryData(currentPhaseQueryKey(GAME_ID), {
      ...phase,
      readiness: { ...phase.readiness, ready: true },
    });

    result.current.setOrder(builds[0]!);

    await expect
      .poll(() => queryClient.getQueryData<Phase>(currentPhaseQueryKey(GAME_ID))?.readiness.ready)
      .toBe(false);
  });

  test('says when the orders fail to load, and loads them on retry', async () => {
    const server = mockServer({ legal: builds });
    server.failLoads(true);
    const { result } = await renderOrders();

    await expect.poll(() => result.current.loadError).toBeTruthy();
    expect(result.current.legal).toEqual([]);
    server.failLoads(false);
    result.current.retry();
    await expect.poll(() => result.current.legal).toEqual(builds);
    expect(result.current.loadError).toBeNull();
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

async function renderOrders() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = await renderHook(() => useOrders(GAME_ID, PHASE_ID), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  return { ...view, queryClient };
}

function mockServer({
  legal,
  beforeSaved,
  firstSave,
}: {
  legal: OrderInput[];
  beforeSaved?: Promise<void>;
  /** Holds the first save until it settles, so the test can act while it is on its way. */
  firstSave?: Promise<void>;
}) {
  let saved: OrderInput[] = [];
  let refusal: string | undefined;
  let failing = false;
  let saves = 0;
  let loadsHeld: Promise<void> | undefined;
  let heldLoads = 0;
  const asOrders = (orders: OrderInput[]) =>
    orders.map((order) => ({ id: order.unit, order, result: null }));
  worker.use(
    http.get('/api/games/:gameId/phases/current/legal-orders', () =>
      HttpResponse.json({ orders: legal }),
    ),
    http.get('/api/games/:gameId/phases/current/orders', async () => {
      if (failing) {
        return problemResponse(503, 'The server is busy.');
      }
      // Answers with the set as it stood when asked, however late the answer.
      const asked = saved;
      if (loadsHeld) {
        heldLoads += 1;
        await loadsHeld;
        return HttpResponse.json(asOrders(asked));
      }
      await beforeSaved;
      return HttpResponse.json(asOrders(saved));
    }),
    http.put('/api/games/:gameId/phases/:phaseId/orders', async ({ request }) => {
      const { orders } = (await request.json()) as { orders: OrderInput[] };
      saves += 1;
      if (saves === 1) {
        await firstSave;
      }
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
    failLoads(fail: boolean) {
      failing = fail;
    },
    get heldLoads() {
      return heldLoads;
    },
    /** Holds loads of the saved set until the returned function is called. */
    holdLoads() {
      let release = () => {};
      loadsHeld = new Promise<void>((resolve) => (release = resolve));
      return () => {
        loadsHeld = undefined;
        release();
      };
    },
  };
}
