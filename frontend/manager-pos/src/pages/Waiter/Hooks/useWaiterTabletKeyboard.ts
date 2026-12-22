import {
  createContext,
  useContext,
  useEffect,
  useRef,
} from "react";

export interface WaiterTabletKeyboardTarget {
  id: string;
  label: string;
  onKeyPress: (key: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onEnter?: () => void;
}

export interface WaiterTabletKeyboardContextValue {
  isOpen: boolean;
  activeId: string | null;
  openFor: (target: WaiterTabletKeyboardTarget) => void;
  toggleFor: (target: WaiterTabletKeyboardTarget) => void;
  updateTarget: (target: WaiterTabletKeyboardTarget) => void;
  unregisterTarget: (id: string) => void;
  closeKeyboard: () => void;
}

const NOOP_CONTEXT: WaiterTabletKeyboardContextValue = {
  isOpen: false,
  activeId: null,
  openFor: () => {},
  toggleFor: () => {},
  updateTarget: () => {},
  unregisterTarget: () => {},
  closeKeyboard: () => {},
};

export const WaiterTabletKeyboardContext =
  createContext<WaiterTabletKeyboardContextValue>(NOOP_CONTEXT);

export function useWaiterTabletKeyboardField(
  target: WaiterTabletKeyboardTarget | null,
) {
  const ctx = useContext(WaiterTabletKeyboardContext);
  const latestRef = useRef(target);

  const targetId = target?.id ?? null;

  useEffect(() => {
    latestRef.current = target;
    if (target) {
      ctx.updateTarget(target);
    }
  });

  const unregisterTarget = ctx.unregisterTarget;

  useEffect(() => {
    return () => {
      if (targetId) {
        unregisterTarget(targetId);
      }
    };
  }, [unregisterTarget, targetId]);

  return {
    isActive: Boolean(targetId && ctx.isOpen && ctx.activeId === targetId),
    open: () => {
      if (latestRef.current) ctx.openFor(latestRef.current);
    },
    toggle: () => {
      if (latestRef.current) ctx.toggleFor(latestRef.current);
    },
    close: ctx.closeKeyboard,
  };
}
