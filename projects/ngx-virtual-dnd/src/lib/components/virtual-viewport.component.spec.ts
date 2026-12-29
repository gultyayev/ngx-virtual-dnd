import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { VdndVirtualViewport } from './virtual-viewport.component';
import { AutoScrollConfig, AutoScrollService } from '../services/auto-scroll.service';

class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

const nextAnimationFrame = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));

@Component({
  template: `
    <vdnd-virtual-viewport
      [itemHeight]="50"
      [scrollContainerId]="scrollContainerId()"
      [autoScrollEnabled]="autoScrollEnabled()"
      [autoScrollConfig]="autoScrollConfig()"
      [contentOffset]="contentOffset()"
      [scrollInsetTop]="scrollInsetTop()"
      [scrollInsetBottom]="scrollInsetBottom()"
    />
  `,
  imports: [VdndVirtualViewport],
})
class TestHostComponent {
  scrollContainerId = signal<string | undefined>('viewport-scroll');
  autoScrollEnabled = signal(false);
  autoScrollConfig = signal<Partial<AutoScrollConfig>>({});
  contentOffset = signal(0);
  scrollInsetTop = signal(0);
  scrollInsetBottom = signal(0);
}

describe('VdndVirtualViewport', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let hostComponent: TestHostComponent;
  let component: VdndVirtualViewport;
  let autoScrollService: AutoScrollService;
  let originalResizeObserver: typeof ResizeObserver;

  beforeAll(() => {
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterAll(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [provideZonelessChangeDetection()],
    });

    fixture = TestBed.createComponent(TestHostComponent);
    hostComponent = fixture.componentInstance;
    fixture.detectChanges();
    component = fixture.debugElement.query(By.directive(VdndVirtualViewport))
      .componentInstance as VdndVirtualViewport;
    autoScrollService = TestBed.inject(AutoScrollService);
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should mark its host for the drag index calculator', () => {
    const host = component.nativeElement;

    expect(host.hasAttribute('data-virtual-viewport')).toBe(true);
    expect(host.getAttribute('data-content-offset')).toBe('0');
    // Caps how deep a tall preview reaches into the rows, as in the other virtual lists
    expect(host.getAttribute('data-item-height')).toBe('50');
  });

  it('should update fixed-height content transform when excluded index changes', () => {
    component.setRenderStartIndex(10);
    fixture.detectChanges();

    expect(component.contentTransform()).toBe('translateY(500px)');

    component.strategy.setExcludedIndex(2);
    fixture.detectChanges();

    expect(component.contentTransform()).toBe('translateY(450px)');
  });

  it('should register when autoScrollEnabled changes to true after init', () => {
    const registerSpy = vi.spyOn(autoScrollService, 'registerContainer');
    registerSpy.mockClear();

    hostComponent.autoScrollConfig.set({ maxSpeed: 25 });
    hostComponent.autoScrollEnabled.set(true);
    fixture.detectChanges();

    expect(registerSpy).toHaveBeenCalledWith('viewport-scroll', component.nativeElement, {
      maxSpeed: 25,
    });
  });

  it('should re-register when scroll ID changes', () => {
    const registerSpy = vi.spyOn(autoScrollService, 'registerContainer');
    const unregisterSpy = vi.spyOn(autoScrollService, 'unregisterContainer');

    hostComponent.autoScrollEnabled.set(true);
    fixture.detectChanges();
    registerSpy.mockClear();
    unregisterSpy.mockClear();

    hostComponent.scrollContainerId.set('updated-viewport-scroll');
    fixture.detectChanges();

    expect(unregisterSpy).toHaveBeenCalledWith('viewport-scroll', component.nativeElement);
    expect(registerSpy).toHaveBeenCalledWith(
      'updated-viewport-scroll',
      component.nativeElement,
      {},
    );
  });

  it('should register again with a new autoScrollConfig', () => {
    hostComponent.autoScrollEnabled.set(true);
    fixture.detectChanges();
    const registerSpy = vi.spyOn(autoScrollService, 'registerContainer');

    hostComponent.autoScrollConfig.set({ threshold: 90 });
    fixture.detectChanges();

    expect(registerSpy).toHaveBeenCalledWith('viewport-scroll', component.nativeElement, {
      threshold: 90,
    });
  });

  it('should not register while autoScrollEnabled is false', () => {
    const registerSpy = vi.spyOn(autoScrollService, 'registerContainer');

    hostComponent.autoScrollConfig.set({ threshold: 90 });
    hostComponent.scrollContainerId.set('updated-viewport-scroll');
    fixture.detectChanges();

    expect(registerSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['autoScrollEnabled changes to false', () => hostComponent.autoScrollEnabled.set(false)],
    ['it is destroyed', () => fixture.destroy()],
  ])('should unregister when %s', (_, stop) => {
    hostComponent.autoScrollEnabled.set(true);
    fixture.detectChanges();
    const unregisterSpy = vi.spyOn(autoScrollService, 'unregisterContainer');

    stop();
    TestBed.tick();

    expect(unregisterSpy).toHaveBeenCalledWith('viewport-scroll', component.nativeElement);
  });
  describe('scroll insets', () => {
    it('should mark its element with the space covered at its edges, while there is any', () => {
      const element = fixture.debugElement.query(By.directive(VdndVirtualViewport))
        .nativeElement as HTMLElement;
      expect(element.hasAttribute('data-scroll-inset-top')).toBe(false);

      hostComponent.scrollInsetTop.set(64);
      hostComponent.scrollInsetBottom.set(48);
      fixture.detectChanges();

      expect(element.getAttribute('data-scroll-inset-top')).toBe('64');
      expect(element.getAttribute('data-scroll-inset-bottom')).toBe('48');
    });

    it.each([-30, Number.NaN])('should not mark its element with an inset of %p', (inset) => {
      hostComponent.scrollInsetTop.set(inset);
      hostComponent.scrollInsetBottom.set(inset);
      fixture.detectChanges();

      expect(component.nativeElement.hasAttribute('data-scroll-inset-top')).toBe(false);
      expect(component.nativeElement.hasAttribute('data-scroll-inset-bottom')).toBe(false);
    });

    /** The spacer and the content wrapper of the viewport's template */
    const parts = (): { spacer: HTMLElement; content: HTMLElement } => {
      const element = component.nativeElement;
      return {
        spacer: element.querySelector<HTMLElement>('.vdnd-viewport-spacer')!,
        content: element.querySelector<HTMLElement>('.vdnd-viewport-content')!,
      };
    };

    it('should start the rows below the top inset when it covers more than the content offset', () => {
      hostComponent.contentOffset.set(24);
      hostComponent.scrollInsetTop.set(64);
      fixture.detectChanges();

      const { spacer, content } = parts();
      expect(spacer.style.top).toBe('64px');
      expect(content.style.top).toBe('64px');
      // The drag index calculator measures the rows from there
      expect(component.nativeElement.getAttribute('data-content-offset')).toBe('64');
    });

    it('should keep the content offset when it reserves more than the top inset covers', () => {
      hostComponent.contentOffset.set(80);
      hostComponent.scrollInsetTop.set(64);
      fixture.detectChanges();

      expect(parts().content.style.top).toBe('80px');
      expect(component.nativeElement.getAttribute('data-content-offset')).toBe('80');
    });

    it('should reserve the bottom inset below the rows', () => {
      hostComponent.scrollInsetBottom.set(48);
      fixture.detectChanges();

      const { spacer, content } = parts();
      expect(spacer.style.height).toBe(`${component.totalHeight() + 48}px`);
      // Below the last rendered row, so a placeholder after it is followed by the space too
      expect(content.style.paddingBottom).toBe('48px');
    });
  });

  describe('scrollBy', () => {
    let element: HTMLElement;

    beforeEach(() => {
      element = component.nativeElement;
      element.style.cssText = 'height:300px; overflow:auto';
      const spacer = document.createElement('div');
      spacer.style.height = '5000px';
      element.append(spacer);
    });

    it('should add up two calls in one task', () => {
      component.scrollBy(100);
      component.scrollBy(100);

      expect(element.scrollTop).toBe(200);
    });

    it('should add up steps smaller than the scroll signal threshold', async () => {
      for (let i = 0; i < 20; i++) {
        component.scrollBy(2);
        await nextAnimationFrame();
      }

      expect(element.scrollTop).toBe(40);
    });

    it('should start from a small user scroll', async () => {
      element.scrollTop = 3;
      element.dispatchEvent(new Event('scroll'));
      await nextAnimationFrame();

      component.scrollBy(50);

      expect(element.scrollTop).toBe(53);
    });

    it('should start from a scrollTo() in the same task', () => {
      component.scrollTo({ top: 1000 });
      component.scrollBy(50);

      expect(element.scrollTop).toBe(1050);
    });

    it('should clamp to the scrollable range', () => {
      // Assert the requested target: the browser clamps too, so its scrollTop can't tell.
      const scrollToSpy = vi.spyOn(element, 'scrollTo');

      component.scrollBy(-100);
      expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 0 });

      component.scrollBy(10_000);
      expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 5000 - 300 });
    });
  });
});
