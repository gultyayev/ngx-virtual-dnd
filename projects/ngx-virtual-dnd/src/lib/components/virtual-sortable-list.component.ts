import {
  ChangeDetectionStrategy,
  Component,
  computed,
  forwardRef,
  inject,
  input,
  TemplateRef,
  viewChild,
} from '@angular/core';
import { VdndDroppable } from '../directives/droppable.directive';
import { VdndVirtualFor, type VirtualForContext } from '../directives/virtual-for.directive';
import { VDND_RECYCLE_ROWS } from '../tokens/recycle-rows.token';
import { VDND_ROW_TEMPLATE } from '../tokens/row-template.token';
import { VDND_SCROLL_CONTAINER } from '../tokens/scroll-container.token';
import { VDND_OFFSET_ROWS_VIEWPORT, VDND_VIRTUAL_VIEWPORT } from '../tokens/virtual-viewport.token';
import { VdndVirtualViewport, VIEWPORT_STYLES } from './virtual-viewport.component';

const LIST = forwardRef(() => VdndSortableList);

/**
 * The rows of the list, on its content wrapper. They are in the view of a component of their own:
 * Angular checks every row in a view with it, and the list's own view is checked whenever its scroll
 * range changes, as each row it measures does.
 *
 * It gives the list to its `*vdndVirtualFor`, and to no other. The list does not provide itself:
 * Angular shows even the `viewProviders` of a component to a template written directly inside its
 * tags, so a virtual list in a row would render its rows with the outer list's row template.
 */
@Component({
  selector: 'vdnd-sortable-list-rows',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VdndVirtualFor],
  providers: [
    { provide: VDND_VIRTUAL_VIEWPORT, useExisting: LIST },
    { provide: VDND_OFFSET_ROWS_VIEWPORT, useExisting: LIST },
    { provide: VDND_SCROLL_CONTAINER, useExisting: LIST },
    { provide: VDND_ROW_TEMPLATE, useFactory: () => inject(VdndSortableList).itemTemplate },
  ],
  template: `
    <ng-template
      vdndVirtualFor
      [vdndVirtualForOf]="list.items()"
      [vdndVirtualForItemIdFn]="list.itemIdFn()"
      [vdndVirtualForOverscan]="list.overscan()"
      [vdndVirtualForRecycleRows]="list.recycleRows()"
    />
  `,
})
class SortableListRowsComponent {
  protected readonly list: VdndSortableList<unknown> = inject(VdndSortableList);
  readonly virtualFor = viewChild.required<VdndVirtualFor<unknown>>(VdndVirtualFor);
}

/**
 * A sortable virtual list in one element: a `vdnd-virtual-viewport` that is a `vdndDroppable` too
 * and renders `items` with `itemTemplate`. It takes the inputs of both. The element scrolls its
 * rows, so give it a height with CSS.
 *
 * @example
 * ```html
 * <vdnd-sortable-list
 *   style="height: 400px"
 *   [items]="list()"
 *   [itemHeight]="50"
 *   [itemIdFn]="getItemId"
 *   [itemTemplate]="itemTpl"
 *   (itemDrop)="onDrop($event)"
 * />
 *
 * <ng-template #itemTpl let-item>
 *   <div [vdndDraggable]="item.id">{{ item.name }}</div>
 * </ng-template>
 * ```
 */
@Component({
  selector: 'vdnd-sortable-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SortableListRowsComponent],
  hostDirectives: [
    {
      directive: VdndDroppable,
      inputs: [
        'vdndDroppable: droppableId',
        'vdndDroppableData: droppableData',
        'disabled',
        'autoScrollEnabled',
        'autoScrollConfig',
        'constrainToContainer',
      ],
      outputs: ['itemDrop', 'placeholderMove'],
    },
  ],
  host: {
    class: 'vdnd-sortable-list',
  },
  styles: VIEWPORT_STYLES,
  template: `
    <!-- As in vdnd-virtual-viewport, with the rows of the list in it -->
    <div
      class="vdnd-viewport-spacer"
      [style.top.px]="rowsOffset()"
      [style.height.px]="totalHeight() + placeholderGap() + rowsBottomSpace()"
    ></div>
    <vdnd-sortable-list-rows
      #content
      class="vdnd-viewport-content"
      [style.top.px]="rowsOffset()"
      [style.padding-bottom.px]="rowsBottomSpace()"
    />
  `,
})
export class VdndSortableList<T> extends VdndVirtualViewport {
  // TypeScript private: a signal query can't be an ES private field
  private readonly rows = viewChild.required(SortableListRowsComponent);

  /** The items, one row each */
  items = input.required<T[]>();

  /** Returns an item's unique ID: the `vdndDraggable` of its row */
  itemIdFn = input.required<(item: T) => string>();

  /** The template of a row */
  itemTemplate = input.required<TemplateRef<VirtualForContext<T>>>();

  /** Number of items to render above and below the visible ones */
  overscan = input<number>(3);

  /**
   * Reuse the views of rows that scroll out to render the rows that scroll in, instead of
   * destroying them and creating new ones. Scrolling creates fewer components and elements, but
   * a row's components, element and DOM state (focus aside) then carry over to other items.
   * @default false, unless `provideVdndRecycleRows()` sets another
   */
  recycleRows = input<boolean>(inject(VDND_RECYCLE_ROWS));

  /**
   * As in the viewport, with room for the new items: the strategy hears of them only after Angular
   * has checked this element's scroll range. Until then the browser would clamp a scroll position
   * that the app restores in `ngAfterViewInit`, or the one there was before the row height changed.
   */
  override readonly totalHeight = computed(() => {
    const { strategy } = this;
    strategy.version();
    return strategy.getTotalHeight(Math.max(strategy.getItemCount(), this.items().length));
  });

  /** The list's `(itemDrop)`, for code that subscribes to it */
  readonly itemDrop = inject(VdndDroppable, { self: true }).itemDrop;

  /** The list's `(placeholderMove)`, for code that subscribes to it */
  readonly placeholderMove = inject(VdndDroppable, { self: true }).placeholderMove;

  /**
   * Scroll to the item at `index`: its row starts at the top of the part `scrollInsetTop` leaves
   * uncovered. It goes by the items the list renders next, so it can be called right after changing
   * them. The row is there after that render: focus it in `afterNextRender()`.
   */
  scrollToIndex(index: number): void {
    this.rows().virtualFor().scrollToIndex(index);
  }
}
