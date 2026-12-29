import { findDragHandle, isFromNestedControl } from './interactive-elements';

describe('isFromNestedControl', () => {
  let draggable: HTMLElement;

  beforeEach(() => {
    draggable = document.createElement('div');
    document.body.append(draggable);
  });

  afterEach(() => document.body.replaceChildren());

  /** Attach an open shadow root with `html` to `element`: a web component that renders it */
  function render(element: Element, html: string): ShadowRoot {
    const root = element.attachShadow({ mode: 'open' });
    root.innerHTML = html;
    return root;
  }

  /** The answer for a press on `target`, asked in a listener on the draggable */
  function ask(target: Element, handleSelector?: string): boolean {
    const answers: boolean[] = [];
    draggable.addEventListener(
      'mousedown',
      (event) => {
        const handle = findDragHandle(event.target as Element, draggable, handleSelector);
        answers.push(isFromNestedControl(event, draggable, handle));
      },
      { once: true },
    );
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
    expect(answers.length).toBe(1);
    return answers[0];
  }

  describe('what counts as a control', () => {
    it.each([
      '<button><i></i></button>',
      '<input>',
      '<textarea></textarea>',
      '<select></select>',
      '<details><summary><i></i></summary></details>',
      '<p contenteditable><i></i></p>',
      '<span role="button"><i></i></span>',
      '<span role="checkbox"><i></i></span>',
      '<span role="combobox"><i></i></span>',
      '<span role="radio"><i></i></span>',
      '<span role="searchbox"><i></i></span>',
      '<span role="slider"><i></i></span>',
      '<span role="spinbutton"><i></i></span>',
      '<span role="switch"><i></i></span>',
      '<span role="switch checkbox"><i></i></span>',
      '<span role="textbox"><i></i></span>',
    ])('%s', (html) => {
      draggable.innerHTML = html;

      expect(ask(draggable.querySelector('i') ?? draggable.firstElementChild!)).toBe(true);
    });

    it.each([
      '<i></i>',
      '<a href="#"><i></i></a>',
      '<label><i></i><input type="checkbox"></label>',
      '<p contenteditable="false"><i></i></p>',
      '<span role="link"><i></i></span>',
      '<span role="option"><i></i></span>',
      '<span role="tab"><i></i></span>',
      '<span role="menuitem"><i></i></span>',
    ])('not %s', (html) => {
      draggable.innerHTML = html;

      expect(ask(draggable.querySelector('i')!)).toBe(false);
    });

    it('not a draggable with a role, in a list inside the item', () => {
      draggable.innerHTML = '<div data-draggable-id="card" role="button"><i></i></div>';

      expect(ask(draggable.querySelector('i')!)).toBe(false);
    });
  });

  describe('in web components', () => {
    it('counts a control in one, however deep', () => {
      draggable.innerHTML = '<div></div>';
      const outer = render(draggable.firstElementChild!, '<div></div>');
      const inner = render(outer.firstElementChild!, '<input>');

      expect(ask(inner.querySelector('input')!)).toBe(true);
    });

    it('counts a button that one renders around its content', () => {
      draggable.innerHTML = '<div><i></i></div>';
      render(draggable.firstElementChild!, '<button><slot></slot></button>');

      expect(ask(draggable.querySelector('i')!)).toBe(true);
    });

    it('counts none around the content of a component that has a control elsewhere', () => {
      draggable.innerHTML = '<div><i></i></div>';
      render(draggable.firstElementChild!, '<input><p><slot></slot></p>');

      expect(ask(draggable.querySelector('i')!)).toBe(false);
    });

    it('counts a control next to a draggable in the shadow DOM of a component around both', () => {
      const root = render(document.body.appendChild(document.createElement('div')), '');
      root.append(draggable);
      draggable.innerHTML = '<button></button><i></i>';

      expect(ask(draggable.querySelector('button')!)).toBe(true);
      expect(ask(draggable.querySelector('i')!)).toBe(false);
    });
  });

  describe('the draggable itself', () => {
    it.each(['<button><i></i></button>', '<div role="button"><i></i></div>'])(
      'does not count: %s',
      (html) => {
        document.body.innerHTML = html;
        draggable = document.body.firstElementChild as HTMLElement;

        expect(ask(draggable.querySelector('i')!)).toBe(false);
      },
    );

    it('does not count with the button it renders around its content', () => {
      draggable.innerHTML = '<i></i>';
      render(draggable, '<button><slot></slot></button>');

      expect(ask(draggable.querySelector('i')!)).toBe(false);
    });

    it.each(['<input>', '<select></select>', '<p contenteditable></p>'])(
      'counts with a field it renders: %s',
      (html) => {
        const field = render(draggable, html).firstElementChild!;

        expect(ask(field)).toBe(true);
        expect(ask(draggable)).toBe(false);
      },
    );

    it('counts with a field in a component it renders', () => {
      const root = render(draggable, '<div></div>');
      const field = render(root.firstElementChild!, '<input>').firstElementChild!;

      expect(ask(field)).toBe(true);
    });

    it('does not count with a component it renders', () => {
      const root = render(draggable, '<div></div>');
      const button = render(root.firstElementChild!, '<button></button>').firstElementChild!;

      expect(ask(button)).toBe(false);
    });

    it('leaves a control in its content to the control, when it renders a button around that', () => {
      draggable.innerHTML = '<input>';
      render(draggable, '<button><slot></slot></button>');

      expect(ask(draggable.querySelector('input')!)).toBe(true);
    });

    it('is no part of an editor around it', () => {
      const editor = document.body.appendChild(document.createElement('div'));
      editor.contentEditable = 'true';
      editor.append(draggable);
      draggable.innerHTML = '<i></i>';

      expect(ask(draggable.querySelector('i')!)).toBe(false);
    });
  });

  describe('the drag handle', () => {
    it.each([
      '<button class="handle"><i></i></button>',
      '<b class="handle" role="button"><i></i></b>',
    ])('does not count: %s', (html) => {
      draggable.innerHTML = html;

      expect(ask(draggable.querySelector('i')!, '.handle')).toBe(false);
    });

    it('does not count with the button it renders', () => {
      draggable.innerHTML = '<div class="handle"><i></i></div>';
      const root = render(draggable.firstElementChild!, '<button><slot></slot></button>');

      expect(ask(root.querySelector('button')!, '.handle')).toBe(false);
      expect(ask(draggable.querySelector('i')!, '.handle')).toBe(false);
    });

    it('does not count in the shadow DOM of a component around the draggable', () => {
      const root = render(document.body.appendChild(document.createElement('div')), '');
      root.append(draggable);
      draggable.innerHTML = '<button class="handle"></button>';

      expect(ask(draggable.querySelector('button')!, '.handle')).toBe(false);
    });

    it.each([
      '<button><i class="handle"></i></button>',
      '<p role="button"><i class="handle"></i></p>',
      '<details><summary><i class="handle"></i></summary></details>',
    ])('has the press in a control around it: %s', (html) => {
      draggable.innerHTML = html;

      expect(ask(draggable.querySelector('i')!, '.handle')).toBe(false);
      expect(ask(draggable.querySelector('button, p, summary')!, '.handle')).toBe(true);
    });

    it('leaves a control in its content to the control', () => {
      draggable.innerHTML = '<header class="handle"><input><div></div></header>';
      const root = render(draggable.querySelector('.handle > div')!, '<button></button>');

      expect(ask(draggable.querySelector('input')!, '.handle')).toBe(true);
      expect(ask(root.querySelector('button')!, '.handle')).toBe(true);
    });
  });
});
