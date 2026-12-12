import { afterNextRender, inject, Injectable, Injector, isDevMode } from '@angular/core';
import { DragState } from '../models/drag-drop.models';
import { compareAcrossShadow } from '../utils/composed-dom';

/**
 * Receives the ended drag state when a drag is dropped on the droppable. Returns whether it
 * took the drop (false when it declines, e.g. because it is disabled).
 */
export type DropHandler = (endedState: DragState) => boolean;

interface DroppableRegistration {
  readonly element: HTMLElement;
  readonly id: string;
  readonly group: string;
  readonly onDrop: DropHandler | null;
}

/**
 * Registry of the rendered droppables, keyed by group and by ID.
 *
 * `DroppableDirective` registers its element once rendered and unregisters on destroy, so drag
 * code reads the droppables of one group instead of querying the whole document for
 * `data-droppable-*` attributes. That keeps lookups proportional to the group, not the page,
 * and finds droppables a document query cannot reach (inside shadow roots). It also delivers
 * a drop to its target the moment the drag ends (`DragStateService.endDrag`).
 * @internal
 */
@Injectable({
  providedIn: 'root',
})
export class DroppableRegistryService {
  readonly #injector = inject(Injector);
  readonly #byGroup = new Map<string, DroppableRegistration[]>();

  readonly #byId = new Map<string, DroppableRegistration[]>();

  #nextId = 0;

  /** One identity per mounted list, scoped to this application's registry. */
  createId(): string {
    return `vdnd-auto-${++this.#nextId}`;
  }

  readonly #listeners = new Set<(group: string) => void>();

  /**
   * Register a droppable, with the handler that receives drops on it. Returns the function
   * that unregisters it; calling that more than once is a no-op.
   */
  register(
    element: HTMLElement,
    id: string,
    group: string,
    onDrop: DropHandler | null = null,
  ): () => void {
    const registration: DroppableRegistration = { element, id, group, onDrop };

    this.#add(this.#byGroup, group, registration);
    if (id) {
      this.#add(this.#byId, id, registration);
      // A render can briefly overlap registrations while swapping IDs. Check only collisions.
      if (isDevMode() && this.#byId.get(id)?.length === 2) {
        afterNextRender(
          () => {
            if (this.#lookup(id) === undefined) {
              console.warn(
                `[ngx-virtual-dnd] Duplicate droppable ID "${id}". Give each list a unique ID or omit it. Drops involving this ID are skipped.`,
              );
            }
          },
          { injector: this.#injector },
        );
      }
    }
    this.#notify(group);

    let registered = true;
    return () => {
      if (!registered) {
        return;
      }
      registered = false;
      this.#remove(this.#byGroup, group, registration);
      if (id) {
        this.#remove(this.#byId, id, registration);
      }
      this.#notify(group);
    };
  }

  /**
   * The group's droppables that are in the document, in document order (the order they are
   * painted in, which hit-testing relies on). Returns a new array.
   *
   * Sorted on every call rather than cached: a list moved in the DOM keeps its registration.
   * Callers read it at drag start and on candidate changes, not per frame.
   */
  getGroup(group: string): HTMLElement[] {
    const registrations = this.#byGroup.get(group);
    if (!registrations) {
      return [];
    }

    const elements: HTMLElement[] = [];
    for (const { element } of registrations) {
      if (element.isConnected) {
        elements.push(element);
      }
    }
    return elements.sort(compareAcrossShadow);
  }

  /** Return only a single connected droppable. */
  getById(id: string): HTMLElement | null {
    return this.#lookup(id)?.element ?? null;
  }

  /** Never guess which list to mutate if the app has reused an ID. */
  deliverDrop(endedState: DragState): void {
    const { sourceDroppableId, activeDroppableId, draggedItem } = endedState;
    if (!activeDroppableId || !draggedItem) return;
    if (sourceDroppableId && this.#lookup(sourceDroppableId) === undefined) return;
    this.#lookup(activeDroppableId)?.onDrop?.(endedState);
  }

  /**
   * Call `listener` with the group whenever a droppable of that group registers or
   * unregisters. Returns the function that removes the listener.
   */
  onChange(listener: (group: string) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Null for an absent list, undefined for an ambiguous ID. */
  #lookup(id: string): DroppableRegistration | null | undefined {
    const registrations = this.#byId.get(id);
    if (!registrations) return null;
    let match: DroppableRegistration | null = null;
    for (const registration of registrations) {
      if (!registration.element.isConnected) continue;
      if (match) return undefined;
      match = registration;
    }
    return match;
  }

  #add(
    map: Map<string, DroppableRegistration[]>,
    key: string,
    registration: DroppableRegistration,
  ): void {
    const list = map.get(key);
    if (list) {
      list.push(registration);
    } else {
      map.set(key, [registration]);
    }
  }

  #remove(
    map: Map<string, DroppableRegistration[]>,
    key: string,
    registration: DroppableRegistration,
  ): void {
    const list = map.get(key);
    const index = list?.indexOf(registration) ?? -1;
    if (!list || index === -1) {
      return;
    }
    list.splice(index, 1);
    if (list.length === 0) {
      map.delete(key);
    }
  }

  #notify(group: string): void {
    for (const listener of this.#listeners) {
      listener(group);
    }
  }
}
