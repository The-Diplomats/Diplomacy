export const PHASE_TYPES = ['movement', 'retreat', 'build'] as const;
export type PhaseType = (typeof PHASE_TYPES)[number];

// Consecutive missed phases that lock a human seat; its units then take default orders.
export const AFK_LOCK_THRESHOLD = 3;
