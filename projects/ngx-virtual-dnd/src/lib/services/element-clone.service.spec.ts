import { TestBed } from '@angular/core/testing';
import { ElementCloneService } from './element-clone.service';

describe('ElementCloneService', () => {
  let service: ElementCloneService;
  let styleSheet: HTMLStyleElement;
  let attached: HTMLElement[];

  /**
   * Styles come from a stylesheet, not inline `style`: cloneNode() copies inline styles
   * by itself, so only stylesheet rules prove the computed styles were copied onto the clone.
   */
  const addStyles = (css: string): void => {
    styleSheet.textContent = css;
  };

  const attach = (el: HTMLElement): HTMLElement => {
    document.body.appendChild(el);
    attached.push(el);
    return el;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ElementCloneService);
    styleSheet = document.createElement('style');
    document.head.appendChild(styleSheet);
    attached = [];
  });

  afterEach(() => {
    styleSheet.remove();
    attached.forEach((el) => el.remove());
    jest.restoreAllMocks();
  });

  /**
   * Stand in for the engine's computed styles (jsdom computes no shorthand), recording the
   * properties read. Properties missing from `values` read as ''.
   */
  const fakeComputedStyles = (values: Record<string, string>): string[] => {
    const reads: string[] = [];
    jest.spyOn(window, 'getComputedStyle').mockImplementation(
      () =>
        ({
          getPropertyValue: (property: string) => {
            reads.push(property);
            return values[property] ?? '';
          },
        }) as unknown as CSSStyleDeclaration,
    );
    return reads;
  };

  describe('cloneElement', () => {
    it('should clone element structure', () => {
      const source = document.createElement('div');
      source.innerHTML = '<span>Hello</span><span>World</span>';

      const clone = service.cloneElement(source);

      expect(clone.children.length).toBe(2);
      expect(clone.textContent).toBe('HelloWorld');
    });

    it('should copy computed background color from stylesheet rules', () => {
      addStyles('.card { background-color: rgb(255, 0, 0); }');
      const source = attach(document.createElement('div'));
      source.className = 'card';

      const clone = service.cloneElement(source);

      expect(clone.style.backgroundColor).toBe('rgb(255, 0, 0)');
    });

    it('should copy computed font styles from stylesheet rules', () => {
      addStyles('.card { font-size: 16px; font-weight: bold; }');
      const source = attach(document.createElement('div'));
      source.className = 'card';

      const clone = service.cloneElement(source);

      expect(clone.style.fontSize).toBe('16px');
      expect(clone.style.fontWeight).toBe('bold');
    });

    it('should copy a shorthand the engine serializes without reading its longhands', () => {
      const reads = fakeComputedStyles({
        background: 'rgb(10, 20, 30)',
        'background-color': 'rgb(10, 20, 30)',
        font: 'italic 600 15px / 21px Georgia, serif',
        'font-family': 'Georgia, serif',
      });
      const source = attach(document.createElement('div'));

      const clone = service.cloneElement(source);

      expect(clone.style.getPropertyValue('background')).toBe('rgb(10, 20, 30)');
      // The shorthand carries more than the longhands a fallback copies, such as font-style
      expect(clone.style.fontStyle).toBe('italic');
      expect(clone.style.lineHeight).toBe('21px');
      for (const longhand of ['background-color', 'background-image', 'font-family', 'font-size']) {
        expect(reads).not.toContain(longhand);
      }
    });

    it("should copy a shorthand's longhands when the engine does not serialize it", () => {
      // e.g. `font` with `font-variant-ligatures: none`, which the shorthand can't express
      fakeComputedStyles({
        'font-family': 'Arial',
        'font-size': '13px',
        'font-weight': '700',
        'line-height': '20px',
      });
      const source = attach(document.createElement('div'));

      const clone = service.cloneElement(source);

      expect(clone.style.fontFamily).toBe('Arial');
      expect(clone.style.fontSize).toBe('13px');
      expect(clone.style.fontWeight).toBe('700');
      expect(clone.style.lineHeight).toBe('20px');
    });

    it("should copy a shorthand's longhands when the clone rejects the shorthand's value", () => {
      // jsdom can't parse this serialization of `background`, as an engine might fail its own
      fakeComputedStyles({
        background: 'rgb(10, 20, 30) none repeat scroll 0% 0%',
        'background-color': 'rgb(10, 20, 30)',
      });
      const source = attach(document.createElement('div'));

      const clone = service.cloneElement(source);

      expect(clone.style.backgroundColor).toBe('rgb(10, 20, 30)');
    });

    it("should copy a rejected shorthand's longhands when the source sets one inline", () => {
      fakeComputedStyles({
        background: 'rgb(10, 20, 30) none repeat scroll 0% 0%',
        'background-color': 'rgb(10, 20, 30)',
        'background-image': 'url("card.png")',
      });
      // cloneNode() copies the inline background-color: it must not pass for the shorthand's
      const source = attach(document.createElement('div'));
      source.style.backgroundColor = 'rgb(10, 20, 30)';

      const clone = service.cloneElement(source);

      expect(clone.style.backgroundImage).toBe('url("card.png")');
      expect(clone.style.backgroundColor).toBe('rgb(10, 20, 30)');
    });

    it('should disable animations and transitions on clone', () => {
      const source = attach(document.createElement('div'));
      source.style.transition = 'all 0.3s ease';
      source.style.animation = 'fade 1s';

      const clone = service.cloneElement(source);

      expect(clone.style.animation).toBe('none');
      expect(clone.style.transition).toBe('none');
    });

    it('should remove draggable attributes from the root and its descendants', () => {
      const source = document.createElement('div');
      source.setAttribute('vdndDraggable', 'item-1');
      source.setAttribute('data-draggable-id', 'item-1');
      source.setAttribute('data-droppable-id', 'list-1');
      source.innerHTML = '<div data-draggable-id="nested" data-droppable-id="nested-list"></div>';

      const clone = service.cloneElement(source);

      expect(clone.hasAttribute('vdndDraggable')).toBe(false);
      expect(clone.hasAttribute('data-draggable-id')).toBe(false);
      expect(clone.hasAttribute('data-droppable-id')).toBe(false);
      expect(clone.querySelector('[data-draggable-id], [data-droppable-id]')).toBeNull();
    });

    it('should take clicks and focus from interactive elements', () => {
      const source = document.createElement('div');
      source.innerHTML = `
        <button>Click me</button>
        <input type="text" />
        <a href="#">Link</a>
      `;

      const clone = service.cloneElement(source);

      const button = clone.querySelector('button') as HTMLButtonElement;
      const input = clone.querySelector('input') as HTMLInputElement;
      const link = clone.querySelector('a') as HTMLAnchorElement;

      expect(button.style.pointerEvents).toBe('none');
      expect(button.getAttribute('tabindex')).toBe('-1');
      expect(button.getAttribute('aria-hidden')).toBe('true');
      // Enabled, as in the item: `disabled` would give it the item's `:disabled` look
      expect(button.hasAttribute('disabled')).toBe(false);

      expect(input.style.pointerEvents).toBe('none');
      expect(link.style.pointerEvents).toBe('none');
    });

    it('should take a focusable root out of the tab order and the accessibility tree', () => {
      const source = document.createElement('div');
      source.setAttribute('tabindex', '0');
      source.setAttribute('role', 'listitem');

      const clone = service.cloneElement(source);

      expect(clone.getAttribute('tabindex')).toBe('-1');
      expect(clone.getAttribute('aria-hidden')).toBe('true');
      expect(clone.hasAttribute('inert')).toBe(true);
    });

    it('should treat an interactive root like an interactive descendant', () => {
      const source = document.createElement('button');
      source.setAttribute('onclick', 'alert(1)');

      const clone = service.cloneElement(source);

      expect(clone.style.pointerEvents).toBe('none');
      expect(clone.getAttribute('tabindex')).toBe('-1');
      expect(clone.hasAttribute('inert')).toBe(true);
      expect(clone.hasAttribute('disabled')).toBe(false);
      expect(clone.hasAttribute('onclick')).toBe(false);
    });

    it("should show the item's controls as the item does, not in their disabled style", () => {
      // The row component's own rule, which now reaches the clone (see the scoping test)
      addStyles(
        'button[_ngcontent-abc-c1]:disabled .icon[_ngcontent-abc-c1] { visibility: hidden; }',
      );
      const source = attach(document.createElement('div'));
      source.innerHTML =
        '<button type="button" _ngcontent-abc-c1><span class="icon" _ngcontent-abc-c1>x</span></button>';

      const clone = attach(service.cloneElement(source));

      expect(getComputedStyle(clone.querySelector('.icon') as HTMLElement).visibility).toBe(
        getComputedStyle(source.querySelector('.icon') as HTMLElement).visibility,
      );
    });

    // A control joins the form its `form` attribute names wherever it is: a submit would send
    // the clone's values along with the item's
    it("should keep the clone's controls out of the item's form", () => {
      const source = document.createElement('div');
      source.innerHTML =
        '<input name="title" form="edit-form" /><button type="submit" form="edit-form">Save</button>';

      const clone = service.cloneElement(source);

      expect(clone.querySelector('[form]')).toBeNull();
    });

    it('should take focusable descendants out of the tab order', () => {
      const source = document.createElement('div');
      source.innerHTML = '<div class="cell" tabindex="0"></div>';

      const clone = service.cloneElement(source);

      expect(clone.querySelector('.cell')!.getAttribute('tabindex')).toBe('-1');
    });

    // Duplicate ids in the document are a known limitation: the clone keeps them, so rules that
    // style the row through an id (`#task .title`) keep styling the preview
    it('should keep the ids of the root and its descendants', () => {
      const source = document.createElement('div');
      source.id = 'task-1';
      source.innerHTML =
        '<label id="task-1-title">Title</label>' +
        '<svg><defs><linearGradient id="fill"></linearGradient></defs>' +
        '<rect fill="url(#fill)"></rect></svg>';

      const clone = service.cloneElement(source);

      expect(clone.id).toBe('task-1');
      expect(clone.querySelector('label')!.id).toBe('task-1-title');
      expect(clone.querySelector('linearGradient')!.id).toBe('fill');
      expect(clone.querySelector('rect')!.getAttribute('fill')).toBe('url(#fill)');
    });

    describe('a select', () => {
      const selectOf = (labels: string[]): HTMLSelectElement => {
        const select = document.createElement('select');
        for (const label of labels) {
          select.add(new Option(label));
        }
        return select;
      };

      it('should show the option chosen in it', () => {
        const source = attach(document.createElement('div'));
        const select = source.appendChild(selectOf(['Open', 'Doing', 'Done']));
        select.selectedIndex = 2;

        const clone = service.cloneElement(source);

        expect(clone.querySelector('select')?.selectedIndex).toBe(2);
        expect(select.selectedIndex).toBe(2);
      });

      it('should show the options chosen in a multiple select', () => {
        const source = attach(document.createElement('div'));
        const select = source.appendChild(selectOf(['Open', 'Doing', 'Done']));
        select.multiple = true;
        select.options[0].selected = true;
        select.options[2].selected = true;

        const clone = service.cloneElement(source);

        const options = Array.from(clone.querySelector('select')?.options ?? []);
        expect(options.map((option) => option.selected)).toEqual([true, false, true]);
      });

      it('should show the option chosen in a root that is a select', () => {
        const select = attach(selectOf(['Open', 'Doing', 'Done'])) as HTMLSelectElement;
        select.selectedIndex = 1;

        const clone = service.cloneElement(select) as HTMLSelectElement;

        expect(clone.selectedIndex).toBe(1);
      });
    });

    it('should keep cloned radio buttons out of the source radio group', () => {
      const source = attach(document.createElement('div'));
      source.innerHTML =
        '<input type="radio" name="priority" value="low">' +
        '<input type="radio" name="priority" value="high" checked>';

      const clone = attach(service.cloneElement(source));
      // Browsers apply the radio group rule as soon as the checked clone is connected, which
      // unchecks the source's radio. jsdom only applies it when checkedness is set, so set it.
      clone.querySelectorAll('input')[1].checked = true;

      const sourceRadios = source.querySelectorAll('input');
      expect(sourceRadios[1].checked).toBe(true);
      expect(sourceRadios[0].checked).toBe(false);
    });

    it('should recursively copy styles to child elements', () => {
      addStyles('.card .label { color: rgb(0, 0, 255); }');
      const source = attach(document.createElement('div'));
      source.className = 'card';
      source.innerHTML = '<span class="label">Label</span>';

      const clone = service.cloneElement(source);
      const clonedChild = clone.querySelector('span') as HTMLSpanElement;

      expect(clonedChild.style.color).toBe('rgb(0, 0, 255)');
    });

    it("should keep Angular's style scoping attributes, so component styles style the clone", () => {
      // Emulated encapsulation scopes a component's rules with these attributes: `_nghost-*`
      // for its host, `_ngcontent-*` for the elements of its template.
      addStyles(
        '[_nghost-abc-c1] { cursor: grab; } .cell[_ngcontent-abc-c1] { white-space: nowrap; }',
      );
      const source = attach(document.createElement('div'));
      source.setAttribute('_nghost-abc-c1', '');
      source.innerHTML = '<span class="cell" _ngcontent-abc-c1>Title</span>';

      const clone = attach(service.cloneElement(source));

      expect(getComputedStyle(clone).cursor).toBe('grab');
      expect(getComputedStyle(clone.querySelector('.cell') as HTMLElement).whiteSpace).toBe(
        'nowrap',
      );
    });

    it("should remove Angular's binding reflections", () => {
      const source = document.createElement('div');
      source.setAttribute('ng-reflect-value', 'test');

      const clone = service.cloneElement(source);

      expect(clone.hasAttribute('ng-reflect-value')).toBe(false);
    });

    it('should remove vdnd-draggable-dragging class', () => {
      const source = document.createElement('div');
      source.classList.add('item', 'vdnd-draggable-dragging', 'vdnd-draggable-disabled');

      const clone = service.cloneElement(source);

      expect(clone.classList.contains('item')).toBe(true);
      expect(clone.classList.contains('vdnd-draggable-dragging')).toBe(false);
      expect(clone.classList.contains('vdnd-draggable-disabled')).toBe(false);
    });

    describe("the root's placement", () => {
      // The preview box is the row's border box (getBoundingClientRect()), so whatever placed
      // the row on the page would offset its clone inside that box.

      it('should not carry the margins of the root, while a child keeps its own', () => {
        addStyles(
          '.card { margin: 6px 20px; height: 38px; border: 2px solid; }' +
            '.card .label { margin: 4px 8px; }',
        );
        const source = attach(document.createElement('div'));
        source.className = 'card';
        source.innerHTML = '<span class="label">Label</span>';

        const clone = service.cloneElement(source);

        expect(clone.style.marginTop).toBe('0px');
        expect(clone.style.marginRight).toBe('0px');
        expect(clone.style.marginBottom).toBe('0px');
        expect(clone.style.marginLeft).toBe('0px');
        expect((clone.querySelector('.label') as HTMLElement).style.margin).toBe('4px 8px');
      });

      it('should not carry the inline position and offsets of the root, while a child keeps its own', () => {
        // A standalone *vdndVirtualFor row is placed this way
        const source = attach(document.createElement('div'));
        source.style.position = 'absolute';
        source.style.top = '1200px';
        source.style.left = '10px';
        source.style.right = '0px';
        source.innerHTML = '<span style="position: absolute; top: 5px; left: 3px">Badge</span>';

        const clone = service.cloneElement(source);

        expect(clone.style.position).toBe('relative');
        expect(clone.style.top).toBe('auto');
        expect(clone.style.left).toBe('auto');
        expect(clone.style.right).toBe('auto');
        expect(clone.style.bottom).toBe('auto');
        const badge = clone.querySelector('span') as HTMLElement;
        expect(badge.style.position).toBe('absolute');
        expect(badge.style.top).toBe('5px');
        expect(badge.style.left).toBe('3px');
      });

      it('should neutralize a position and offsets the root gets from a stylesheet', () => {
        // The clone keeps the row's classes, so their rules still apply to it
        addStyles('.row { position: fixed; top: 300px; left: 40px; }');
        const source = attach(document.createElement('div'));
        source.className = 'row';

        const clone = service.cloneElement(source);

        expect(clone.style.position).toBe('relative');
        expect(clone.style.top).toBe('auto');
        expect(clone.style.left).toBe('auto');
      });

      it('should keep a relatively positioned root a containing block', () => {
        addStyles('.row { position: relative; }');
        const source = attach(document.createElement('div'));
        source.className = 'row';

        const clone = attach(service.cloneElement(source));

        // Left to the class rule, which the clone keeps
        expect(clone.style.position).toBe('');
        expect(window.getComputedStyle(clone).position).toBe('relative');
      });

      it("should drop the translation of the root's transform but keep its rotation and scale", () => {
        fakeComputedStyles({ transform: 'matrix(0.96, 0.28, -0.28, 0.96, 12, 30)' });
        const source = attach(document.createElement('div'));

        const clone = service.cloneElement(source);

        expect(clone.style.transform).toBe('matrix(0.96, 0.28, -0.28, 0.96, 0, 0)');
      });

      it("should drop the translation of the root's 3D transform", () => {
        fakeComputedStyles({
          transform: 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 120, 4, 1)',
        });
        const source = attach(document.createElement('div'));

        const clone = service.cloneElement(source);

        expect(clone.style.transform).toBe(
          'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)',
        );
      });

      it("should keep a child's translation", () => {
        addStyles('.card .label { transform: translateX(4px); }');
        const source = attach(document.createElement('div'));
        source.className = 'card';
        source.innerHTML = '<span class="label">Label</span>';

        const clone = service.cloneElement(source);

        expect((clone.querySelector('.label') as HTMLElement).style.transform).toBe(
          'translateX(4px)',
        );
      });
    });

    it('should handle elements with no children', () => {
      addStyles('.chip { padding: 10px; }');
      const source = attach(document.createElement('span'));
      source.className = 'chip';
      source.textContent = 'Simple text';

      const clone = service.cloneElement(source);

      expect(clone.textContent).toBe('Simple text');
      expect(clone.style.padding).toBe('10px');
    });
  });

  describe('special elements handling', () => {
    describe('canvas', () => {
      let drawImage: jest.Mock;

      beforeEach(() => {
        // jsdom has no canvas: stand in for a 2D context. Like browsers, drawImage throws
        // InvalidStateError for a source canvas with no pixels.
        drawImage = jest.fn((source: HTMLCanvasElement) => {
          if (source.width === 0 || source.height === 0) {
            throw new DOMException(
              'The image argument is a canvas element with a width or height of 0.',
              'InvalidStateError',
            );
          }
        });
        jest
          .spyOn(HTMLCanvasElement.prototype, 'getContext')
          .mockImplementation(() => ({ drawImage }) as unknown as CanvasRenderingContext2D);
      });

      it("should copy a canvas's pixels into the clone", () => {
        const source = document.createElement('div');
        const canvas = document.createElement('canvas');
        canvas.width = 30;
        canvas.height = 20;
        source.appendChild(canvas);

        const clonedCanvas = service.cloneElement(source).querySelector('canvas');

        expect(drawImage).toHaveBeenCalledWith(canvas, 0, 0);
        expect(clonedCanvas?.width).toBe(30);
        expect(clonedCanvas?.height).toBe(20);
      });

      // A chart not drawn yet, or sized by a hidden parent, has no pixels to copy
      it.each([
        [0, 20],
        [30, 0],
      ])('should clone a row with a %ix%i canvas', (width, height) => {
        const source = document.createElement('div');
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        source.appendChild(canvas);

        const clone = service.cloneElement(source);

        expect(clone.querySelector('canvas')).not.toBeNull();
      });

      it("should leave a canvas blank when the browser won't copy it", () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        drawImage.mockImplementation(() => {
          throw new DOMException('The canvas has been transferred.', 'InvalidStateError');
        });
        const source = document.createElement('div');
        const canvas = document.createElement('canvas');
        canvas.width = 30;
        canvas.height = 20;
        source.appendChild(canvas);

        const clone = service.cloneElement(source);

        expect(clone.querySelector('canvas')).not.toBeNull();
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('Could not copy a canvas'),
          expect.any(DOMException),
        );
      });
    });

    it('should replace video elements with poster image', () => {
      const source = document.createElement('div');
      const video = document.createElement('video');
      video.poster = 'https://example.com/poster.jpg';
      source.appendChild(video);

      const clone = service.cloneElement(source);
      const img = clone.querySelector('img') as HTMLImageElement;

      expect(clone.querySelector('video')).toBeNull();
      expect(img).not.toBeNull();
      expect(img.src).toBe('https://example.com/poster.jpg');
    });

    it('should replace video without poster with an empty placeholder', () => {
      const source = document.createElement('div');
      const video = document.createElement('video');
      source.appendChild(video);

      const clone = service.cloneElement(source);

      expect(clone.querySelector('video')).toBeNull();
      expect(clone.querySelector('img')).toBeNull();
      expect(clone.children.length).toBe(1);
      expect((clone.children[0] as HTMLElement).tagName).toBe('DIV');
    });

    it('should replace iframes with a placeholder of the same size', () => {
      const source = attach(document.createElement('div'));
      const iframe = document.createElement('iframe');
      iframe.style.width = '300px';
      iframe.style.height = '200px';
      source.appendChild(iframe);

      const clone = service.cloneElement(source);

      expect(clone.querySelector('iframe')).toBeNull();
      const placeholder = clone.children[0] as HTMLElement;
      expect(placeholder.tagName).toBe('DIV');
      expect(placeholder.style.width).toBe('300px');
      expect(placeholder.style.height).toBe('200px');
    });
  });
});
