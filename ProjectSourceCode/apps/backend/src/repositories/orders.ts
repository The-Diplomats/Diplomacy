import { type DbExecutor, type OrderRow, orders } from '@diplomacy/db';
import type { Order } from '@diplomacy/game-types';
import { and, eq } from 'drizzle-orm';

export interface SavedOrder {
  readonly id: string;
  readonly order: Order;
  readonly result: OrderRow['result'];
}

// Both methods return orders sorted by unit, so a save and a later read list them the same way.
export interface OrderRepository {
  /** Replaces everything the player ordered this phase with `submitted`. */
  replaceForPlayer(input: {
    gameId: string;
    phaseId: string;
    playerId: string;
    submitted: readonly Order[];
  }): Promise<SavedOrder[]>;

  listForPlayer(input: { phaseId: string; playerId: string }): Promise<SavedOrder[]>;
}

export function createOrderRepository(db: DbExecutor): OrderRepository {
  return {
    async replaceForPlayer({ gameId, phaseId, playerId, submitted }) {
      await db
        .delete(orders)
        .where(and(eq(orders.phaseId, phaseId), eq(orders.playerId, playerId)));
      if (submitted.length === 0) {
        return [];
      }
      const rows = await db
        .insert(orders)
        .values(
          submitted.map(({ unit, action, ...orderData }) => ({
            gameId,
            phaseId,
            playerId,
            unit,
            action,
            orderData,
          })),
        )
        .returning();
      return byUnit(rows);
    },

    async listForPlayer({ phaseId, playerId }) {
      const rows = await db
        .select()
        .from(orders)
        .where(and(eq(orders.phaseId, phaseId), eq(orders.playerId, playerId)));
      return byUnit(rows);
    },
  };
}

// Sorted in code rather than SQL so both methods agree regardless of the database collation.
function byUnit(rows: readonly OrderRow[]): SavedOrder[] {
  return [...rows]
    .sort((first, second) => (first.unit < second.unit ? -1 : first.unit > second.unit ? 1 : 0))
    .map(toSavedOrder);
}

function toSavedOrder(row: OrderRow): SavedOrder {
  // Rows are only written from orders that passed validateOrders, so the stored action and
  // details always form a valid Order.
  const order = { ...row.orderData, unit: row.unit, action: row.action } as Order;
  return { id: row.id, order, result: row.result };
}
