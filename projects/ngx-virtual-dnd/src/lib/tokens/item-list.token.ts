import { InjectionToken } from '@angular/core';
import type { VdndDroppable } from '../directives/droppable.directive';

/**
 * Internal, not exported from the package. Provided by `vdndDraggable`: the list that item is in,
 * by its template. A virtual list inside the item finds that droppable around it too, but does not
 * render the rows of it.
 */
export const VDND_ITEM_LIST = new InjectionToken<VdndDroppable | null>('VDND_ITEM_LIST');
