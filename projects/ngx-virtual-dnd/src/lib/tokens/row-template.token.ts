import { InjectionToken, type Signal, type TemplateRef } from '@angular/core';
import type { VirtualForContext } from '../directives/virtual-for.directive';

/**
 * Internal, not exported from the package. The template that a `*vdndVirtualFor` renders its rows
 * with instead of its own: `vdnd-sortable-list` provides the one it is given. The rows are then
 * views of that template, not views around another view.
 */
export const VDND_ROW_TEMPLATE = new InjectionToken<Signal<TemplateRef<VirtualForContext<never>>>>(
  'VDND_ROW_TEMPLATE',
);
