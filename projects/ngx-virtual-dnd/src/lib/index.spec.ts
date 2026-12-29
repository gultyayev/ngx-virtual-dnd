import * as api from './index';

describe('public API', () => {
  // What is exported can change in a major version only: a new name here is a decision
  it('has what apps use, and nothing that only the library does', () => {
    expect(Object.keys(api).sort()).toEqual([
      'AutoScrollService',
      'DragStateService',
      'VDND_ANIMATION_CONFIG',
      'VDND_SCROLL_CONTAINER',
      'VdndContentHeader',
      'VdndDragPreview',
      'VdndDraggable',
      'VdndDroppable',
      'VdndGroup',
      'VdndPlaceholder',
      'VdndScrollable',
      'VdndSortableList',
      'VdndVirtualContent',
      'VdndVirtualFor',
      'VdndVirtualViewport',
      'applyMove',
      'insertAt',
      'isNoOpDrop',
      'moveItem',
      'provideVdndPreviewTopLayer',
      'provideVdndRecycleRows',
      'removeAt',
      'reorderItems',
    ]);
  });
});
