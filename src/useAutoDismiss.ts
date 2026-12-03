import { useCallback, useEffect, useRef, useState, type FocusEvent } from "react";

export function useAutoDismiss<T>(duration = 5000) {
  const [item, setItem] = useState<{ value: T; id: number; persistent: boolean } | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const sequence = useRef(0);
  const show = useCallback((value: T, persistent = false) => {
    setHovered(false); setFocused(false);
    // Identical consecutive messages still receive a fresh five-second window.
    setItem({ value, id: ++sequence.current, persistent });
  }, []);
  const dismiss = useCallback(() => { setItem(null); setHovered(false); setFocused(false); }, []);
  useEffect(() => {
    if (!item || item.persistent || hovered || focused) return;
    const timer = setTimeout(() => setItem((current) => current?.id === item.id ? null : current), duration);
    return () => clearTimeout(timer);
  }, [item, duration, hovered, focused]);
  return {
    value: item?.value,
    show,
    dismiss,
    interaction: {
      onMouseEnter: () => setHovered(true),
      onMouseLeave: () => setHovered(false),
      onFocusCapture: () => setFocused(true),
      onBlurCapture: (event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      },
    },
  };
}
