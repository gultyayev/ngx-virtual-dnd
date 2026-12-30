# ngx-virtual-dnd

Angular monorepo containing a drag-and-drop library optimized for virtual scrolling.

## Critical Rules

These rules prevent common mistakes that cause hard-to-debug issues:

1. **Rebuild library after edits:** After editing any file in `/projects/ngx-virtual-dnd/`, run `ng build ngx-virtual-dnd`. Without this, changes won't appear in the demo app.

2. **Never use `allowSignalWrites: true`:** This option is DEPRECATED as of Angular 19. Signal writes are allowed by default in effects.

3. **Run E2E tests before marking work done:** Use `npm --silent run e2e:quiet` (all browsers, not just Chromium). Without this, broken interactions ship undetected. Exception: Skip for documentation-only or CLAUDE.md-only changes.

4. **Use data attributes for element identification:** Use `data-*` attributes (`data-draggable-id`, `data-droppable-id`) in both library code and E2E tests — not CSS class selectors, tag names, or component queries.

5. **Never throw errors in drag/drop operations:** Use early returns and graceful degradation instead.

6. **TDD for every bug fix — no exceptions:** Write a failing test first, run it to confirm it fails (this proves the bug exists), implement the fix, confirm it passes. Never write the fix first.

7. **Run ESLint on changed files:** Before considering a task done, run `npm run lint` or `npx eslint <changed-files>` to catch formatting and style issues. Lefthook pre-commit checks the same rules; running manually catches issues earlier.

8. **Test fails = you broke it:** If a test fails after your changes, fix it before declaring done.

9. **Keep instructions in sync:** Any change to code documented in this file must include a corresponding update in the same commit. This includes: code examples (if a pattern shown changes, update the example), architecture descriptions (if behavior in Architecture or a lazy doc changes, update it), and lazy docs (`.ai/E2E.md`, `.claude/ARCHITECTURE.md`, `.claude/history/*.md`, `.claude/TROUBLESHOOTING.md`, `.claude/demo/DESIGN_SYSTEM.md`, `.claude/DOCS_SITE.md`).

10. **Never use `expect(true).toBe(true)` or similar no-op assertions:** Every test assertion must verify actual behavior. Tests that always pass regardless of code behavior provide false confidence and zero coverage. If you can't write a meaningful assertion, the test shouldn't exist.

11. **Keep skills and docs in sync with public API:** Any change to the consumer-facing API (new/changed/removed component, directive, input, output, event, utility, token, CSS class, or keyboard shortcut) must update the skill (`skills/ngx-virtual-dnd/SKILL.md`, plus `references/api-reference.md` or `references/guides.md` where they cover it) **and** the docs site (`docs/pages/api/*.mdx` plus any guide page that covers it) in the same commit. A rename also goes into the migration for the next major version, so that `ng update` does it. Internal-only changes (bug fixes, refactoring, performance) do not require skill or docs updates unless they change observable consumer behavior. Describe the current version only: no "Added in x.y.z" notes, "new" badges, announcements or release highlights. Releases are a script (nobody edits the docs then), so the generated `CHANGELOG.md` is the record of what changed when.

12. **Keep Vitest small and fast.** Follow the testing pyramid below. Put browser integration and user journeys in Playwright. Check existing coverage in both suites before adding a regression test.

## Project Structure

- **Main app** (`/src`) - Demo application showcasing the library, plus the docs live examples (`src/app/examples/`)
- **ngx-virtual-dnd** (`/projects/ngx-virtual-dnd`) - Reusable drag-and-drop library
- **Migrations** (`/projects/ngx-virtual-dnd/migrations`) - What `ng update` changes in an app: CommonJS (`.cts`) that the Angular CLI runs on a tree of the app's files. `npm run build:lib` builds them into the package, `ng build ngx-virtual-dnd` doesn't. The version of one ends in `-0` (`4.0.0-0`): so it runs for the pre-releases of a major version too, and not again for the release after them
- **Docs site** (`/docs`) - Rspress 2 documentation site. GitHub Pages serves the docs at `/ngx-virtual-dnd/` and the demo at `/ngx-virtual-dnd/demo/` (see `.claude/DOCS_SITE.md`)

Both follow the Night design system: its tokens live in `src/styles/tokens.css` (demo) and `docs/theme/index.css` (docs).

**Prefixes:** `app-` for main app components, `vdnd-` for library components/directives.

## Code Patterns

### TypeScript

- Avoid `any`; use `unknown` when type is uncertain
- Use native ESM private members (`#` syntax) instead of TypeScript's `private`
  - Exception: Angular signal queries (`viewChild`, `viewChildren`, `contentChild`, `contentChildren`) cannot use ES private fields - use TypeScript `private` for these

### Angular

- Do NOT set `standalone: true` in decorators (default in Angular v21+)
- Use `inject()` function instead of constructor injection
- Put host bindings in `host` object of decorators (not `@HostBinding`/`@HostListener`)
- Use `runOutsideAngular` for RAF loops, programmatic event listeners, and `ResizeObserver`
- Avoid template/host event bindings (`(event)`, `host: { '(event)' }`) for high-frequency DOM events (`mousemove`, `pointermove`, `touchmove`, `scroll`, `resize`, `dragover`) — Angular marks the view dirty on every emission, even with OnPush. Use programmatic `addEventListener` inside `runOutsideAngular` instead. Low-frequency initiation events (`mousedown`, `keydown`, `click`) are fine as template/host bindings.
- Never bind `touchstart` (or `wheel`) as a template/host event: Angular adds it non-passive, so a scroll gesture starting on the element waits for the main thread. Add it programmatically, `{ passive: true }` whenever the listener won't call `preventDefault()` (see `VdndDraggable`'s touchstart listener).
- Signal updates do NOT need `ngZone.run()` - signals work across zone boundaries
- Outputs emitted from listeners outside the zone (drag start/end, drop) DO need `ngZone.run()`: with zone.js, a template listener marks its view dirty but schedules no render
- Never use hand made `ngDevMode`. Use `isDevMode()` instead

### Components

- Set `changeDetection: ChangeDetectionStrategy.OnPush`
- Use `input()` and `output()` functions instead of decorators
- Use `computed()` for derived state
- Prefer inline templates for small components
- Use `class` bindings instead of `ngClass`; `style` bindings instead of `ngStyle`

### Styling: CSS for Static, Bindings for Dynamic

Use CSS rules for values that never change at runtime. Use Angular `[style.*]` bindings **only** for values driven by signals, inputs, or other reactive state.

- **Host styles:** Static properties (`display`, `position`, `overflow`, `pointer-events`) go in `:host` CSS. Only truly dynamic values (e.g., `[style.height.px]="containerHeight()"`) remain as host bindings.
- **Template styles:** Static properties on inner elements go in named CSS classes (e.g., `.vdnd-viewport-spacer { position: absolute; ... }`). Only dynamic values remain as `[style.*]` bindings on the template element.
- **No wrapper divs for static styles:** Don't add wrapper `<div>`s just to apply `position: relative` or `width: 100%` — put these on `:host` or an existing element instead.

### Signal Architecture

```typescript
// Private writable signal
readonly #state = signal<DragState>(INITIAL_STATE);

// Public readonly view
readonly state = this.#state.asReadonly();

// Derived state
readonly isDragging = computed(() => this.state().active);
```

Use `update()` or `set()` on signals (not `mutate`). Note: `DragStateService` uses individual `computed()` projections instead of `.asReadonly()` — both patterns are valid.

### Effects

```typescript
// Correct - no options needed for simple cases
effect(() => {
  this.mySignal.set(newValue); // Signal writes allowed by default
});

// With injector (only when outside constructor)
effect(() => { ... }, { injector: this.#injector });

// WRONG - never use this deprecated option
effect(() => { ... }, { allowSignalWrites: true }); // DO NOT USE
```

### Error Handling

- Never throw errors in drag/drop operations - use early returns
- Use `console.warn()` for recoverable issues (missing attrs, invalid state)
- Guard dev-only logging with `isDevMode()`
- Philosophy: graceful degradation over failure

### Event Listener Cleanup

Attach programmatic listeners inside `runOutsideAngular` and remove each one on the teardown path (`ngOnDestroy`, or a handler's `cleanup()`). A lone listener is an arrow-function field, so the same reference is added and removed (as `DragSession`'s document `keydown` listener). Listeners that are always added and removed together can share the `signal` of one `AbortController` and go by aborting it (as the document and window listeners of a press in `PointerDragHandler`, which aborts the previous press's before adding again). Where some are removed on their own (the shadow-root listeners of `PositionCalculatorService`'s drag session) or there is one set per row (`VdndDraggable`: a virtual list creates rows on every scroll step), keep plain references. Helpers that attach listeners return a cleanup function to call there (see `lib/utils/dom-signal-bindings.ts`).

### Templates

- Do not use arrow functions in templates
- Never bind high-frequency DOM events (`scroll`, `mousemove`, `pointermove`, `touchmove`) in templates — use programmatic listeners outside Angular's zone

### Timing and Rendering

- **Prefer `afterNextRender()`** when waiting for Angular to complete a render cycle
- Use `requestAnimationFrame` only for:
  - Performance throttling (coalescing frequent events), never a virtual list's scroll (decision #13)
  - Animation loops (autoscroll, smooth transitions)
- Use `setTimeout` only for intentional user-facing delays
- **Avoid double RAF patterns** - use `afterNextRender()` instead
- **Never use `queueMicrotask`** to wait for Angular rendering

## Architecture

### Key Architectural Decisions

1. **Placeholder index probe uses capped center + midpoint refinement** for dynamic heights. See `.claude/history/placeholder-algorithm.md` for the detailed algorithm.

2. **Same-list adjustment applied once**: When dragging within the same list, apply +1 adjustment when the probed index is `>= sourceIndex` to compensate for hidden item (`insertionToPlaceholderIndex`; index spaces in `.claude/ARCHITECTURE.md`).

3. **Virtual scroll integration**: During same-list drag, the strategy excludes the dragged item's index (`setExcludedIndex`): offsets after it close up, but the total height (spacer) keeps all N items so content below the list does not shift. `getTotalItemCount()` returns the logical N. Strategy offsets leave out the gap the placeholder opens among the rows, so the range math (`createRowWindow`, `lib/rendering/row-window.ts`) counts it, also when its slot is above the rendered rows (in flow, the placeholder then renders before them all, out of view). A drag from another list makes room for the gap: the scroll range grows by it (`*vdndVirtualFor` tells its viewport the gap: `setPlaceholderGap` of the internal viewport tokens), and so does the rows' box of `vdnd-virtual-content`, which is in the page's flow, so the content below the list moves down instead of being covered. On the drop, the new row counts at the item's height until it is measured: at the estimate, the list would shrink for a frame, and the page clamp its scroll position.

4. **No scroll compensation layers**: Uses raw `scrollTop` directly. Virtual scroll handles spacer adjustments internally.

5. **Gap prevention**: Dragged item hidden with `display: none`; the placeholder fills the slot it leaves. The virtual scroller keeps the hidden source mounted without changing its positioning. The `stickyItemIds` of `*vdndVirtualFor` keep other rows mounted offscreen at their own offsets, out of the flow of the rows in range (`createStickyRows`, `lib/rendering/sticky-rows.ts`). Restore their inline positioning and priorities on return or release. A server renders none of them: the styles that place them would pass for the app's own after hydration. The rows are in item order in the DOM, those kept outside the range too: one moved as it leaves the range would lose the focus of a field in it, and replay its `animate.leave`.

6. **Overlay container for drag preview**: `VdndDragPreview` teleports its host element into a body-level `<div class="vdnd-overlay-container">` via `afterNextRender`. This escapes ancestor CSS `transform`/`perspective`/`filter` that create new containing blocks for `position: fixed` (e.g. Ionic's `ion-page`). Angular change detection works on the logical component tree, so signals/effects/bindings keep working after the DOM move. Unit tests must use `document.querySelector()` instead of `fixture.debugElement.query()` to find the teleported preview. The default preview stays in the page overlay. The draggable reads the value of `provideVdndPreviewTopLayer(enabled)` from its injector (default false) and records it on `DraggedItem.previewTopLayer` so the shared preview follows the source through settling. Only for opted-in drags, a `popover="manual"` wrapper (`vdnd-drag-preview-layer`, with `all: unset` so neither the browser's nor the page's popover styles reach it) shows the preview box in the browser's top layer, above dialogs and popovers. Each drag shows it again, as the last one shown is on top, and only after the teleport: a popover that moves in the DOM closes. The preview's transform is written imperatively, never bound: pointer moves and keyboard slots in `DragSchedulerService`'s frame-writer phase (the same animation frame as the hit-test), everything else (drag start, settle) from an `afterRenderEffect` that reads the cursor untracked. Its template must not read `cursorPosition`, or every pointer frame schedules an app-wide render that paints one frame late.

7. **Shift animation is FLIP on top of layout**: Items move by layout (placeholder in flow), so CSS transitions can't animate them. When `VDND_ANIMATION_CONFIG` is provided, `ShiftAnimator` (`lib/utils/shift-animator.ts`) snapshots rendered item positions (relative to scroll content) before a placeholder change and plays a `translate` WAAPI animation after render (the individual property with a replace effect, so it composites in Chromium and composes with the row's own `transform`; `composite: 'add'` only when the row sets its own `translate`). Views recycled by `VdndVirtualFor` must cancel their animation, and animation entries are keyed by item ID, not element (a recycled element renders another item). Drag end is one more FLIP pass (rows slide into the committed order instead of snapping). Hit-testing is pure math, so in-flight transforms never affect the drop index.

8. **Drop animation is visual-only, after the drop**: The drag state still ends synchronously and `itemDrop`/`dragEnd` are never delayed. `VdndDragPreview` keeps the preview rendered from `endedDragState()` while settling, and after the next render `DropAnimator` (`lib/utils/drop-animator.ts`) glides it onto the item's rendered element (found by `data-*` attributes in the target list, then the source list) while hiding that element with an `opacity` animation. A new drag cancels it, and a virtual list that pools the row shows it again (`revealDropTargetIn`: the element renders another item next). The settling preview uses `data-testid="vdnd-drag-preview-dropping"`, so E2E `dragPreview` locators see the drag as over immediately.

9. **Droppables are found through a registry, never a document query**: `VdndDroppable` registers its element (by ID and group) with `DroppableRegistryService` from an effect (in the change detection that creates it, so `afterNextRender` hooks of that render find it) and unregisters on destroy. Hit-testing, keyboard list switching, drop animation and focus restore read the group's droppables from it. It also delivers the drop: `DragStateService.endDrag()` hands the ended state to the target's registered handler, so `itemDrop` fires synchronously right after `dragEnd` (no effect, nothing for a later render to replay or lose). A (un)registration during a drag makes the next hit-test re-read the candidates. The directive's `resolvedId` is the explicit name or a per-instance ID from the app registry. `*vdndVirtualFor` inherits it, unless it is in an item of that list, such as the log a task shows (`VDND_ITEM_LIST`, which `vdndDraggable` provides). IDs must be unique across mounted lists. The registry skips ambiguous drops and checks collisions after render in development. A list's group is the `vdndGroup` on or around it (DI), else one of its own (its generated ID). An item goes by the list around it in the DOM (`listAround`, `lib/utils/list-draggables.ts`), wherever its template is declared, and only in no list by the `vdndGroup` on it or around its template. Test fixtures that build droppables from raw DOM must register them.

10. **A virtual list checks only the rows that come in**: `*vdndVirtualFor`, which renders the rows of every virtual list (`vdnd-sortable-list` has one in it), does so through `RowRenderer` (`lib/rendering/row-renderer.ts`: views by item ID, order, pooling and checks, and the placeholder among them; the directive keeps inputs, signals, strategy, the placeholder's element and the rows' layout), and measures them through `createRowMeasurer` (`lib/rendering/row-measurer.ts`). The renderer calls `detectChanges()` (untracked) on the rows that come in, new or pooled (recycled). What a row that stays shows changes only with the list's inputs: in a check of the view the rows are in, which checks them all. Never `markForCheck()` a row: it marks every ancestor up to the root, so each scroll step and placeholder move would re-render the consumer component, its ancestors and every row. A placeholder move touches no row. Angular checks every row in a view whenever it checks that view (for example when a signal its template reads changes). So `vdnd-sortable-list` has its rows in the view of a component of their own, as its own view is checked with every change of its scroll range. And `ngDoCheck` flags a check of the view the rows are in (`viewCheckPending`): Angular checks the rows right after the directive's effects, so the renderer leaves them to that check instead of checking them twice, and `ngAfterContentChecked` lays them out. As with `@for`, a row keeps its view while its item ID stays rendered, and only the rows out of order move (a longest increasing subsequence stays in place: `lib/rendering/row-order.ts`). A row that leaves is destroyed, or with `recycleRows` (an input of `*vdndVirtualFor` and `vdnd-sortable-list`, with `provideVdndRecycleRows()` for its default) detached into a pool for the rows that come in (never the dragged item's, found because it holds the dragged element: destroying it cancels the drag; nor one whose nodes are still in the DOM after the detach: a leave animation keeps them there, and Angular removes them when it ends). Rows move with `ViewContainerRef.move()`, so the container's order (and query order) always matches the page. Angular plays the leave and enter animations of a moved view (before 21.2.1 it also removes its element when the leave animation ends; from 21.2.1 only if it moves again first); only `@for` avoids that. This is documented as an Angular limitation (Known limitations page, `docs/pages/guide/more/limitations.mdx`): don't work around it by moving DOM nodes outside the `ViewContainerRef`, which puts its order out of step with the page. A pooled view is always checked when reused: nothing checked it while detached. That check hands its directives the new item, and Angular re-checks the component view the row is in (every row; for `*vdndVirtualFor` the consumer's template too) when a signal the row's host bindings read is notified: for a row checked on its own as soon as one is, value or not. So `VdndDraggable`'s host bindings read its inputs untracked and track only drag state (`hostId()`, `hostDisabled()`, `hostDragging()`, `hostPending()`), never an input or a computed of one (`isDragging`, `isPending`). A row whose host bindings read another signal derived from its inputs still re-checks that view on each reuse: an Angular limitation (Known limitations page). `PointerDragHandler` drops a press whose draggable renders another item or leaves the page before the drag starts, and `VdndDraggable.isPending` belongs to the pressed item. `*vdndVirtualFor` reconciles, positions and measures its rows only when something it renders them from changed (`#rendered` in `#updateViews`: items, range, sticky rows, strategy version, placeholder, drag): a scroll within the rendered range, and the effect's run after a scroll event already rendered the change, do nothing. Anything new the rows or the placeholder are rendered from must join that list.

11. **Library templates never forward high-frequency outputs with template listeners**: Angular marks the listening view and every ancestor dirty before running a template listener, so `(placeholderMove)="placeholderMove.emit($event)"` would re-render the consumer's whole component chain on every placeholder move. `VdndSortableList` has its `VdndDroppable` as a host directive, whose `itemDrop` and `placeholderMove` are the list's own. For the same reason `VdndDroppable` writes its `vdnd-droppable-active` class from an effect: bound, Angular would check the view the list is in, with every row, each time a drag enters or leaves the list.

12. **Scroll insets are plain numbers the consumer passes**: `scrollInsetTop`/`scrollInsetBottom` (on `vdndScrollable`, `vdnd-virtual-viewport`, `vdnd-sortable-list`) give the space sticky content covers. They are reflected as `data-scroll-inset-*` attributes, and drag code reads them live through `lib/utils/scroll-insets.ts`. The visible part of a list is its own uncovered rect clipped by the uncovered rect of every scroll container around it (`visibleRect`); hit-testing, the constrained clamp and edge snap (both through `lib/utils/constraint-rect.ts`, so they agree), autoscroll edges, the drop animation and the keyboard reveal use it. The viewport that scrolls a list's rows (`listViewport`) is the list itself, or the one inside it whose nearest droppable or draggable is the list: not one in a row or a nested list, and none for an element that is no droppable; its insets move only the edges they cover. Rect helpers return `null` when no area is left: a `DOMRect` with a negative height normalizes into the gap between the two rects. An inset change mid-drag goes through `refreshDragOnScrollInsetChange` (re-measure, re-clamp, re-collect autoscroll containers, keyboard reveal after the render). `vdnd-virtual-viewport` (so `vdnd-sortable-list` too) reserves its insets around its rows, so the first and last slots can scroll clear of them: the rows start `scrollInsetTop` down (its `rowsOffset`: its `contentOffset` when that is more; scroll geometry and `*vdndVirtualFor` subtract it), and the spacer and the content wrapper's bottom padding add `scrollInsetBottom`. Don't add registries or callbacks for sticky elements: the consumer measures.

13. **A scroll or resize renders its rows before the browser paints it**: browsers dispatch the scroll event in the frame that first shows the new position, before its layout and paint, and report a resize to ResizeObservers after that layout, before the paint. `bindScrollTopSignal` and `bindResizeObserverHeightSignal` (`lib/utils/dom-signal-bindings.ts`) commit the position or the size (and a scroll position restored without a scroll event: a list shown again; nothing while it has no layout box, so a hidden list keeps its rows) there and call `onCommit`: the built-in scroll containers (`vdndScrollable` and `vdnd-virtual-viewport` share theirs: `createScrollArea`, `lib/utils/scroll-area.ts`) tell `*vdndVirtualFor` (`onViewportChange`, `lib/utils/viewport-changes.ts`; `vdnd-virtual-content` also for its header's resizes), which renders and moves its viewport's content wrapper (a written transform, not a binding. Its scroll range stays bound: with a new strategy, for another `itemHeight`, an effect would write an empty range before the list's effect gives that strategy its items, and the browser clamp the scroll position). It renders through `createFrameRender` (`lib/rendering/frame-render.ts`), in `ngZone.run()`: the listeners of rows created there run in the zone. As that has a zone.js app checked, it renders only when other rows are in view than change detection last came to the list with, or rows have other heights: not after a scroll of the library's own, nor for one that leaves the same rows in view, as most do. For the same reason the lists don't track the scroll position with zone.js (`untrackedInZone`): an effect notified outside the zone has Angular check the app too, also when it then finds nothing new. They go by each new position when told of it (`onMove`, then `RowWindow.followScroll()`), which changes their `range` signal only when other rows are in view. Without zone.js they track it: that costs next to nothing there, and in a drag it has Angular come right after the hit test, in the same animation frame, so the placeholder shows in the frame that moved it (`e2e/angular/frame-render.spec.ts`). With a new size they measure their rows first: in a list made larger, their text can wrap less, and their own ResizeObserver can report after the list's. Then they give the browser the new scroll range, which is all a list at its end has to shorten. A container tells all its lists the position, and has them all measure their rows, before the first one renders, so one check renders them all. Its public `scrollTop()` still tells the app every position. What the app calls (`scrollTo()`, `scrollBy()`, `scrollToIndex()`) scrolls at once but never renders: a call can come from the code of a row (an editor that shows the list from its top when it closes), while the list renders its rows or Angular checks or destroys them. The scroll event renders the rows there, or for `scrollToIndex()` the next change detection, if that comes first. After it, `scrollToIndex()` measures them in the first phase of the render hooks and goes to where the row starts by their heights, so the app's `afterNextRender()` finds the row there to focus (`createScrollRequest`, `lib/rendering/scroll-request.ts`). The last scroll counts: whatever the app scrolls with after it takes over (every public scroll method notes its call: `noteScrollCall`). It commits the height with the position (`HeightBinding.commit`): a list first shown, or one with a `max-height` whose rows just rendered, is told its height only a frame later. Never defer it to `requestAnimationFrame` or to the change detection a signal change schedules: that frame paints the previous rows, blank wherever a fast scroll (trackpad flick, dragged scrollbar thumb) moved past the overscan, and fully blank for a list shown again (`e2e/scroll-rendering.spec.ts`). For the same reason the range is computed from the scroll position clamped to where the rows end (in `createRowWindow`): items that shrink below it (a filter) render their last rows before the browser's clamp, whose scroll event comes a frame later.

### Safari Autoscroll

Scroll with `scrollAtOnce` (`lib/utils/scroll-at-once.ts`), never `scrollBy()`, with a synchronous callback — no RAF delay. It assigns `scrollTop`, except where the CSS makes scrolling smooth (`scroll-behavior`): there an assignment only starts an animation, and what goes on from the new position goes on from the old one. Every scroll of the library's own uses it, or passes `behavior: 'instant'` to the `scrollTo()` of a scroll container (`*vdndVirtualFor.scrollToIndex`); only the public `scrollTo()` and `scrollBy()` do as the CSS says. See `.claude/history/safari-autoscroll.md` for details.

### Keyboard Drag

**Constraints:**

- Hidden elements (`display: none`) can't receive keyboard events or focus
- Solution: Document-level keyboard listeners during drag, in the capture phase (a pointer drag's Escape too): the page's own listeners, such as a dialog's for Escape, must not act on the drag's keys
- Keys typed into a field elsewhere on the page are the field's (`isTypedElsewhere`), all but Escape
- Focus: Restore with `afterNextRender()` using `EnvironmentInjector`, once the item's list has scrolled to it (`revealItem`). A virtual list renders and measures the rows there at once: a far move cancelled leaves the item unrendered, and a drop right after a key leaves it among rows still at their estimates, whose real heights would move it out of view. A scroll container of the app's own tells its new position only in its scroll event, so there it goes again after the render of the next frame, for up to 3 frames. What the app has focused by then keeps the focus
- Left and right follow the group's DOM order from the registry. Right advances in LTR and Left in RTL. Skip hidden and disabled targets.
- PageUp and PageDown move the target as far as the item still shows in the page it leaves (`pageHeight`: what the list shows at once, uncovered), so the last row shown becomes the first. The distance (`DragIndexCalculatorService.getPage`) comes from the heights of the rows, those not measured yet at the average of the others (`getLikelyDistance`: a low estimate would skip rows), or from the rendered rows of a plain list
- Scroll into view: every key that moves the target scrolls the target slot into the visible part of the list, synchronously (a drop can follow before the next render). First the containers around the list scroll sideways until its width shows (`revealSideways`: a board's column). Then, vertically, `DragIndexCalculatorService.revealSlot` does it: strategy offsets for virtual lists, the rendered rows (or a `vdnd-placeholder`) for plain `@for` lists, scrolling each container around them nearest first, clear of the insets of the scroll containers around it that can't scroll the slot out from under them (`revealRange`). A slot taller than what shows of the list shows its top (`revealDelta`). A virtual list scrolls itself first, then the containers around it reveal what its scroll range can't (`revealRangeAround`: its first slot under a page's sticky header). What is around a list scrolls no further than the list shows the slot (`rangeInView`: the slot after its last row has no room there before the render), and not at all behind a `position: fixed` panel, unless a transformed element around the panel holds it (`parentItScrollsWith`). `KeyboardDragService` runs the reveal again after the key's render (the scroll range has room for the placeholder by then), and whenever the slot can move under the list (rows measured at other heights than estimated, live updates, a new size or inset), but not once the user has scrolled. A scroll event tells that (`noteScrollPositions`), not the position alone: the browser moves it with a change of the list too (scroll anchoring, a shorter scroll range), and the slot is revealed again before that event, and the page with what comes in above the list, which leaves the list in place
- Preview: `KeyboardDragService.#followSlot` keeps `cursorPosition` on the target slot as rendered (the placeholder, or the row there in a plain list without one), after slot changes and on scroll or resize. Only an active placeholder slide requests successive frames. It is null, and the preview hidden, while the slot is scrolled out of view
- Live updates: after each render, `KeyboardDragService` checks the target list. Virtual lists retain a lazy key snapshot per immutable items array and `itemIdFn`. Only a change of snapshot requires comparing keys. Plain lists read their rendered draggable IDs. The service moves the slot with the items around it (`followInsertionIndex`). It never goes by the dragged item's own move: an app that reorders its list in `(placeholderMove)` would move the slot on with every move

**Screen Reader Announcements:** Not built-in (i18n complexity). Consumers implement using position data in drag events. See the Accessibility guide (`docs/pages/guide/features/accessibility.mdx`) for an example.

## Lazy Documentation

Load these ONLY when working on specific areas:

| Doc                                                  | When to Load                                     |
| ---------------------------------------------------- | ------------------------------------------------ |
| `.ai/E2E.md`                                         | Before writing/modifying Playwright tests        |
| `.claude/ARCHITECTURE.md`                            | Before changing drag, index or gesture code      |
| `.claude/demo/DESIGN_SYSTEM.md`                      | Before styling demo pages, docs pages, or theme  |
| `.claude/DOCS_SITE.md`                               | Before working on the docs site or live examples |
| `.claude/history/safari-autoscroll.md`               | If debugging Safari scroll drift                 |
| `.claude/history/placeholder-algorithm.md`           | If modifying placeholder index calculation       |
| `.claude/TROUBLESHOOTING.md`                         | If debugging unexpected behavior                 |
| `skills/ngx-virtual-dnd/SKILL.md`                    | When modifying the library's consumer-facing API |
| `skills/ngx-virtual-dnd/references/api-reference.md` | When modifying the library's consumer-facing API |
| `skills/ngx-virtual-dnd/references/guides.md`        | When modifying the library's consumer-facing API |

### When to Create Lazy Documentation

Lazy-load when: specialized (one subsystem), debugging/troubleshooting, or historical context. Inline only when broadly relevant (>20% of conversations), concise (≤3 lines), and actionable. Never duplicate between CLAUDE.md and lazy docs — single source of truth.

## Common Tasks

| Task                           | Load First                                                         | Key Tests                                                                                                |
| ------------------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| New E2E test                   | `.ai/E2E.md`                                                       | All browsers: `npm --silent run e2e:quiet`                                                               |
| Modify placeholder calc        | `.claude/history/placeholder-algorithm.md`                         | `placeholder-behavior.spec.ts`, `placeholder-integrity.spec.ts`, `drag-index-calculator.service.spec.ts` |
| Update skills after API change | `skills/ngx-virtual-dnd/SKILL.md`, `api-reference.md`, `guides.md` | -                                                                                                        |
| Docs page or live example      | `.claude/DOCS_SITE.md`                                             | `npm run docs:build`, `docs-examples.spec.ts`                                                            |
| Add new subsystem doc          | See lazy doc criteria above                                        | -                                                                                                        |

## Testing

- **Unit tests:** Angular CLI runs Vitest against source (headless Chromium for the library, jsdom for the demo), zoneless by default. Server rendering, teardown, hydration and the migrations of `ng update` run separately in Node (`vitest.ssr.config.ts`).
- **E2E tests:** Playwright - **ALWAYS run after code changes**
- Use Page Object Model pattern for E2E tests

### Commands

Use the quiet commands by default. Success produces no test output. On failure check the exit code and the first diagnostic. Search the saved log for the relevant test or stack if needed. Avoid pasting the entire log into the conversation. Pass filters to the focused commands after `--`.

```bash
# Source tests, also run by pre-push. No package build required.
npm --silent run test:quiet
npm --silent run test:lib:quiet -- --include='**/drag-gestures.spec.ts'

# Package checks (server rendering, hydration and migrations) and demo E2E require dist.
npm run build:lib
npm --silent run test:ssr:quiet
npm run typecheck

# Focused iteration, then all desktop and mobile projects
npm --silent run e2e:quiet -- --project=chromium e2e/angular/drop.spec.ts
npm --silent run e2e:quiet

# Docs site
npm run docs:dev    # :3000 (run `npm start` too for live examples)
npm run docs:build  # type-check + build; fails on dead links

# Interactive debugging only
npx ng test ngx-virtual-dnd --watch --no-headless
npx playwright test --reporter=list
```

### Testing pyramid

Choose the smallest test that can reproduce the failure. Search both suites for the same observable outcome first. Extend an existing test when it already exercises that path.

- **Many fast Vitest tests** cover decisions in isolation. Pass known heights and offsets to the calculation and assert the resulting index or scroll delta. Cover boundary cases here. For an Angular binding or output, use the smallest fixture that exposes it.
- **Fewer Playwright tests** cover browser integration across Chromium, Firefox and WebKit. Real layout, scroll events, resize delivery, painting, focus, pointer and keyboard interactions belong here. For example, cancel a keyboard drag after the source has scrolled out of range and check that focus returns to the visible row.
- **A few full journeys** connect those behaviours in the demo. Avoid repeating a whole journey for every input or list type. Exercise shared logic once and add cases where implementations differ.

When both layers need coverage, name the distinct failure each catches. A unit test can verify the reveal delta and Playwright can verify where the row actually lands. Do not replay the same drag in a Chromium TestBed. When moving a regression, verify the replacement catches the failure before removing coverage.

### Unit Test Guidelines

- Every assertion must test actual behavior — never use `expect(true).toBe(true)` or equivalent no-op patterns
- Test behavior, not implementation details
- Include negative tests (verify things DON'T happen when they shouldn't)
- Use `TestBed.tick()` for Angular work and `fixture.whenStable()` only when the unit schedules asynchronous work. Leave the browser out of timing decisions.
- Do not wait for real animation frames, sleep, poll geometry or add settle loops in Vitest. Drive a scheduler explicitly when testing scheduling logic. If the result depends on the browser producing a frame, use Playwright.
- Keep the Node suite independent of the browser TestBed. When adding a server-only spec, include it in `vitest.ssr.config.ts` and exclude it from both the library browser target in `angular.json` and its compilation in `projects/ngx-virtual-dnd/tsconfig.browser.json`.

### E2E Patterns

See `.ai/E2E.md` for comprehensive E2E testing patterns (timing, browser differences, assertions, gotchas).

### Cleanup

When finished a task always kill servers started during development. Never leave hanging processes, tasks.

## Accessibility

- Follow WCAG AA requirements (focus management, color contrast, ARIA)
- Support keyboard navigation (space to activate, escape to cancel)

## Tooling

- **Git hooks:** Lefthook (lint on pre-commit, test on pre-push, commitlint on commit-msg)
- **npm:** version pinned by `packageManager` in `package.json` (npm 12); CI installs exactly that version. npm 12 blocks dependency install scripts unless `allowScripts` in `package.json` allows them. When a new or updated dependency has install scripts, review them with `npm approve-scripts --allow-scripts-pending`, then `npm approve-scripts <pkg> --no-allow-scripts-pin` or `npm deny-scripts <pkg>`. Never approve with `--all`.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/) format:

```
type(scope): description
```

**Types:** `feat`, `fix`, `perf`, `docs`, `refactor`, `test`, `chore`
**Scopes:** `lib`, `demo`, `e2e`, `docs`, `deps`, `release`
**Scope selection:** Match the scope to the files changed, not the feature area the change is "about." E2E-only changes use `e2e`, library-only changes use `lib`, demo-only changes use `demo`. Mixed changes spanning library + tests use `lib` (the primary change).
**Breaking changes:** Add `!` after type (e.g., `feat!:`) or `BREAKING CHANGE:` in footer
**PR titles:** Must follow the same Conventional Commits rules as commit messages (`type(scope): description`).

## Documentation Updates

### Docs site (`/docs/pages`)

The primary human-facing documentation. See `.claude/DOCS_SITE.md`.

### README.md (`/README.md`)

`npm run build:lib` copies the root README and LICENSE into the package on every package build. Keep packaging independent of tests. Pre-push runs source tests and leaves the package alone.

A short landing page (also the npm README): pitch, install, one example, links to the docs. Update it only when the install steps, the example, or the docs structure it links to changes.

### CHANGELOG.md

Auto-generated — do NOT manually edit.

## Releasing

Run `npm run release [patch|minor|major]` to release. Use `npm run release:dry-run` to test.

## Design System

When working on demo pages, docs pages or the docs theme, load the `ngx-virtual-dnd-design` skill and follow `.claude/demo/DESIGN_SYSTEM.md`.
