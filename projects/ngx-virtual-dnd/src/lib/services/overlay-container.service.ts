import {
  afterNextRender,
  computed,
  inject,
  Injectable,
  Injector,
  isDevMode,
  OnDestroy,
  signal,
} from '@angular/core';

/**
 * Service that manages a shared overlay container appended to `document.body`.
 *
 * Elements placed inside the overlay container escape any ancestor CSS `transform`,
 * `perspective`, or `filter` that would create a new containing block for
 * `position: fixed` children. This ensures viewport-relative positioning works
 * correctly regardless of where the consuming component sits in the DOM tree.
 *
 * Mirrors the strategy used by Angular CDK's `OverlayContainer`.
 */
@Injectable({
  providedIn: 'root',
})
export class OverlayContainerService implements OnDestroy {
  #containerElement: HTMLElement | null = null;

  /** Number of mounted drag previews currently rendering via a custom template. */
  readonly #templatePreviewCount = signal(0);

  /**
   * Whether at least one mounted drag preview renders via a custom template.
   *
   * When true, DraggableDirective/KeyboardDragHandler skip the expensive
   * drag-start element clone: the clone would never be shown because the
   * template takes precedence (see DragPreviewComponent).
   */
  readonly hasTemplatePreview = computed(() => this.#templatePreviewCount() > 0);

  /**
   * Register (`active = true`) or unregister (`active = false`) a preview that
   * renders via a custom template. Calls must be balanced per preview instance.
   */
  setTemplatePreviewActive(active: boolean): void {
    this.#templatePreviewCount.update((count) => Math.max(0, count + (active ? 1 : -1)));
  }

  readonly #injector = inject(Injector);

  /** Number of mounted drag previews, of any kind (see warnIfNoPreview) */
  #previewCount = 0;

  /** Whether warnIfNoPreview has warned */
  #warnedNoPreview = false;

  /** Count a mounted drag preview in (`mounted = true`) or out. Balanced per preview. */
  setPreviewMounted(mounted: boolean): void {
    this.#previewCount = Math.max(0, this.#previewCount + (mounted ? 1 : -1));
  }

  /**
   * In dev mode, warn once when a drag starts and no drag preview is mounted after the render that
   * follows: the drag hides its item, and nothing follows the pointer. A preview rendered only
   * during drags (`@if (dragState.isDragging())`) mounts in that render.
   */
  warnIfNoPreview(): void {
    if (this.#previewCount > 0 || this.#warnedNoPreview || !isDevMode()) {
      return;
    }
    afterNextRender(
      () => {
        if (this.#previewCount > 0 || this.#warnedNoPreview) {
          return;
        }
        this.#warnedNoPreview = true;
        console.warn(
          '[ngx-virtual-dnd] A drag started without a drag preview: the dragged item is hidden, ' +
            'and nothing follows the pointer. Render <vdnd-drag-preview /> once, for example in ' +
            'the root component.',
        );
      },
      { injector: this.#injector },
    );
  }

  /**
   * Returns the shared overlay container element, lazily creating it on first access.
   * Returns `null` in non-browser environments (SSR).
   */
  getContainerElement(): HTMLElement | null {
    if (typeof document === 'undefined') {
      return null;
    }

    if (!this.#containerElement) {
      this.#containerElement = document.createElement('div');
      this.#containerElement.classList.add('vdnd-overlay-container');
      document.body.appendChild(this.#containerElement);
    }

    return this.#containerElement;
  }

  ngOnDestroy(): void {
    this.#containerElement?.remove();
    this.#containerElement = null;
  }
}
