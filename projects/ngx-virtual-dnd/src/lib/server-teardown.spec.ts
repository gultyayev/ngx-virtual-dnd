import '@angular/compiler';
import {
  createNgModule,
  NgModule,
  NgZone,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import type { DragHost, DragServices } from './handlers/drag-context';
import { DragGestures } from './handlers/drag-gestures';
import { bindScrollTopSignal, bindResizeObserverHeightSignal } from './utils/dom-signal-bindings';

@NgModule({ providers: [provideZonelessChangeDetection()] })
class ServerTestModule {}

/**
 * Server rendering has no global `document` or `window` (Angular renders into its own DOCUMENT),
 * and its elements have no layout.
 */
describe('Server rendering (no global document)', () => {
  const moduleRef = createNgModule(ServerTestModule);
  const ngZone = moduleRef.injector.get(NgZone);

  afterAll(() => moduleRef.destroy());

  it('runs without a global document', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof window).toBe('undefined');
  });

  it('should let the gestures of a draggable be destroyed', () => {
    const gestures = new DragGestures(
      { ngZone } as unknown as DragServices,
      { setPending: vi.fn() } as unknown as DragHost,
    );

    expect(() => gestures.destroy()).not.toThrow();
  });

  describe('DOM signal bindings on an element without layout', () => {
    // A server element: it accepts listeners but has no scroll position or size
    const serverElement = (): HTMLElement =>
      ({
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as HTMLElement;

    it('should read a missing scroll position as 0', () => {
      const scrollTop = signal(-1);

      const cleanup = bindScrollTopSignal({
        element: serverElement(),
        ngZone,
        scrollTop,
      });

      expect(scrollTop()).toBe(0);
      expect(() => cleanup()).not.toThrow();
    });

    it('should read a missing height as 0', () => {
      const height = signal(-1);

      const binding = bindResizeObserverHeightSignal({ element: serverElement(), ngZone, height });

      expect(height()).toBe(0);
      expect(() => binding.stop()).not.toThrow();
    });
  });
});
