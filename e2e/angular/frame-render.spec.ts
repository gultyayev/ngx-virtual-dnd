import { test } from './fixture';
const LISTS = [
  'vdnd-sortable-list',
  'vdndScrollable',
  'vdnd-virtual-viewport',
  'vdnd-virtual-content',
] as const;

for (const list of LISTS) {
  test(`shows the placeholder in the frame of its hit test (${list})`, async ({ app }) => {
    await app.evaluate(async (list) => {
      const { TestBed, DragStateService, ListHostComponent, expect, listPlaceholder } = window.vdnd;
      const fixture = TestBed.createComponent(ListHostComponent);
      fixture.componentInstance.list.set(list);
      fixture.autoDetectChanges();
      await fixture.whenStable();
      const scroller: HTMLElement = fixture.nativeElement.querySelector('[data-scroller]');
      const { left, top, bottom } = scroller.getBoundingClientRect();
      const dragState = TestBed.inject(DragStateService);
      const mouse = (type: string, y: number): MouseEvent =>
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: left + 20, clientY: y });

      /** The row right after the placeholder: the item it goes before */
      const shownIndex = (): number => {
        let next = listPlaceholder(
          scroller.matches('[data-droppable-id]')
            ? scroller
            : scroller.querySelector('[data-droppable-id]')!,
        )?.nextElementSibling;
        while (next && !next.checkVisibility()) next = next.nextElementSibling;
        return Number(next?.getAttribute('data-draggable-id'));
      };
      const slots: { shown: number; index: number | null }[] = [];
      // Added after the list's own listener, so its frame callback comes after what that one queued
      scroller.addEventListener('scroll', () =>
        requestAnimationFrame(() => {
          slots.push({ shown: shownIndex(), index: dragState.placeholderIndex() });
        }),
      );

      const moves = (): number =>
        slots.filter(({ index }, i) => i > 0 && index !== slots[i - 1].index).length;

      // The first frames after a render can be slow
      for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
      scroller.querySelector('[data-draggable-id]')!.dispatchEvent(mouse('mousedown', top + 20));
      document.dispatchEvent(mouse('mousemove', bottom - 5));
      const deadline = performance.now() + 5000;
      while (moves() <= 4 && performance.now() < deadline) await new Promise(requestAnimationFrame);
      expect(moves()).to.be.above(4);
      document.dispatchEvent(mouse('mouseup', bottom - 5));

      // Not none: a frame right after another one has Angular's callback of that one in front
      const late = slots.filter(({ shown, index }) => shown !== index).length;
      expect(late).to.be.below(moves() / 2);
      fixture.destroy();
    }, list);
  });
}
