# Changelog

All notable changes to this project will be documented in this file. See [commit-and-tag-version](https://github.com/absolute-version/commit-and-tag-version) for commit guidelines.

## [4.0.1](https://github.com/gultyayev/ngx-virtual-dnd/compare/v4.0.0...v4.0.1) (2026-12-30)

## [4.0.0](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.8.0...v4.0.0) (2026-12-30)

### ⚠ BREAKING CHANGES

- **lib:** `*vdndVirtualFor` creates a new view for a row that scrolls in. Set `recycleRows`
  on it, or provide `provideVdndRecycleRows(true)`, to reuse the views of the rows that scroll out.
- **lib:** `dragDelay` is for touch only, and is 200 by default, except on a `dragHandle` that
  is no link or control. Set it to 0 to have a finger drag a row as soon as it moves, as before.
- **lib:** `DraggableDirective`, `DroppableDirective`, `DroppableGroupDirective`,
  `ScrollableDirective`, `VirtualForDirective`, `ContentHeaderDirective`,
  `VirtualSortableListComponent`, `VirtualViewportComponent`, `VirtualContentComponent`,
  `DragPreviewComponent` and `PlaceholderComponent` are now `VdndDraggable`, `VdndDroppable`,
  `VdndGroup`, `VdndScrollable`, `VdndVirtualFor`, `VdndContentHeader`, `VdndSortableList`,
  `VdndVirtualViewport`, `VdndVirtualContent`, `VdndDragPreview` and `VdndPlaceholder`. The type
  `VdndVirtualViewport` is now `VdndVirtualViewportContext`.
- **lib:** `droppableId` in `DragStartEvent` and `DragEndEvent` is now
  `sourceDroppableId`, and `data` is always there in the type of both.
- **lib:** `first` and `last` of `*vdndVirtualFor` are true for the first
  and last item of the list, not for the first and last rendered row.
- **lib:** `placeholderId` is gone from `DropEvent.destination`,
  `DragState`, `DragStateService` and `DroppableDirective`, and so are
  `END_OF_LIST` and `DragStateService.setPlaceholder()`. Use
  `destination.index`, `placeholderIndex` and the `placeholderMove` output.
  `startDrag()`, `updateDragPosition()` and `updateScrollOnlyPlaceholder()` of
  `DragStateService` take no placeholder ID, and
  `PositionCalculatorService.findDroppableAtPoint()` no dragged element.
- **lib:** `PositionCalculatorService`, `KeyboardDragService`, `ElementCloneService`,
  `OverlayContainerService`, `FixedHeightStrategy`, `DynamicHeightStrategy`, `VirtualScrollStrategy`,
  `VDND_VIRTUAL_VIEWPORT`, `VDND_GROUP_TOKEN`, their types and `INITIAL_DRAG_STATE` are no longer
  exported. The upgrade guide says what to use instead.
- **lib:** `trackBy` of `*vdndVirtualFor` is now `itemIdFn`. It takes the item only and
  returns a string. `trackByFn` of `vdnd-sortable-list` and `vdnd-virtual-scroll` is gone: they track
  their rows by `itemIdFn`.
- **lib:** `vdnd-sortable-list` has no `containerHeight`: give it a CSS
  height, and no `overflow` of its own. Its padding no longer moves the rows. The
  `vdnd-virtual-scroll` and `.vdnd-sortable-list-droppable` in it are gone. Its
  item template has the context of `*vdndVirtualFor` (`VirtualForContext`):
  `first`, `last` and `count`, but no `isSticky`.
- **lib:** `vdndDraggableGroup`, `vdndDroppableGroup` and the `group` input of
  `vdnd-sortable-list` are gone. Put `vdndGroup` on the list or around the lists, and import
  `DroppableGroupDirective` there. It also counts for the lists nested in its element whose
  templates are declared there. An item can't have another group than the list it is in.
  `DroppableDirective.effectiveGroup` and `PositionCalculatorService.getDroppableParent()` are gone.
- **lib:** `VirtualScrollContainerComponent` (`<vdnd-virtual-scroll>`)
  and `VirtualScrollItemContext` are removed: use `<vdnd-sortable-list>`, or
  `<vdnd-virtual-viewport>` with `*vdndVirtualFor`. `DragPlaceholderComponent`
  (`<vdnd-drag-placeholder>`) is removed too: the lists render a `div` with the
  same classes.
- **lib:** a click on a row takes the focus, and Space then picks the row up. Styles for
  `:focus` show on a click too: use `:focus-visible` for the focus ring.
- **lib:** a row is no longer dragged by a control in the shadow
  DOM of a web component in it, an element with the role `button`,
  `checkbox`, `combobox`, `radio`, `searchbox`, `slider`, `spinbutton`,
  `switch` or `textbox`, or a `<summary>`, nor picked up with Space there.
  A row that is dragged by one, such as a Material expansion panel, needs
  it as its `dragHandle`. A handle that is a button now drags with the
  pointer too.
- **lib:** draggables no longer have `aria-grabbed`, nor droppables `aria-dropeffect`.
- **lib:** the output `drop` of `vdndDroppable` and `vdnd-sortable-list` is now `itemDrop`,
  with the same `DropEvent`. A `(drop)` left in a template listens to the browser's event only.

### Features

- **lib:** drag with a held finger by default, and let a tap click ([8613fd1](https://github.com/gultyayev/ngx-virtual-dnd/commit/8613fd1fcb025ee1a1048954597bb39b0659f108))
- **lib:** export only what apps use ([f075bfe](https://github.com/gultyayev/ngx-virtual-dnd/commit/f075bfe0cea6647e2778c7760718b12b983bd9d4))
- **lib:** give a row the focus on a click ([6777e0f](https://github.com/gultyayev/ngx-virtual-dnd/commit/6777e0f14f8e6b92c471a023e44b595c2551f8a0))
- **lib:** keep chosen rows of *vdndVirtualFor rendered ([efff06e](https://github.com/gultyayev/ngx-virtual-dnd/commit/efff06e68dce92d35f493f95dc0b6957deba49b9))
- **lib:** let an element around a vdnd-virtual-viewport take the drops for its rows ([877521c](https://github.com/gultyayev/ngx-virtual-dnd/commit/877521cae37e12782d521833ed5f46065610b602))
- **lib:** make vdnd-sortable-list the element that scrolls its rows ([eae97e1](https://github.com/gultyayev/ngx-virtual-dnd/commit/eae97e18b821b5d964a8f9734dc362a7dae4a716))
- **lib:** name groups with vdndGroup only, on a list or around lists ([bc9a683](https://github.com/gultyayev/ngx-virtual-dnd/commit/bc9a68309a91845375407d53f014611c1b896583))
- **lib:** name the classes after their selectors ([479d3a7](https://github.com/gultyayev/ngx-virtual-dnd/commit/479d3a7fe6906f35ad20993f478ef41f4bae96f6))
- **lib:** name the output of a drop itemDrop ([31cfee6](https://github.com/gultyayev/ngx-virtual-dnd/commit/31cfee68e8e83c228c90bbf5ceb0ae04ca50069e))
- **lib:** recycle rows only where the app asks for it ([a2ecb30](https://github.com/gultyayev/ngx-virtual-dnd/commit/a2ecb308af268952bf9e85acfd03fdb31ee64427))
- **lib:** remove the deprecated aria-grabbed and aria-dropeffect ([ed69a7c](https://github.com/gultyayev/ngx-virtual-dnd/commit/ed69a7c830c50388ad21947f4bae6831589e3b7e))
- **lib:** remove vdnd-virtual-scroll ([a285a8c](https://github.com/gultyayev/ngx-virtual-dnd/commit/a285a8c1a674ad702f4866ce81dc3c3ef052c810))
- **lib:** tell a row whether it is the first or last of the list ([b8d60ef](https://github.com/gultyayev/ngx-virtual-dnd/commit/b8d60efabd130a014b7231fc2dd6663c11bb78ef))
- **lib:** tell items apart by itemIdFn in every list ([1abdbf4](https://github.com/gultyayev/ngx-virtual-dnd/commit/1abdbf4b197703bf5481753486ad12a5f2bb4cfd))
- **lib:** type the data in an item's own events, and name both lists ([f3fb60d](https://github.com/gultyayev/ngx-virtual-dnd/commit/f3fb60d9cd3a8cc448e2db8385644e676e352fad))
- **lib:** upgrade apps to 4.0 with ng update ([9e34cd7](https://github.com/gultyayev/ngx-virtual-dnd/commit/9e34cd7aaffe24d4794252d188d9cc7023b68a46))

### Bug Fixes

- **lib:** drop a tall item between the last rows of a list in vdndScrollable ([0263ded](https://github.com/gultyayev/ngx-virtual-dnd/commit/0263ded04a92e348e18d70155e68e5ba0cf652f9))
- **lib:** give a plain list anywhere in a page-scroll list its own slots ([92799ad](https://github.com/gultyayev/ngx-virtual-dnd/commit/92799adb372b0eb5de445a84212e801382ed8c06))
- **lib:** give a plain list in the header of vdnd-virtual-content its own slots ([38fac4c](https://github.com/gultyayev/ngx-virtual-dnd/commit/38fac4cc3f9391a1ea2debba8c9041bebf9243be))
- **lib:** go by the rows of a virtual list that comes in or goes during a drag ([0a09caa](https://github.com/gultyayev/ngx-virtual-dnd/commit/0a09caab3546033834352c767615376330e772c7))
- **lib:** keep a disabled draggable that is a button or a link in the tab order ([e8f1060](https://github.com/gultyayev/ngx-virtual-dnd/commit/e8f1060850c8abd68908190f36df39f8fcdd9080))
- **lib:** keep a list in place when the dropped item is not in it ([956b0e9](https://github.com/gultyayev/ngx-virtual-dnd/commit/956b0e920da015a9260c5437c3b02f3242ae98c6))
- **lib:** keep sticky rows in place as the rows before them are measured ([05588ff](https://github.com/gultyayev/ngx-virtual-dnd/commit/05588ff81d92d8117145f77ba1c9ef7d962881be))
- **lib:** keep the focus of a field in a sticky row that scrolls away ([40c6ae8](https://github.com/gultyayev/ngx-virtual-dnd/commit/40c6ae84e86b6af5051500a643e7fd262217ca93))
- **lib:** lay out sticky rows with the others after hydration ([daae640](https://github.com/gultyayev/ngx-virtual-dnd/commit/daae640d3455f261428dc39862e44e7e28657a46))
- **lib:** leave a drag over a list to it when its items show virtual lists ([b073caa](https://github.com/gultyayev/ngx-virtual-dnd/commit/b073caa033f5df11e8b089c0ce556ed556a1d2f3))
- **lib:** leave no blank space for a frame when a list with measured rows grows ([1356980](https://github.com/gultyayev/ngx-virtual-dnd/commit/135698045f536d8e581a263167479537fd0c88e7))
- **lib:** leave presses to controls in shadow DOM, ARIA widgets and summary ([5331d35](https://github.com/gultyayev/ngx-virtual-dnd/commit/5331d35517f85298d6851b663635e3a268efafdf))
- **lib:** open a gap as tall as the rows in lists with fixed heights ([073f546](https://github.com/gultyayev/ngx-virtual-dnd/commit/073f546065b87dc2fc37333b915ef1af849e6a1e))
- **lib:** show all of a row dropped at the edge of a vdnd-virtual-viewport ([5960f34](https://github.com/gultyayev/ngx-virtual-dnd/commit/5960f34165632123d961e181b215e1eaadbf0330))
- **lib:** show the row a render hook goes to when only its height changed ([072f4b0](https://github.com/gultyayev/ngx-virtual-dnd/commit/072f4b06b0e5e6bd790fa69ecbaa756d8f252a81))

### Performance

- **lib:** check no component when a drag comes over a list or leaves it ([a768b04](https://github.com/gultyayev/ngx-virtual-dnd/commit/a768b04de8486c59a9952eb4c9f72859d04e0c99))
- **lib:** check the app only for scrolls that change the rendered rows ([bc5f0b7](https://github.com/gultyayev/ngx-virtual-dnd/commit/bc5f0b7c5c5fcd23a37278da40f8d81ff4d55322))
- **lib:** check the rows of *vdndVirtualFor once in a check of the view they are in ([c360d93](https://github.com/gultyayev/ngx-virtual-dnd/commit/c360d930280c2658eb11bf681eb85c06aae31584))

### Refactoring

- **lib:** remove the placeholder IDs that 3.x deprecated ([dbb1439](https://github.com/gultyayev/ngx-virtual-dnd/commit/dbb1439af2d6fa9d5519b4189361732668c68489))

## [3.8.0](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.7.0...v3.8.0) (2026-12-28)

### Features

- **lib:** add scrollToIndex to every virtual list ([0a859be](https://github.com/gultyayev/ngx-virtual-dnd/commit/0a859be708e1fd3f85d7dc4655974e444db98ddd))
- **lib:** move by pages and to the ends of a list in a keyboard drag ([2b32362](https://github.com/gultyayev/ngx-virtual-dnd/commit/2b3236218edd7951f348e94cdda9ecac926aa50e))

### Bug Fixes

- **lib:** bring the item back into view to focus it after a keyboard drag ([566b860](https://github.com/gultyayev/ngx-virtual-dnd/commit/566b86055357253d0944baced3c43ba88fb4b5e0))
- **lib:** keep *vdndVirtualFor rows while a panel around them fades out ([795d21b](https://github.com/gultyayev/ngx-virtual-dnd/commit/795d21b7c3d1911187b3f28927840f7802e1a7e7))
- **lib:** keep a keyboard drag's slot in view while its rows are measured ([6b64923](https://github.com/gultyayev/ngx-virtual-dnd/commit/6b649235c58517ed800d269495a3cdcc19576d23))
- **lib:** keep a sticky row in its slot while a tall item is dragged above it ([174611c](https://github.com/gultyayev/ngx-virtual-dnd/commit/174611cbbab90780c0bf69c596c05e807bc375f6))
- **lib:** keep the focus in an app's own scroll container after a drag ([2e9e254](https://github.com/gultyayev/ngx-virtual-dnd/commit/2e9e2547a9ecf52386ef54ac770dce6327866fcb))
- **lib:** keep the focus on an item dropped right after a key ([4cba24e](https://github.com/gultyayev/ngx-virtual-dnd/commit/4cba24e527b0001e449ae4be861885f3f124a207))
- **lib:** leave a drag the app starts in dragEnd alone ([1a80d0a](https://github.com/gultyayev/ngx-virtual-dnd/commit/1a80d0a65f8264e46c7530562bbd604e5fbf7bde))
- **lib:** leave the focus where the app puts it after a keyboard drag ([7ff9752](https://github.com/gultyayev/ngx-virtual-dnd/commit/7ff9752de1ca4647306e912ae9550d8c5d865941))
- **lib:** leave the rows of scrollToIndex to the next render ([53f0e7c](https://github.com/gultyayev/ngx-virtual-dnd/commit/53f0e7c84cb075ffe1282075743426dda544fc0e))
- **lib:** let scrollToIndex go as far as the rows it measures ([50b764e](https://github.com/gultyayev/ngx-virtual-dnd/commit/50b764e08b7b3d42768b205469ab7103e6ff862b))
- **lib:** let scrollToIndex reach the last rows of a list just shown ([6d45070](https://github.com/gultyayev/ngx-virtual-dnd/commit/6d45070d056aac9f4234b53eaf3e4f7bea0cdc6a))
- **lib:** let scrollToIndex wait for the new rows of its list ([ccb767a](https://github.com/gultyayev/ngx-virtual-dnd/commit/ccb767a73d7b0ba6e7e02ef918b28af76fd96354))
- **lib:** measure rows that are not draggable in vdnd-virtual-scroll ([caf39b1](https://github.com/gultyayev/ngx-virtual-dnd/commit/caf39b1dcf78f1556a0c8ffe5a675300d08bf3b8))
- **lib:** scroll *vdndVirtualFor rows in a shadow root with their container ([4a08d51](https://github.com/gultyayev/ngx-virtual-dnd/commit/4a08d51acbf41cfca8ac5e781c7064fec004b65c))
- **lib:** scroll at once during a drag where the CSS scrolls smoothly ([0ad8073](https://github.com/gultyayev/ngx-virtual-dnd/commit/0ad8073bed768f4fb62feac8cf6d0e763445604b))
- **lib:** scroll the page only as far as a keyboard drag's slot needs ([e4d690b](https://github.com/gultyayev/ngx-virtual-dnd/commit/e4d690b08cd3e16599373f3ad15489fb76d2ef4c))
- **lib:** scroll to a row below the slot of a tall dragged item ([13757e4](https://github.com/gultyayev/ngx-virtual-dnd/commit/13757e41343432753e9ba8b10d1df7bf5bcf8fa8))
- **lib:** scroll to an item by the heights the rows above it have ([59b1e45](https://github.com/gultyayev/ngx-virtual-dnd/commit/59b1e4571e55246f26cbe5a76161421f5d1d4af3))

### Performance

- **lib:** do nothing on a scroll within the rendered rows ([75d8e68](https://github.com/gultyayev/ngx-virtual-dnd/commit/75d8e68637c40f3949bfe65ea3df65179908f6e1))
- **lib:** make a drag session for each drag, not for each row ([657e39a](https://github.com/gultyayev/ngx-virtual-dnd/commit/657e39ae48c15e27cbd3199823c2905df7f85eee))

## [3.7.0](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.6.6...v3.7.0) (2026-12-12)

### Features

- **lib:** make droppable IDs optional and inherit them in virtual lists ([d348e06](https://github.com/gultyayev/ngx-virtual-dnd/commit/d348e06e15c8605fa0221d2dd7ac683bba188754))
- **lib:** opt into drag previews above native dialogs and popovers ([d4fd0ea](https://github.com/gultyayev/ngx-virtual-dnd/commit/d4fd0eaea394694b7f403f2cf24bfe4933a23327))
- **lib:** warn of a missing drag preview and rows not itemHeight tall ([ab15945](https://github.com/gultyayev/ngx-virtual-dnd/commit/ab159453de6ead4f0a02f7b0578dc183c84c43cb))

### Bug Fixes

- **lib:** cap a tall preview's probe in vdnd-virtual-viewport ([9994410](https://github.com/gultyayev/ngx-virtual-dnd/commit/99944104fb662777ecfae6d81a2048957a30be06))
- **lib:** clear the pending class before drag pickup ([7d055f3](https://github.com/gultyayev/ngx-virtual-dnd/commit/7d055f38885eb658ed68b1c6f7c880a61dfe7480))
- **lib:** clone a row picked up again during its drop animation ([4f5a959](https://github.com/gultyayev/ngx-virtual-dnd/commit/4f5a9590cc9821d6400f66c52d99b4bbae5cc135))
- **lib:** count a viewport placeholder above the rows in the rendered range ([cfe4a89](https://github.com/gultyayev/ngx-virtual-dnd/commit/cfe4a895a8d7926a95471fd6ea8ba8350dcd3b7f))
- **lib:** grow page-scrolled content with the placeholder of another list's item ([565f87b](https://github.com/gultyayev/ngx-virtual-dnd/commit/565f87b660bebc342474e4186f645cb3611bdcb3))
- **lib:** hit-test again when a scroll moves the lists under the pointer ([ca0f1b1](https://github.com/gultyayev/ngx-virtual-dnd/commit/ca0f1b117ea08c28cacff229e840d5525460be32))
- **lib:** ignore key auto-repeat for keyboard pick-up and drop ([55e6313](https://github.com/gultyayev/ngx-virtual-dnd/commit/55e6313145bdff241c5318a08d3d9dec0dfae491))
- **lib:** keep a drag's keys and the page's keys apart ([84d044e](https://github.com/gultyayev/ngx-virtual-dnd/commit/84d044e5e7678e9ce37babd383a832a44522c5da))
- **lib:** keep a list in a vdndScrollable apart from the list around it ([af28b4b](https://github.com/gultyayev/ngx-virtual-dnd/commit/af28b4bfca1e6b15f28864f5886166be4ee65e9d))
- **lib:** keep a plain list's source index on the dragged item ([8219de2](https://github.com/gultyayev/ngx-virtual-dnd/commit/8219de23fc727afcdebe8c26f1416776c689b59b))
- **lib:** keep a virtual list's source index on the dragged item ([2fcfe40](https://github.com/gultyayev/ngx-virtual-dnd/commit/2fcfe4065b881cbb84073ecce0fbf7755b3e8d22))
- **lib:** keep component-scoped styles in the default preview ([9e4d56c](https://github.com/gultyayev/ngx-virtual-dnd/commit/9e4d56c6cd5c712872d4cc982cf3a9211ff981b0))
- **lib:** keep offscreen rows mounted without losing inline styles ([a9917a4](https://github.com/gultyayev/ngx-virtual-dnd/commit/a9917a4917b0eda725e50b0780609d42d03bffb4))
- **lib:** keep the registration of a list that shares its ID for a while ([e1473e5](https://github.com/gultyayev/ngx-virtual-dnd/commit/e1473e588a7602e2362cf42f838c51422f8c2d52))
- **lib:** keep the rows of a list while it is hidden ([1f98843](https://github.com/gultyayev/ngx-virtual-dnd/commit/1f988431ae5c7a03a4ebe16a055a747e92603745))
- **lib:** keep vdnd-virtual-scroll rows in place below an off-screen placeholder ([401381e](https://github.com/gultyayev/ngx-virtual-dnd/commit/401381ef79eefd548b176ba78566bfae6292bc1b))
- **lib:** let a tall preview grabbed below its middle reach the end of a list ([3f54ddb](https://github.com/gultyayev/ngx-virtual-dnd/commit/3f54ddb0944d276d7ef44eae0a61a5575e9465db))
- **lib:** measure a list nested in a page-scroll row as its own ([f93ee03](https://github.com/gultyayev/ngx-virtual-dnd/commit/f93ee03d743c2bda72505d08d91c43d72b804618))
- **lib:** measure a recycled row as the row of the item it renders ([5c98611](https://github.com/gultyayev/ngx-virtual-dnd/commit/5c98611dc5aafbda8bdc0eef6fb85edf2a9b6a89))
- **lib:** move only the rows out of order in *vdndVirtualFor ([3fa7c90](https://github.com/gultyayev/ngx-virtual-dnd/commit/3fa7c904c290f08d0615a151a9f5670a821aa859))
- **lib:** place the viewport placeholder by its slot after a jump ([bb0c67d](https://github.com/gultyayev/ngx-virtual-dnd/commit/bb0c67d5fa6e76c9715d9d3bd0638f99906062e1))
- **lib:** scroll a board sideways to the target of a keyboard drag ([920b124](https://github.com/gultyayev/ngx-virtual-dnd/commit/920b12439094ac0c1cc513d31baafcc4c8d31845))
- **lib:** show the option chosen in a select in the drag preview ([e1e6f2a](https://github.com/gultyayev/ngx-virtual-dnd/commit/e1e6f2a05fa20f86f7a6a74b3b9dffffe4a70545))
- **lib:** skip ambiguous drops and warn about duplicate list IDs ([2f89d9d](https://github.com/gultyayev/ngx-virtual-dnd/commit/2f89d9d95b65a2472ba561cf77233bb5967b51ff))
- **lib:** skip an animation the browser rejects ([9ebb348](https://github.com/gultyayev/ngx-virtual-dnd/commit/9ebb348e853ea5660829a46b88208ca96fe63ae3))
- **lib:** start a drag from a row with an empty canvas ([2c7a000](https://github.com/gultyayev/ngx-virtual-dnd/commit/2c7a000950e74d052d7f84320d3755a338625a11))
- **lib:** switch lists in DOM order during keyboard drags ([fb18760](https://github.com/gultyayev/ngx-virtual-dnd/commit/fb18760bb56c9f01d462cb8cff3378f979f58788))
- **lib:** track keyboard previews on movement and during placeholder slides ([e2535c7](https://github.com/gultyayev/ngx-virtual-dnd/commit/e2535c7c03e435f300aa03f423842831bed399d4))
- **lib:** warn when applyMove can't find the dragged item ([aa4046d](https://github.com/gultyayev/ngx-virtual-dnd/commit/aa4046dc5a2cdc867120d8421fed2e5e3c79b7ef))

## [3.6.6](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.6.5...v3.6.6) (2026-11-12)

### Bug Fixes

- **lib:** cancel a pointer drag whose mouse release the page never saw ([fd08413](https://github.com/gultyayev/ngx-virtual-dnd/commit/fd0841305d2060c822ad1f3c795ee30961f68843))
- **lib:** give the cursor styles the app's CSP nonce ([41b1648](https://github.com/gultyayev/ngx-virtual-dnd/commit/41b164899de92df9e57fb2a341375c5ee57336e7))
- **lib:** measure a scroll container's height with its padding ([deda34b](https://github.com/gultyayev/ngx-virtual-dnd/commit/deda34b7b74c315e4e5a8c43fe88132dda7ff708))
- **lib:** render virtual list rows in the frame that shows them ([#180](https://github.com/gultyayev/ngx-virtual-dnd/issues/180)) ([88214fa](https://github.com/gultyayev/ngx-virtual-dnd/commit/88214faae908af8dbe2b3c941dae3ea7e90d1a5a))
- **lib:** show the cloned preview on pages that enforce Trusted Types ([0fc0a42](https://github.com/gultyayev/ngx-virtual-dnd/commit/0fc0a42f1aada95facfef27af82788df73649ae4))

### Performance

- **lib:** reconcile *vdndVirtualFor rows only when they change ([cbb9f54](https://github.com/gultyayev/ngx-virtual-dnd/commit/cbb9f543f55d9085000b44a78d50a5080abede89))

## [3.6.5](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.6.4...v3.6.5) (2026-11-03)

### Bug Fixes

- **lib:** measure where vdnd-virtual-content's rows start below a content header ([c219d6c](https://github.com/gultyayev/ngx-virtual-dnd/commit/c219d6c6d44b960d9577ab98f7119c52f3567e94))

## [3.6.4](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.6.3...v3.6.4) (2026-10-31)

### Performance

- **lib:** check only the new and changed rows when reusing pooled row views ([#172](https://github.com/gultyayev/ngx-virtual-dnd/issues/172)) ([37150e3](https://github.com/gultyayev/ngx-virtual-dnd/commit/37150e391495d097e4e4334025dee4d9376826bd))

## [3.6.3](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.6.2...v3.6.3) (2026-10-27)

### Bug Fixes

- **lib:** drop nothing into a list hidden after a keyboard drag moved into it ([#169](https://github.com/gultyayev/ngx-virtual-dnd/issues/169)) ([fbaadb7](https://github.com/gultyayev/ngx-virtual-dnd/commit/fbaadb7b72669c55aabffb6ac2754600d25b1bc7))
- **lib:** hit-test a list that moved without resizing where it is now ([#165](https://github.com/gultyayev/ngx-virtual-dnd/issues/165)) ([cd90572](https://github.com/gultyayev/ngx-virtual-dnd/commit/cd90572a8d88c65d88c9638d8eb2017659a9151d))
- **lib:** leave vdnd-placeholder out of a plain list's items ([#167](https://github.com/gultyayev/ngx-virtual-dnd/issues/167)) ([234fa9f](https://github.com/gultyayev/ngx-virtual-dnd/commit/234fa9f0bd8fe741fcf087ea0bb918e30b60db1b))
- **lib:** measure a sliding row's source index from its slot ([#162](https://github.com/gultyayev/ngx-virtual-dnd/issues/162)) ([ef2588e](https://github.com/gultyayev/ngx-virtual-dnd/commit/ef2588ef7762eecdabbc8621e5560f10a26ab632))
- **lib:** measure dynamic rows by their border box ([#166](https://github.com/gultyayev/ngx-virtual-dnd/issues/166)) ([6d3cb6c](https://github.com/gultyayev/ngx-virtual-dnd/commit/6d3cb6c6351b376aed2f8edb3a70b9aea50fccff))
- **lib:** read a list's strategy and row height live during a drag ([#164](https://github.com/gultyayev/ngx-virtual-dnd/issues/164)) ([b391b86](https://github.com/gultyayev/ngx-virtual-dnd/commit/b391b86a05785513a6a62ccd92c174e2f4f86772))
- **lib:** render the rows below a tall row that has mostly scrolled away ([#163](https://github.com/gultyayev/ngx-virtual-dnd/issues/163)) ([5f633c5](https://github.com/gultyayev/ngx-virtual-dnd/commit/5f633c5f07d9d139a4eda4768004bc90b05dce57))
- **lib:** stop a pointer drag's work when the app ends the drag ([#168](https://github.com/gultyayev/ngx-virtual-dnd/issues/168)) ([aca4196](https://github.com/gultyayev/ngx-virtual-dnd/commit/aca41960178ad324a37107c804640bed7ce29dd5))

## [3.6.2](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.6.1...v3.6.2) (2026-10-21)

### Bug Fixes

- **lib:** autoscroll lists that grow scrollable or register mid-drag ([#152](https://github.com/gultyayev/ngx-virtual-dnd/issues/152)) ([531a9c0](https://github.com/gultyayev/ngx-virtual-dnd/commit/531a9c0b97792c60129ce718a2906d9d3686d38a))
- **lib:** claim the server's rows when vdndVirtualFor hydrates ([#153](https://github.com/gultyayev/ngx-virtual-dnd/issues/153)) ([4e759b2](https://github.com/gultyayev/ngx-virtual-dnd/commit/4e759b2acb0b49e616e978901913c4e05fbdccfe))
- **lib:** clamp keyboard targets to the list's live item count ([#149](https://github.com/gultyayev/ngx-virtual-dnd/issues/149)) ([1b3f249](https://github.com/gultyayev/ngx-virtual-dnd/commit/1b3f2491df0e97b836d8c9740a17a9f4a55f7443))
- **lib:** drop a pending press once its draggable is disabled ([#148](https://github.com/gultyayev/ngx-virtual-dnd/issues/148)) ([2e18d21](https://github.com/gultyayev/ngx-virtual-dnd/commit/2e18d21b746e60d8b9a77f4117f841c442e7e106))
- **lib:** end a drag whose draggable ID changes mid-drag ([#146](https://github.com/gultyayev/ngx-virtual-dnd/issues/146)) ([d4583ed](https://github.com/gultyayev/ngx-virtual-dnd/commit/d4583edbb88fe07b3dfe9b4745365c386ac1f8f1))
- **lib:** keep drag previews out of focus and the accessibility tree ([#151](https://github.com/gultyayev/ngx-virtual-dnd/issues/151)) ([f8f4606](https://github.com/gultyayev/ngx-virtual-dnd/commit/f8f46069941d25b86fc685a8add839e4b508eafb))
- **lib:** keep the server's row order when vdnd-virtual-scroll hydrates ([#145](https://github.com/gultyayev/ngx-virtual-dnd/issues/145)) ([8a8104b](https://github.com/gultyayev/ngx-virtual-dnd/commit/8a8104b262699434fc394b0671b7447da14ba321))
- **lib:** position and measure vdndVirtualFor rows after their check ([#147](https://github.com/gultyayev/ngx-virtual-dnd/issues/147)) ([470e1fb](https://github.com/gultyayev/ngx-virtual-dnd/commit/470e1fbe3077601861dd7d3dcdbb3b9994addb0a))
- **lib:** skip visibility-hidden droppables in pointer hit-testing ([#150](https://github.com/gultyayev/ngx-virtual-dnd/issues/150)) ([7932d58](https://github.com/gultyayev/ngx-virtual-dnd/commit/7932d58f9af5e6dace1c8f2ea4087a1c04e219d5))

## [3.6.1](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.6.0...v3.6.1) (2026-10-14)

### Bug Fixes

- **lib:** re-read the scroll offset when a scroll container is shown again ([#142](https://github.com/gultyayev/ngx-virtual-dnd/issues/142)) ([a69c4f9](https://github.com/gultyayev/ngx-virtual-dnd/commit/a69c4f9e3f139f39e08d304a5872d99e3f9e4247))

## [3.6.0](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.5.0...v3.6.0) (2026-10-08)

### Features

- **lib:** add scroll insets for sticky and overlaid content ([#139](https://github.com/gultyayev/ngx-virtual-dnd/issues/139)) ([1422e87](https://github.com/gultyayev/ngx-virtual-dnd/commit/1422e87b0955f2dd523b7d91a63121b455bb9ee1))

## [3.5.0](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.4.0...v3.5.0) (2026-10-07)

### Features

- **lib:** support lists and items inside open shadow roots ([#125](https://github.com/gultyayev/ngx-virtual-dnd/issues/125)) ([73f362c](https://github.com/gultyayev/ngx-virtual-dnd/commit/73f362cd8f886189e2af1e00e0a07909f55ae6c7))

### Bug Fixes

- **lib:** compute scrollBy() and getScrollTop() from the element's live scrollTop ([#122](https://github.com/gultyayev/ngx-virtual-dnd/issues/122)) ([3622e11](https://github.com/gultyayev/ngx-virtual-dnd/commit/3622e113358ccd7356a66b456c0ec3056651331b))
- **lib:** count wrapped rows when calculating a plain list's source index ([#137](https://github.com/gultyayev/ngx-virtual-dnd/issues/137)) ([5113cdd](https://github.com/gultyayev/ngx-virtual-dnd/commit/5113cdd892c2fd521a94dc35b8a1ab39f3c23145))
- **lib:** keep a list's scroll position after a drop into it at its bottom ([#130](https://github.com/gultyayev/ngx-virtual-dnd/issues/130)) ([b7964f5](https://github.com/gultyayev/ngx-virtual-dnd/commit/b7964f573b22a7a922026a974c1f0418fcd228f0))
- **lib:** keep a mouse drag going when another button is released ([#138](https://github.com/gultyayev/ngx-virtual-dnd/issues/138)) ([fbc53c7](https://github.com/gultyayev/ngx-virtual-dnd/commit/fbc53c71cae9d9ac16019d9c2a0c652f73cc67db))
- **lib:** keep the clone root's own placement out of the drag preview ([#124](https://github.com/gultyayev/ngx-virtual-dnd/issues/124)) ([9f04d10](https://github.com/gultyayev/ngx-virtual-dnd/commit/9f04d100b27c7eebf8f4a56aa94265cba6e2b222))
- **lib:** let a pointer drag start on a button draggable or inside a control ([#127](https://github.com/gultyayev/ngx-virtual-dnd/issues/127)) ([6d468b7](https://github.com/gultyayev/ngx-virtual-dnd/commit/6d468b791b7ab2fe94b28872e6ad8bdf0fb5c4a7))
- **lib:** open the placeholder gap and scroll a vdndVirtualFor used directly in vdndScrollable ([#129](https://github.com/gultyayev/ngx-virtual-dnd/issues/129)) ([adb78fa](https://github.com/gultyayev/ngx-virtual-dnd/commit/adb78fac4187e6f3458a08e6a028e075138f70ae))
- **lib:** report the source list in dragEnd of a draggable destroyed mid-drag ([#121](https://github.com/gultyayev/ngx-virtual-dnd/issues/121)) ([7bb5b9e](https://github.com/gultyayev/ngx-virtual-dnd/commit/7bb5b9efb344a6302378233811d58047b44b3086))
- **lib:** reveal the keyboard placeholder again after it renders at a list's end ([4c7cfda](https://github.com/gultyayev/ngx-virtual-dnd/commit/4c7cfda2b5b2ab68981eba4b13dbb3cfe7b48981)), closes [#116](https://github.com/gultyayev/ngx-virtual-dnd/issues/116)
- **lib:** skip hidden droppables in keyboard cross-list navigation ([b8bf247](https://github.com/gultyayev/ngx-virtual-dnd/commit/b8bf247cb2ffbb14dd11353e5c5158c7da7aa3f7)), closes [#113](https://github.com/gultyayev/ngx-virtual-dnd/issues/113)
- **lib:** snap a constrained drop to the list edge only once the list is scrolled there ([#128](https://github.com/gultyayev/ngx-virtual-dnd/issues/128)) ([deee3aa](https://github.com/gultyayev/ngx-virtual-dnd/commit/deee3aad8c8f3c2f8af48ac9713d1013bcd7d22c))

## [3.4.0](https://github.com/gultyayev/ngx-virtual-dnd/compare/v3.3.0...v3.4.0) (2026-10-01)

### Features

- **lib:** scope the grabbing cursor to lists and items, skip it for touch drags ([#109](https://github.com/gultyayev/ngx-virtual-dnd/issues/109)) ([8c74877](https://github.com/gultyayev/ngx-virtual-dnd/commit/8c7487722d0be4e77372076f8d35efa1c1414109))

### Performance

- **lib:** run shift animations on the compositor by animating translate ([#110](https://github.com/gultyayev/ngx-virtual-dnd/issues/110)) ([4cccdcf](https://github.com/gultyayev/ngx-virtual-dnd/commit/4cccdcfb5abab89d80a87be70d8f3a66cc800867))

## [3.3.0](https://github.com/gultyayev/angular-vdnd/compare/v3.2.1...v3.3.0) (2026-09-30)

### Features

- **lib:** recycle vdnd-virtual-scroll rows with recycleRows ([#106](https://github.com/gultyayev/angular-vdnd/issues/106)) ([8fd5f33](https://github.com/gultyayev/angular-vdnd/commit/8fd5f33b6b56c3d2e8b68e703656ca6fce351148))

### Bug Fixes

- **lib:** emit drop at release instead of from a droppable effect ([#89](https://github.com/gultyayev/angular-vdnd/issues/89)) ([dd05b62](https://github.com/gultyayev/angular-vdnd/commit/dd05b6272879a8b010905bd5e434ce94a8baf9d3))

### Performance

- **lib:** cut drag-start, per-drop and per-frame work in lists and hit-testing ([#108](https://github.com/gultyayev/angular-vdnd/issues/108)) ([afe8bc4](https://github.com/gultyayev/angular-vdnd/commit/afe8bc4ea6391daf1461b976fd10d1baa896f242))
- **lib:** find droppables through a registry instead of document queries ([#88](https://github.com/gultyayev/angular-vdnd/issues/88)) ([1e613e7](https://github.com/gultyayev/angular-vdnd/commit/1e613e710e4243ba1357526bcbddce112be99a38))
- **lib:** forward sortable list outputs without template listeners ([#100](https://github.com/gultyayev/angular-vdnd/issues/100)) ([f85a49e](https://github.com/gultyayev/angular-vdnd/commit/f85a49e42f390b7973c424118925490aae0ff2f4))
- **lib:** make the draggable touchstart listener passive when a drag delay is set ([#107](https://github.com/gultyayev/angular-vdnd/issues/107)) ([858bf29](https://github.com/gultyayev/angular-vdnd/commit/858bf29014f1b357ae32c2277ee0418ce5f2c940))
- **lib:** move the drag preview in the pointer's animation frame ([#101](https://github.com/gultyayev/angular-vdnd/issues/101)) ([4e501d9](https://github.com/gultyayev/angular-vdnd/commit/4e501d93f8855d74e5fce44150044a62bd426227))
- **lib:** render only the virtual rows whose context changed ([#99](https://github.com/gultyayev/angular-vdnd/issues/99)) ([3325a36](https://github.com/gultyayev/angular-vdnd/commit/3325a3684d8bc3ac4185b39dac4ab3b642dcda25))
- **lib:** stop re-rendering every vdnd-virtual-scroll row on placeholder moves ([#105](https://github.com/gultyayev/angular-vdnd/issues/105)) ([273081a](https://github.com/gultyayev/angular-vdnd/commit/273081aeb89331f54ed749b986389c75e00fc392))
- **lib:** update HeightCache offsets only as far as a lookup needs ([#86](https://github.com/gultyayev/angular-vdnd/issues/86)) ([dbb7632](https://github.com/gultyayev/angular-vdnd/commit/dbb763282ad46fe14a6eaac9c825392a7a1897b9))

## [3.2.1](https://github.com/gultyayev/angular-vdnd/compare/v3.2.0...v3.2.1) (2026-09-27)

### Bug Fixes

- **lib:** account for contentOffset in vdnd-virtual-viewport drops ([a46d3d3](https://github.com/gultyayev/angular-vdnd/commit/a46d3d30d0ec3899e9b9fe10ca1055ef9a9d76e2))
- **lib:** allow destroying draggables and droppables before their first render ([b42c738](https://github.com/gultyayev/angular-vdnd/commit/b42c738b0a25f0786e7ad8ef9f631922a89e5dc9))
- **lib:** cancel a pending drag-delay timer when a new press starts ([909bbff](https://github.com/gultyayev/angular-vdnd/commit/909bbffd008d2f784ddc92df1376060c974191d0))
- **lib:** cancel a pointer drag when the window loses focus ([#77](https://github.com/gultyayev/angular-vdnd/issues/77)) ([19463f2](https://github.com/gultyayev/angular-vdnd/commit/19463f276034f091a2228d79fb8b8ef3424dc2b0))
- **lib:** cancel a touch drag when the system cancels the touch ([#85](https://github.com/gultyayev/angular-vdnd/issues/85)) ([9c4f2b0](https://github.com/gultyayev/angular-vdnd/commit/9c4f2b076e5575525a8f78e6a75e296aa88779e8))
- **lib:** deprecate placeholderId, which is always END_OF_LIST ([#82](https://github.com/gultyayev/angular-vdnd/issues/82)) ([84c1a8b](https://github.com/gultyayev/angular-vdnd/commit/84c1a8bb881cf3bab17d496bb945c8559cd94d5b))
- **lib:** don't let a second drag replace the one in progress ([#76](https://github.com/gultyayev/angular-vdnd/issues/76)) ([73d90cb](https://github.com/gultyayev/angular-vdnd/commit/73d90cb3aab4be72001e46665d219b7da9d53ad3))
- **lib:** end the scheduler frame when a participant stops the drag ([2a1c5b4](https://github.com/gultyayev/angular-vdnd/commit/2a1c5b4d3bd083143a06415282d85cd06037b703))
- **lib:** find the droppable and draggable parents at any depth ([#79](https://github.com/gultyayev/angular-vdnd/issues/79)) ([84501ef](https://github.com/gultyayev/angular-vdnd/commit/84501efe48fbb640afad976d92bbe51966eb27be))
- **lib:** follow the finger that started a touch drag ([#78](https://github.com/gultyayev/angular-vdnd/issues/78)) ([bc5ec2d](https://github.com/gultyayev/angular-vdnd/commit/bc5ec2de4e51c8f05533e2a23dbfd3e0161078ee))
- **lib:** keep radio buttons checked when the preview clones their row ([6b4a31f](https://github.com/gultyayev/angular-vdnd/commit/6b4a31f434e80139902e3624b64c4b8a0cb0aa0e))
- **lib:** leave keyboard-drag keys to the item being dragged ([#84](https://github.com/gultyayev/angular-vdnd/issues/84)) ([12c37c6](https://github.com/gultyayev/angular-vdnd/commit/12c37c6af3ee20a023eca067eb27c3f69dd1f226))
- **lib:** let no-drag cover the elements inside it ([#75](https://github.com/gultyayev/angular-vdnd/issues/75)) ([ac97757](https://github.com/gultyayev/angular-vdnd/commit/ac977575e28c7c67b781281c493d4e5c772405fd))
- **lib:** let Space reach form controls inside a draggable ([d786f82](https://github.com/gultyayev/angular-vdnd/commit/d786f82d0334a102356a756d48a14b9b5f3284d0))
- **lib:** make reorderItems ignore a missing source item ([6f093bd](https://github.com/gultyayev/angular-vdnd/commit/6f093bd78c173bd4a7dd19e86d3c58af17866f34))
- **lib:** read the source list untracked in moveItem ([a42f34e](https://github.com/gultyayev/angular-vdnd/commit/a42f34e7f4520db339217fc5a02f2208b41749c8))
- **lib:** render and tear down on the server without browser globals ([#81](https://github.com/gultyayev/angular-vdnd/issues/81)) ([0ef9567](https://github.com/gultyayev/angular-vdnd/commit/0ef95675f5d986e9138592dc1323fb73a0d635cf))
- **lib:** render the rows in view in vdnd-virtual-viewport with a large contentOffset ([7004826](https://github.com/gultyayev/angular-vdnd/commit/7004826df28869183fdb0642477a23aa27f3adb0))
- **lib:** start and stop measuring rows when dynamicItemHeight changes ([#80](https://github.com/gultyayev/angular-vdnd/issues/80)) ([4090360](https://github.com/gultyayev/angular-vdnd/commit/40903605082af5d7dd98e6fe53a0a379e8ad2b25))
- **lib:** store the offset the browser applied in VirtualScrollContainer.scrollTo ([ea3bc1a](https://github.com/gultyayev/angular-vdnd/commit/ea3bc1aeb07fd1868f6019e109b132e26af48d9f))

## [3.2.0](https://github.com/gultyayev/angular-vdnd/compare/v3.2.0-alpha.2...v3.2.0) (2026-09-25)

## [3.2.0-alpha.2](https://github.com/gultyayev/angular-vdnd/compare/v3.2.0-alpha.1...v3.2.0-alpha.2) (2026-09-25)

### Features

- **lib:** animate the drag preview into place on drop ([#72](https://github.com/gultyayev/angular-vdnd/issues/72)) ([57186dc](https://github.com/gultyayev/angular-vdnd/commit/57186dc07a671a75c3853bf0c850a751cd5a3979))

## [3.2.0-alpha.1](https://github.com/gultyayev/angular-vdnd/compare/v3.2.0-alpha.0...v3.2.0-alpha.1) (2026-09-24)

### Features

- **docs:** add Rspress documentation site and upgrade npm to 12 ([#69](https://github.com/gultyayev/angular-vdnd/issues/69)) ([723fab1](https://github.com/gultyayev/angular-vdnd/commit/723fab1306253688b15d11c5dac8ab2001b7cf0e))

### Bug Fixes

- **lib:** end same-list keyboard navigation at the list's last slot ([a5191de](https://github.com/gultyayev/angular-vdnd/commit/a5191de55952f14fd05dd9c434cc25d1d3208c4f))
- **lib:** keep the placeholder in view during keyboard drag autoscroll ([29c0c42](https://github.com/gultyayev/angular-vdnd/commit/29c0c426f1e9d7355455b8669418284158d82a51))
- **lib:** scroll to the drop position on each keyboard move and fix the focus fallback ([abd1760](https://github.com/gultyayev/angular-vdnd/commit/abd1760ddc3811b67f5ae1ab87430f397be687a9))

## [3.2.0-alpha.0](https://github.com/gultyayev/angular-vdnd/compare/v3.1.3...v3.2.0-alpha.0) (2026-09-24)

### Features

- **lib:** add shift animation and placeholderMove event ([#68](https://github.com/gultyayev/angular-vdnd/issues/68)) ([0d697f0](https://github.com/gultyayev/angular-vdnd/commit/0d697f0f55f54e18d9e298eea388c240389c2d03))

## [3.1.3](https://github.com/gultyayev/angular-vdnd/compare/v3.1.2...v3.1.3) (2026-07-18)

### Bug Fixes

- **demo:** remove Ionic md elevation shadow from task page headers ([e22ee19](https://github.com/gultyayev/angular-vdnd/commit/e22ee19410cc215faf57c48c49674af5e5d34373))
- **e2e:** wait for stable demo layout ([#65](https://github.com/gultyayev/angular-vdnd/issues/65)) ([74e4242](https://github.com/gultyayev/angular-vdnd/commit/74e4242da76c5d1c78ea0d1e61a39997dd994f40))
- gate perf by measuring base and head on the same runner ([#63](https://github.com/gultyayev/angular-vdnd/issues/63)) ([62d314f](https://github.com/gultyayev/angular-vdnd/commit/62d314f5c471a9269dbe6c5cc661d2695c78a3ea))
- **lib:** exclude disabled droppables from drag-time candidate sets ([#51](https://github.com/gultyayev/angular-vdnd/issues/51)) ([0efb3ec](https://github.com/gultyayev/angular-vdnd/commit/0efb3ec740c3536c1d05e7a72f2e4ddd0f4d3a7b))
- **lib:** fall through exhausted nested containers in autoscroll ([#60](https://github.com/gultyayev/angular-vdnd/issues/60)) ([38eee56](https://github.com/gultyayev/angular-vdnd/commit/38eee565d5c46e85dda1b880a8904c125653b574))
- **lib:** make autoscroll registration resilient to post-init layout changes ([#61](https://github.com/gultyayev/angular-vdnd/issues/61)) ([c71c51c](https://github.com/gultyayev/angular-vdnd/commit/c71c51c5ade6a535216149e05e37e0222bdbfbed))
- **lib:** normalize keyboard drag end index ([#45](https://github.com/gultyayev/angular-vdnd/issues/45)) ([4f54b8f](https://github.com/gultyayev/angular-vdnd/commit/4f54b8ffb85ccd331e150a8c7f19139b68f6060d))
- **lib:** preserve source index across rapid cross-list drags ([#44](https://github.com/gultyayev/angular-vdnd/issues/44)) ([6695753](https://github.com/gultyayev/angular-vdnd/commit/6695753c3691930ea1a880a58a7fe128abefa4cc))
- **lib:** refresh drag hit-test candidates on mid-drag DOM changes ([#58](https://github.com/gultyayev/angular-vdnd/issues/58)) ([b9d21d7](https://github.com/gultyayev/angular-vdnd/commit/b9d21d7bd8c8bed754627c0cb4e0ccd212e70303))
- **lib:** route keyboard cross-list count through DragIndexCalculatorService ([#59](https://github.com/gultyayev/angular-vdnd/issues/59)) ([a2bd956](https://github.com/gultyayev/angular-vdnd/commit/a2bd95678b48c04bd2447ed62a6f131a460f6b81))
- make performance regression gate reliable ([#52](https://github.com/gultyayev/angular-vdnd/issues/52)) ([061828c](https://github.com/gultyayev/angular-vdnd/commit/061828c7402e5f769fa42d92428d2f51c808bf7b))

### Performance

- **lib:** stop active droppable effect from re-snapshotting every frame ([#62](https://github.com/gultyayev/angular-vdnd/issues/62)) ([b2acd8a](https://github.com/gultyayev/angular-vdnd/commit/b2acd8a3212411151d575d976b26ef0afb40a5d4))

## [3.1.2](https://github.com/gultyayev/angular-vdnd/compare/v3.1.1...v3.1.2) (2026-07-07)

### Bug Fixes

- **lib:** refresh viewport transforms on drag exclusion changes ([2057a38](https://github.com/gultyayev/angular-vdnd/commit/2057a387398dc5b3ff02b4a3c2fff42d39e4acf9))
- **lib:** safely resolve consumer IDs in attribute lookups ([ab2ea17](https://github.com/gultyayev/angular-vdnd/commit/ab2ea17091ba7ff883c4a55518a60434c5861461))
- **lib:** sync auto-scroll registration with signal inputs ([c084a32](https://github.com/gultyayev/angular-vdnd/commit/c084a32aa458326a8a684e17270c3ab4c5bf50f9))

## [3.1.1](https://github.com/gultyayev/angular-vdnd/compare/v3.1.0...v3.1.1) (2026-06-24)

### Performance

- **lib:** drag-and-drop hot-path optimizations ([#18](https://github.com/gultyayev/angular-vdnd/issues/18)) ([7f07562](https://github.com/gultyayev/angular-vdnd/commit/7f075621c78886ae1ced105f3835b2844c11cb5b))

## [3.1.0](https://github.com/gultyayev/angular-vdnd/compare/v3.0.1...v3.1.0) (2026-06-23)

### Features

- **lib:** allow Angular 22 in peer dependency range ([40db308](https://github.com/gultyayev/angular-vdnd/commit/40db3087867e44bd0698c7940bd278e44135549f))

## [3.0.1](https://github.com/gultyayev/angular-vdnd/compare/v3.0.0...v3.0.1) (2026-03-05)

### Performance

- **lib:** cache droppable metadata during active drag ([53f9c59](https://github.com/gultyayev/angular-vdnd/commit/53f9c59fd231172cdfe120113dc7abaf320895d7))
- **lib:** optimize hot-path services for active drag ([6be81b4](https://github.com/gultyayev/angular-vdnd/commit/6be81b4ce4fbd088b9ca739b0058be182973afbc))

## [3.0.0](https://github.com/gultyayev/angular-vdnd/compare/v2.0.0...v3.0.0) (2026-02-20)

### ⚠ BREAKING CHANGES

- **lib:** dragMove, dragReadyChange, dragEnter, dragLeave,
  dragOver, visibleRangeChange, and scrollPositionChange outputs have
  been removed along with their associated event types. Use
  DragStateService signals for equivalent reactive state, and the
  vdnd-drag-pending CSS class instead of dragReadyChange.

### Features

- **lib:** remove 7 unused outputs from public API ([ff680d8](https://github.com/gultyayev/angular-vdnd/commit/ff680d82183e4e95e6b3f61cc3940d8c7962eca8))

### Bug Fixes

- **lib:** clamp constrainToContainer to scroll viewport and fix flaky E2E reorder ([2ac1bd6](https://github.com/gultyayev/angular-vdnd/commit/2ac1bd673f10435b05b7613883b87e2317d89412))

## [2.0.0](https://github.com/gultyayev/angular-vdnd/compare/v2.0.0-alpha.1...v2.0.0) (2026-02-17)

## [2.0.0-alpha.1](https://github.com/gultyayev/angular-vdnd/compare/v2.0.0-alpha.0...v2.0.0-alpha.1) (2026-02-14)

### Performance

- **lib:** split high-frequency signals from monolithic drag state ([18d642f](https://github.com/gultyayev/angular-vdnd/commit/18d642f880461f4c59d5252ab1eee1b8c0bbc506))

## [2.0.0-alpha.0](https://github.com/gultyayev/angular-vdnd/compare/v1.3.0-alpha.6...v2.0.0-alpha.0) (2026-02-13)

### ⚠ BREAKING CHANGES

- **lib:** VirtualContentComponent template restructured — virtual
  area is now wrapped in a `.vdnd-virtual-area` div. Consumers using
  `contentOffset` are unaffected (it remains as an escape hatch).
- **lib:** `totalItems` input removed from `VirtualViewportComponent`
  and `VirtualContentComponent`. The total item count is now derived
  automatically from the child `VirtualForDirective` via the shared strategy.

DX improvements:

- `*vdndVirtualFor` inherits `itemHeight`, `dynamicItemHeight`, and
  `droppableId` from parent viewport/droppable when inside one — only
  `trackBy` remains required on the directive
- `VirtualSortableListComponent.group` is now optional — inherits from
  parent `vdndGroup` directive
- `FixedHeightStrategy.setItemKeys()` now bumps `version` on count change,
  enabling strategy-derived total height
- `VirtualScrollStrategy.getItemCount()` is now a required interface method

Migration: Remove `[totalItems]` bindings from `vdnd-virtual-viewport` and
`vdnd-virtual-content`. Remove redundant `itemHeight`, `dynamicItemHeight`,
and `droppableId` from `*vdndVirtualFor` when inside a viewport component.

### Features

- **lib:** auto-measure projected header height via ContentHeaderDirective ([b94b634](https://github.com/gultyayev/angular-vdnd/commit/b94b6345f2d0f8e2da861ed72d9e7cc6e40ac73f))
- **lib:** eliminate data duplication in Pattern B consumer API ([2745934](https://github.com/gultyayev/angular-vdnd/commit/2745934ea1280f17ca7c01c622ec7409a5f789e0))

### Bug Fixes

- **lib:** unify constrained mode probe logic with capped center ([9e20230](https://github.com/gultyayev/angular-vdnd/commit/9e20230df4d1870787660579f123c0bfb6432eb5))

## [1.3.0-alpha.6](https://github.com/gultyayev/angular-vdnd/compare/v1.3.0-alpha.5...v1.3.0-alpha.6) (2026-02-13)

### Bug Fixes

- **lib:** dynamic height drift cases ([916d97e](https://github.com/gultyayev/angular-vdnd/commit/916d97eded0261ccb135daafc3b4d0b0b56cc29b))

## [1.3.0-alpha.5](https://github.com/gultyayev/angular-vdnd/compare/v1.3.0-alpha.4...v1.3.0-alpha.5) (2026-02-13)

### Bug Fixes

- **lib:** harden dynamic height strategy performance and correctness ([9caac28](https://github.com/gultyayev/angular-vdnd/commit/9caac28ecd32fe8c9d41d4cd3098bd1a59a29a08))
- **lib:** use direction-aware probing for dynamic drag index ([b6346d1](https://github.com/gultyayev/angular-vdnd/commit/b6346d1113b733dc6fd94f5cfa8e5dbf7b13152b))

## [1.3.0-alpha.4](https://github.com/gultyayev/angular-vdnd/compare/v1.3.0-alpha.3...v1.3.0-alpha.4) (2026-02-13)

### Bug Fixes

- **lib:** allow constrained dynamic drag to reach list edges ([38519b2](https://github.com/gultyayev/angular-vdnd/commit/38519b27648d1d8c8de6d0f50f2af55b5dea5da4))

## [1.3.0-alpha.3](https://github.com/gultyayev/angular-vdnd/compare/v1.3.0-alpha.2...v1.3.0-alpha.3) (2026-02-13)

### Features

- **lib:** warn of trackBy duplicates ([087f77d](https://github.com/gultyayev/angular-vdnd/commit/087f77de697854e0f7cd96431c65a4bb491f4a27))

## [1.3.0-alpha.2](https://github.com/gultyayev/angular-vdnd/compare/v1.2.3...v1.3.0-alpha.2) (2026-02-13)

### Features

- **lib:** add dynamic item height support for virtual scroll ([#15](https://github.com/gultyayev/angular-vdnd/issues/15)) ([a7479e3](https://github.com/gultyayev/angular-vdnd/commit/a7479e38671b8269b897fa56f781a7182609e150))
- **lib:** constrain drag by container ([#16](https://github.com/gultyayev/angular-vdnd/issues/16)) ([2fe954f](https://github.com/gultyayev/angular-vdnd/commit/2fe954f4b2cc3f92929bad01df679b7692243197))

### Bug Fixes

- **lib:** don't print warnings in prod mode ([d987c96](https://github.com/gultyayev/angular-vdnd/commit/d987c96bbd98c8ae0a5d94c9668d02a6e06f7792))
- **lib:** stabilize same-list dynamic placeholder index before exclusion sync ([fe6063d](https://github.com/gultyayev/angular-vdnd/commit/fe6063dc77cdc8db02e5ca814d78daf23fe4854c))

## [1.3.0-alpha.1](https://github.com/gultyayev/angular-vdnd/compare/v1.3.0-alpha.0...v1.3.0-alpha.1) (2026-02-12)

### Bug Fixes

- fix e2e ([0d9e468](https://github.com/gultyayev/angular-vdnd/commit/0d9e4684d31c27cc8daaf8f70999c8750c9ddea6))
- fix gaps ([2b352ec](https://github.com/gultyayev/angular-vdnd/commit/2b352ec982e8e9f1c8c1de08c35b393b87c8b518))
- fix height shrinkage ([d9030e5](https://github.com/gultyayev/angular-vdnd/commit/d9030e5a7fd5707f9db8a3ade90aa6293c8f9b68))

## [1.3.0-alpha.0](https://github.com/gultyayev/angular-vdnd/compare/v1.2.3...v1.3.0-alpha.0) (2026-02-11)

### Features

- **lib:** add dynamic item height support for virtual scroll ([5678c3c](https://github.com/gultyayev/angular-vdnd/commit/5678c3c3fa60b5202c77a2c1c3f8b0c08528b7ae))

### Bug Fixes

- **lib:** don't print warnings in prod mode ([d987c96](https://github.com/gultyayev/angular-vdnd/commit/d987c96bbd98c8ae0a5d94c9668d02a6e06f7792))
- **lib:** fix scroll with drag in dynamic height ([871f9b4](https://github.com/gultyayev/angular-vdnd/commit/871f9b4e99bfd7b1c40264506e38eb9517cbcfb2))

## [1.2.3](https://github.com/gultyayev/angular-vdnd/compare/v1.2.2...v1.2.3) (2026-02-06)

### Bug Fixes

- **lib:** teleport drag preview to body overlay to fix CSS transform offset ([979c443](https://github.com/gultyayev/angular-vdnd/commit/979c44372b1b6e4c93c48567ac06515b2a01409f))

## [1.2.2](https://github.com/gultyayev/angular-vdnd/compare/v1.2.1...v1.2.2) (2026-01-24)

### Performance

- **lib:** reduce drag jank and dedupe scroll bindings ([#9](https://github.com/gultyayev/angular-vdnd/issues/9)) ([52b0177](https://github.com/gultyayev/angular-vdnd/commit/52b01773113ed05db9dfc1820f2882454c7467f6))

## [1.2.1](https://github.com/gultyayev/angular-vdnd/compare/v1.2.0...v1.2.1) (2026-01-23)

### Bug Fixes

- **lib:** prevent axis-lock offset at drag start ([#7](https://github.com/gultyayev/angular-vdnd/issues/7)) ([3cf1611](https://github.com/gultyayev/angular-vdnd/commit/3cf161114912676b45414f197bc15a4c7de1e756))

### Performance

- **lib:** use transform-based positioning for drag preview ([#5](https://github.com/gultyayev/angular-vdnd/issues/5)) ([fcd8c75](https://github.com/gultyayev/angular-vdnd/commit/fcd8c758ad920a0a4e1a19acd27a90797c906d29))

## [1.2.0](https://github.com/gultyayev/angular-vdnd/compare/v1.1.2...v1.2.0) (2026-01-23)

### Features

- **demo:** add page-level scroll demo with Ionic ([#4](https://github.com/gultyayev/angular-vdnd/issues/4)) ([d1c7fb1](https://github.com/gultyayev/angular-vdnd/commit/d1c7fb18c5b6b5903b929b13e533452198d36af8))

## [1.1.2](https://github.com/gultyayev/angular-vdnd/compare/v1.1.1...v1.1.2) (2026-01-14)

### Performance

- **lib:** optimize change detection and reduce allocations during drag ([1b8a579](https://github.com/gultyayev/angular-vdnd/commit/1b8a5791aa36010c95a11fc72dcf4aed03e987d2))

## [1.1.1](https://github.com/gultyayev/angular-vdnd/compare/v1.1.0...v1.1.1) (2026-01-08)

## [1.1.0](https://github.com/gultyayev/angular-vdnd/compare/v1.0.0...v1.1.0) (2026-01-08)

### Features

- **lib:** add a11y support ([3ebccec](https://github.com/gultyayev/angular-vdnd/commit/3ebccec10d447e9840168d0a1e97a5a5039188ed))
