import type { Mock } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OverlayContainerService } from './overlay-container.service';

describe('OverlayContainerService', () => {
  let service: OverlayContainerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(OverlayContainerService);
  });

  describe('hasTemplatePreview', () => {
    it('is false with no registered template previews', () => {
      expect(service.hasTemplatePreview()).toBe(false);
    });

    it('becomes true while at least one template preview is registered', () => {
      service.setTemplatePreviewActive(true);
      expect(service.hasTemplatePreview()).toBe(true);

      service.setTemplatePreviewActive(false);
      expect(service.hasTemplatePreview()).toBe(false);
    });

    it('stays true until every registered preview is unregistered (balanced counter)', () => {
      service.setTemplatePreviewActive(true);
      service.setTemplatePreviewActive(true);
      expect(service.hasTemplatePreview()).toBe(true);

      service.setTemplatePreviewActive(false);
      expect(service.hasTemplatePreview()).toBe(true);

      service.setTemplatePreviewActive(false);
      expect(service.hasTemplatePreview()).toBe(false);
    });

    it('never drops below zero on an unbalanced unregister', () => {
      service.setTemplatePreviewActive(false);
      expect(service.hasTemplatePreview()).toBe(false);

      service.setTemplatePreviewActive(true);
      expect(service.hasTemplatePreview()).toBe(true);
    });
  });

  describe('warnIfNoPreview', () => {
    let warn: Mock;

    /** The render after the drag starts, which mounts a preview rendered only during drags */
    const render = (): void => TestBed.inject(ApplicationRef).tick();

    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it('warns once, in dev mode, when no drag preview is mounted after the render', () => {
      service.warnIfNoPreview();
      service.warnIfNoPreview();
      render();
      service.warnIfNoPreview();
      render();

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('<vdnd-drag-preview />');
    });

    it('does not warn while a drag preview is mounted', () => {
      service.setPreviewMounted(true);

      service.warnIfNoPreview();
      render();

      expect(warn).not.toHaveBeenCalled();
    });

    // `@if (dragState.isDragging()) { <vdnd-drag-preview /> }`
    it('does not warn for a preview mounted in the render after the drag starts', () => {
      service.warnIfNoPreview();
      service.setPreviewMounted(true);
      render();

      expect(warn).not.toHaveBeenCalled();
    });

    it('warns once the last mounted preview is gone', () => {
      service.setPreviewMounted(true);
      service.setPreviewMounted(true);
      service.setPreviewMounted(false);
      service.warnIfNoPreview();
      render();
      expect(warn).not.toHaveBeenCalled();

      service.setPreviewMounted(false);
      service.warnIfNoPreview();
      render();

      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('never warns in production', () => {
      inProduction(() => {
        service.warnIfNoPreview();
        render();
      });

      expect(warn).not.toHaveBeenCalled();
    });
  });
});

/** Run `fn` as a production build does: isDevMode() is false while it runs */
function inProduction(fn: () => void): void {
  const global = globalThis as { ngDevMode?: unknown };
  const devMode = global.ngDevMode;
  global.ngDevMode = false;
  try {
    fn();
  } finally {
    global.ngDevMode = devMode;
  }
}
