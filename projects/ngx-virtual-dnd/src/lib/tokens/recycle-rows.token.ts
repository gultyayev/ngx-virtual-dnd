import { InjectionToken, type ValueProvider } from '@angular/core';

/** The `recycleRows` of the lists that don't set their own */
export const VDND_RECYCLE_ROWS = new InjectionToken<boolean>('VDND_RECYCLE_ROWS', {
  providedIn: 'root',
  factory: () => false,
});

/**
 * Have virtual lists recycle their rows: a row that scrolls in reuses the view of one that scrolls
 * out. Defaults to off. Provide globally or on a component, for the lists in its template. The
 * nearest value wins, and a list's own `recycleRows` over it.
 */
export function provideVdndRecycleRows(enabled: boolean): ValueProvider {
  return { provide: VDND_RECYCLE_ROWS, useValue: enabled };
}
