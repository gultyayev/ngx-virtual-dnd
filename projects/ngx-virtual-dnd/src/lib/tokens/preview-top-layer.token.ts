import { InjectionToken, type ValueProvider } from '@angular/core';

export const VDND_PREVIEW_TOP_LAYER = new InjectionToken<boolean>('VDND_PREVIEW_TOP_LAYER');

/**
 * Show drag previews above native dialogs and popovers. Defaults to off.
 * Provide globally or on the component declaring the draggable. The nearest value wins.
 */
export function provideVdndPreviewTopLayer(enabled: boolean): ValueProvider {
  return { provide: VDND_PREVIEW_TOP_LAYER, useValue: enabled };
}
