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
  const isOpenRef = useRef(false);

  const openFor = useCallback((target: WaiterTabletKeyboardTarget) => {
    activeTargetRef.current = target;
    isOpenRef.current = true;
    setActiveTarget(target);
    setIsOpen(true);
  }, []);

  const toggleFor = useCallback((target: WaiterTabletKeyboardTarget) => {
    if (isOpenRef.current && activeTargetRef.current?.id === target.id) {
      isOpenRef.current = false;
      setIsOpen(false);
      return;
    }
    activeTargetRef.current = target;
    isOpenRef.current = true;
    setActiveTarget(target);
    setIsOpen(true);
  }, []);

  const updateTarget = useCallback((target: WaiterTabletKeyboardTarget) => {
    if (activeTargetRef.current?.id === target.id) {
      activeTargetRef.current = target;
    }
  }, []);

  const unregisterTarget = useCallback((id: string) => {
    if (activeTargetRef.current?.id === id) {
      activeTargetRef.current = null;
      isOpenRef.current = false;
      setActiveTarget(null);
      setIsOpen(false);
    }
  }, []);

  const closeKeyboard = useCallback(() => {
    isOpenRef.current = false;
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
          className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-3xl shadow-2xl rounded-xl"
          role="region"
          aria-label={`Waiter tablet touch keyboard — ${activeTarget.label}`}
          data-testid="waiter-tablet-keyboard-dock"
          onMouseDown={(e) => e.preventDefault()}
        >
          <VirtualKeyboard
            isOpen={isOpen}
            onKeyPress={(key) => activeTargetRef.current?.onKeyPress(key)}
            onBackspace={() => activeTargetRef.current?.onBackspace()}
            onClear={() => activeTargetRef.current?.onClear()}
            onEnter={() => {
              activeTargetRef.current?.onEnter?.();
              closeKeyboard();
            }}
          />
        </div>
      )}
    </WaiterTabletKeyboardContext.Provider>
  );
}
