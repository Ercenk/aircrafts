import { useRef, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from "react";

const DRAG_THRESHOLD_PX = 12;
const CLICK_SUPPRESSION_MS = 1200;

interface DragState {
  pointerId: number | null;
  startY: number;
  startScrollTop: number;
  hasDragged: boolean;
  suppressClicksUntil: number;
  touchStartY: number | null;
  touchStartScrollTop: number;
  touchHasDragged: boolean;
}

export function useDragScroll<T extends HTMLElement>() {
  const scrollRef = useRef<T>(null);
  const dragState = useRef<DragState>({
    pointerId: null,
    startY: 0,
    startScrollTop: 0,
    hasDragged: false,
    suppressClicksUntil: 0,
    touchStartY: null,
    touchStartScrollTop: 0,
    touchHasDragged: false
  });

  const beginDrag = (event: ReactPointerEvent<T>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const container = scrollRef.current;
    if (!container) return;

    dragState.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: container.scrollTop,
      hasDragged: false,
      suppressClicksUntil: dragState.current.suppressClicksUntil,
      touchStartY: dragState.current.touchStartY,
      touchStartScrollTop: dragState.current.touchStartScrollTop,
      touchHasDragged: dragState.current.touchHasDragged
    };

  };

  const updateDrag = (event: ReactPointerEvent<T>) => {
    if (event.pointerType !== "mouse") return;

    const container = scrollRef.current;
    const state = dragState.current;
    if (!container || state.pointerId !== event.pointerId) return;

    const deltaY = event.clientY - state.startY;
    if (!state.hasDragged && Math.abs(deltaY) < DRAG_THRESHOLD_PX) return;

    state.hasDragged = true;
    container.scrollTop = state.startScrollTop - deltaY;
    event.preventDefault();
  };

  const endDrag = (event: ReactPointerEvent<T>) => {
    const container = scrollRef.current;
    const state = dragState.current;
    if (state.pointerId !== event.pointerId) return;

    if (state.hasDragged) {
      state.suppressClicksUntil = Date.now() + CLICK_SUPPRESSION_MS;
    }
    state.pointerId = null;

    if (container && typeof container.releasePointerCapture === "function") {
      container.releasePointerCapture(event.pointerId);
    }
  };

  const beginTouchDrag = (event: ReactTouchEvent<T>) => {
    const container = scrollRef.current;
    if (event.touches.length !== 1) return;

    dragState.current.touchStartY = event.touches[0].clientY;
    dragState.current.touchStartScrollTop = container?.scrollTop ?? 0;
    dragState.current.touchHasDragged = false;
  };

  const updateTouchDrag = (event: ReactTouchEvent<T>) => {
    const touchStartY = dragState.current.touchStartY;
    if (touchStartY === null || event.touches.length !== 1) return;

    if (Math.abs(event.touches[0].clientY - touchStartY) >= DRAG_THRESHOLD_PX) {
      dragState.current.touchHasDragged = true;
    }
  };

  const endTouchDrag = () => {
    const container = scrollRef.current;
    const scrolled = container ? Math.abs(container.scrollTop - dragState.current.touchStartScrollTop) > 1 : false;
    if (dragState.current.touchHasDragged || scrolled) {
      dragState.current.suppressClicksUntil = Date.now() + CLICK_SUPPRESSION_MS;
    }

    dragState.current.touchStartY = null;
    dragState.current.touchStartScrollTop = 0;
    dragState.current.touchHasDragged = false;
  };

  const suppressClickAfterDrag = (event: React.MouseEvent<T>) => {
    if (Date.now() > dragState.current.suppressClicksUntil) return;

    event.preventDefault();
    event.stopPropagation();
  };

  return {
    dragScrollRef: scrollRef,
    dragScrollHandlers: {
      onPointerDown: beginDrag,
      onPointerMove: updateDrag,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onTouchStartCapture: beginTouchDrag,
      onTouchMoveCapture: updateTouchDrag,
      onTouchEndCapture: endTouchDrag,
      onTouchCancelCapture: endTouchDrag,
      onClickCapture: suppressClickAfterDrag
    }
  };
}
