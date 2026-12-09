export interface SyntheticPointerInit {
  pointerType: 'pen' | 'mouse' | 'touch';
  pointerId?: number;
  buttons?: number;
  pressure?: number;
  clientX?: number;
  clientY?: number;
  altKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  detail?: number;
  bubbles?: boolean;
  cancelable?: boolean;
  coalescedEvents?: PointerEvent[];
  predictedEvents?: PointerEvent[];
}

export function createSyntheticPointerEvent(
  type:
    | 'pointerdown'
    | 'pointermove'
    | 'pointerup'
    | 'pointercancel'
    | 'contextmenu'
    | 'click'
    | 'auxclick'
    | 'dblclick',
  init: SyntheticPointerInit,
): PointerEvent {
  const eventInit: MouseEventInit = {
    bubbles: init.bubbles ?? true,
    cancelable: init.cancelable ?? true,
    composed: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    buttons: init.buttons ?? 0,
    altKey: init.altKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    shiftKey: init.shiftKey ?? false,
    detail: init.detail ?? 1,
  };

  const event = new MouseEvent(type, eventInit) as unknown as PointerEvent;

  Object.defineProperty(event, 'pointerType', {
    value: init.pointerType,
    configurable: true,
  });
  Object.defineProperty(event, 'pointerId', {
    value: init.pointerId ?? 1,
    configurable: true,
  });
  Object.defineProperty(event, 'pressure', {
    value: init.pressure ?? (init.buttons ? 0.5 : 0),
    configurable: true,
  });
  Object.defineProperty(event, 'isPrimary', {
    value: true,
    configurable: true,
  });

  if (init.coalescedEvents !== undefined) {
    const coalesced = init.coalescedEvents;
    Object.defineProperty(event, 'getCoalescedEvents', {
      value: () => coalesced,
      configurable: true,
    });
  }

  if (init.predictedEvents !== undefined) {
    const predicted = init.predictedEvents;
    Object.defineProperty(event, 'getPredictedEvents', {
      value: () => predicted,
      configurable: true,
    });
  }

  return event;
}

export function dispatchPointerWithCompatClick(
  target: EventTarget,
  pointerDown: PointerEvent,
  onCompatClick?: () => void,
): { pointerDownCancelled: boolean; compatClickFired: boolean } {
  const dispatched = target.dispatchEvent(pointerDown);
  const pointerDownCancelled = !dispatched || pointerDown.defaultPrevented;
  if (!pointerDownCancelled) {
    const clickEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX: pointerDown.clientX,
      clientY: pointerDown.clientY,
    });
    if (onCompatClick) {
      target.addEventListener('click', onCompatClick, { once: true });
    }
    target.dispatchEvent(clickEvent);
    if (target instanceof HTMLElement && typeof target.focus === 'function') {
      target.focus();
    }
    return { pointerDownCancelled, compatClickFired: true };
  }
  return { pointerDownCancelled, compatClickFired: false };
}
