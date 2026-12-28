import { listAround } from './list-draggables';

describe('listAround', () => {
  let page: HTMLElement;

  const render = (html: string): void => {
    page.innerHTML = html;
  };
  const find = (id: string): Element =>
    page.querySelector(`[data-draggable-id="${id}"], [data-droppable-id="${id}"]`)!;

  beforeEach(() => {
    page = document.createElement('div');
    document.body.appendChild(page);
  });

  afterEach(() => page.remove());

  it('finds the list however deeply the item is wrapped', () => {
    render(`
      <div data-droppable-id="list">
        <section><div><div data-draggable-id="item"></div></div></section>
      </div>
    `);

    expect(listAround(find('item'))).toBe(find('list'));
  });

  it('finds the nearest of two nested lists', () => {
    render(`
      <div data-droppable-id="outer">
        <div data-droppable-id="inner"><div data-draggable-id="item"></div></div>
      </div>
    `);

    expect(listAround(find('item'))).toBe(find('inner'));
  });

  it('finds the list around an item that is a list itself', () => {
    render(`
      <div data-droppable-id="folders">
        <div data-draggable-id="folder" data-droppable-id="files"></div>
      </div>
    `);

    expect(listAround(find('folder'))).toBe(find('folders'));
  });

  it('finds the list around the shadow root an item is in', () => {
    render('<div data-droppable-id="list"><div class="card"></div></div>');
    const root = page.querySelector('.card')!.attachShadow({ mode: 'open' });
    root.innerHTML = '<div data-draggable-id="item"></div>';

    expect(listAround(root.firstElementChild!)).toBe(find('list'));
  });

  it('is null for an item in no list', () => {
    render('<div data-droppable-id="list"></div><div data-draggable-id="item"></div>');

    expect(listAround(find('item'))).toBeNull();
  });
});
