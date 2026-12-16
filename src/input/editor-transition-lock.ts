export type InputWorkspaceTransitionRelease = () => void;

/**
 * Synchronous, single-owner lock for the V1 -> V2 editor transition.
 * A release callback is idempotent so cleanup remains safe across errors.
 */
export function createInputWorkspaceTransitionLock() {
  let locked = false;

  return {
    isLocked: () => locked,
    acquire: (): InputWorkspaceTransitionRelease | null => {
      if (locked) return null;
      locked = true;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        locked = false;
      };
    },
  };
}
