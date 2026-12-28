import type { VirtualScrollStrategy } from '../models/virtual-scroll-strategy';
import { type RenderedRow, rootElements } from './row-renderer';
import type { RowWindow } from './row-window';

/** What a virtual list hands `createStickyRows`. */
export interface StickyRowsSource {
  rowWindow: Pick<RowWindow, 'range' | 'rowOffset'>;
  /** The list's strategy; replaced when its height inputs change */
  strategy: () => VirtualScrollStrategy;
  /** The rendered rows */
  rows: () => readonly RenderedRow<{ index: number }>[];
  /** The index of the dragged item, whose row is hidden and takes no space, or -1 */
  draggedIndex: () => number;
}

/** Record only the declarations we change. A later binding on the row takes precedence. */
function liftRow(style: CSSStyleDeclaration) {
  const saved = ['position', 'left', 'right', 'top'].map((property) => ({
    property,
    value: style.getPropertyValue(property),
    priority: style.getPropertyPriority(property),
  }));
  const applied: Record<string, string> = { position: 'absolute', left: '0px', right: '0px' };
  Object.assign(style, applied);
  return {
    move(top: string) {
      if (applied['top'] !== undefined && style.top !== applied['top']) return;
      if (applied['top'] !== top) {
        style.top = top;
        applied['top'] = style.top;
      }
    },
    restore() {
      for (const { property, value, priority } of saved) {
        if (
          style.getPropertyValue(property) === applied[property] &&
          !style.getPropertyPriority(property)
        ) {
          style.setProperty(property, value, priority);
        }
      }
    },
  };
}

/**
 * For a list whose rows are in the flow of a content wrapper that starts at the first row in range.
 * There, a row kept outside the range (`stickyItemIds`) would show next to the rows in it, and make
 * the list a row longer. Returns a function to call after each render of the rows: it takes those
 * rows out of the flow, to their own places, and puts them back once they are in range. Placed, not
 * hidden: a row stays rendered to keep its state, such as the focus of a field in it.
 *
 * Not on a server, whose styles would pass for the app's own in the browser: render only the rows
 * in range there. They have no state to keep.
 * @internal
 */
export function createStickyRows(source: StickyRowsSource): () => void {
  let lifted = new Map<HTMLElement, ReturnType<typeof liftRow>>();

  return () => {
    const { start, end } = source.rowWindow.range();
    const draggedIndex = source.draggedIndex();
    const wrapperOffset = source.strategy().getOffsetForIndex(start);
    const placed: typeof lifted = new Map();
    for (const { view } of source.rows()) {
      const { index } = view.context;
      const isInFlow = (index >= start && index <= end) || index === draggedIndex;
      if (isInFlow && lifted.size === 0) continue;
      for (const element of rootElements(view)) {
        const row = lifted.get(element);
        lifted.delete(element);
        if (isInFlow) {
          row?.restore();
          continue;
        }
        const placedRow = row ?? liftRow(element.style);
        placed.set(element, placedRow);
        placedRow.move(`${source.rowWindow.rowOffset(index) - wrapperOffset}px`);
      }
    }
    // The others left the list. One in the pool renders another item next. One still in the page
    // shows its leave animation, and would push the rows in view down from the flow.
    for (const [element, row] of lifted) {
      if (!element.isConnected) row.restore();
    }
    lifted = placed;
  };
}
