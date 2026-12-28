import { Directive, InjectionToken, input, Signal } from '@angular/core';

/** Token the lists in a `vdndGroup` element get their group from. */
export const VDND_GROUP_TOKEN = new InjectionToken<VdndGroupContext>('VDND_GROUP_TOKEN');

/** What the group directive gives the lists in its element. */
export interface VdndGroupContext {
  /** The group name signal */
  readonly group: Signal<string>;
}

/**
 * Names the group of the lists in its element, itself included. Items move between the lists of one
 * group, wherever on the page they are. A list in no group keeps its items to itself.
 *
 * @example
 * ```html
 * <!-- Around the lists -->
 * <div vdndGroup="tasks">
 *   <vdnd-sortable-list droppableId="todo" ... />
 *   <vdnd-sortable-list droppableId="done" ... />
 * </div>
 *
 * <!-- Or on each of them -->
 * <div vdndDroppable="todo" vdndGroup="tasks">...</div>
 * <div vdndDroppable="done" vdndGroup="tasks">...</div>
 * ```
 */
@Directive({
  selector: '[vdndGroup]',
  providers: [
    {
      provide: VDND_GROUP_TOKEN,
      useExisting: DroppableGroupDirective,
    },
  ],
})
export class DroppableGroupDirective implements VdndGroupContext {
  /** The name of the group */
  readonly group = input.required<string>({ alias: 'vdndGroup' });
}
