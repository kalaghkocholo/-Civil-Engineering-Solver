export type InputWorkspaceTransitionRelease = () => void;

export type InputWorkspaceTransitionActivity = {
  activeFileImports: number;
  activeStroke: boolean;
  activePan: boolean;
  activeDrag: boolean;
  activeResize: boolean;
  activePinch: boolean;
  activePointers: number;
  hasPendingEditorDraft: boolean;
};

/** A transition may start only when no asynchronous import or pointer interaction can still commit V1 state. */
export function canAcquireInputWorkspaceTransition(activity: InputWorkspaceTransitionActivity): boolean {
  return activity.activeFileImports === 0
    && !activity.activeStroke
    && !activity.activePan
    && !activity.activeDrag
    && !activity.activeResize
    && !activity.activePinch
    && activity.activePointers === 0
    && !activity.hasPendingEditorDraft;
}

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
