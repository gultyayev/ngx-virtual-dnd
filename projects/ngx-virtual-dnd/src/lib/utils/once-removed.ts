import { shadowRootsAround } from './composed-dom';

/**
 * Call `callback` once none of `nodes` (siblings) is in the page any more: now, or when the last of
 * them is taken out. A destroyed view can still have its nodes in the page: a leave animation shows
 * them until it ends, and a hot reload takes them out right after.
 */
export function onceRemoved(nodes: readonly Node[], callback: () => void): void {
  const inPage = (): Node | undefined => nodes.find((node) => node.isConnected);
  const node = inPage();
  if (!node) {
    callback();
    return;
  }
  const observer = new MutationObserver(() => {
    if (inPage()) return;
    observer.disconnect();
    callback();
  });
  // An observer of the page sees nothing of the shadow roots in it
  for (const root of [node.ownerDocument!, ...shadowRootsAround(node)]) {
    observer.observe(root, { childList: true, subtree: true });
  }
}
