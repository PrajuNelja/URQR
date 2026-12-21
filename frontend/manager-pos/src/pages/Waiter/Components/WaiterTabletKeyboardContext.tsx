import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { VirtualKeyboard } from "@/components/Keyboard/VirtualKeyboard";
import {
  WaiterTabletKeyboardContext,
  type WaiterTabletKeyboardContextValue,
  type WaiterTabletKeyboardTarget,
} from "../Hooks/useWaiterTabletKeyboard";

export function WaiterTabletKeyboardProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [activeTarget, setActiveTarget] =
    useState<WaiterTabletKeyboardTarget | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const activeTargetRef = useRef<WaiterTabletKeyboardTarget | null>(null);

  const openFor = useCallback((target: WaiterTabletKeyboardTarget) => {
    activeTargetRef.current = target;
    setActiveTarget(target);
    setIsOpen(true);
  }, []);

  const toggleFor = useCallback((target: WaiterTabletKeyboardTarget) => {
    setIsOpen((prevOpen) => {
      if (prevOpen && activeTargetRef.current?.id === target.id) {
        return false;
      }
      activeTargetRef.current = target;
      setActiveTarget(target);
      return true;
    });
  }, []);

  const updateTarget = useCallback((target: WaiterTabletKeyboardTarget) => {
    if (activeTargetRef.current?.id === target.id) {
      activeTargetRef.current = target;
      setActiveTarget(target);
    }
  }, []);

  const unregisterTarget = useCallback((id: string) => {
    if (activeTargetRef.current?.id === id) {
      activeTargetRef.current = null;
      setActiveTarget(null);
      setIsOpen(false);
    }
  }, []);

  const closeKeyboard = useCallback(() => {
    setIsOpen(false);
  }, []);

  const value = useMemo<WaiterTabletKeyboardContextValue>(
    () => ({
      isOpen,
      activeId: activeTarget?.id ?? null,
      openFor,
      toggleFor,
      updateTarget,
      unregisterTarget,
      closeKeyboard,
    }),
    [
      isOpen,
      activeTarget?.id,
      openFor,
      toggleFor,
      updateTarget,
      unregisterTarget,
      closeKeyboard,
    ],
  );

  return (
    <WaiterTabletKeyboardContext.Provider value={value}>
      {children}
      {isOpen && activeTarget && (
        <div
          className="dashboard-keyboard-dock"
          role="region"
          aria-label={`Waiter tablet touch keyboard — ${activeTarget.label}`}
          data-testid="waiter-tablet-keyboard-dock"
        >
          <VirtualKeyboard
            isOpen={isOpen}
            onKeyPress={(key) => activeTargetRef.current?.onKeyPress(key)}
            onBackspace={() => activeTargetRef.current?.onBackspace()}
            onClear={() => activeTargetRef.current?.onClear()}
            onEnter={() => {
              activeTargetRef.current?.onEnter?.();
              setIsOpen(false);
            }}
          />
        </div>
      )}
    </WaiterTabletKeyboardContext.Provider>
  );
}
