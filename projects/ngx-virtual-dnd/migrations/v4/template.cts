import {
  ASTWithSource,
  BindingType,
  ImplicitReceiver,
  ParsedEventType,
  parseTemplate,
  PropertyRead,
  ThisReceiver,
  type TmplAstBoundAttribute,
  type TmplAstBoundEvent,
  type TmplAstElement,
  TmplAstRecursiveVisitor,
  type TmplAstTemplate,
  type TmplAstTextAttribute,
  tmplAstVisitAll,
} from '@angular/compiler';

/** A piece of a file to replace, by offset */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

/** What 4.0 changes in a template. The offsets are those of the file it is in. */
export interface TemplateChanges {
  path: string;
  edits: Edit[];
  /** The functions that its `*vdndVirtualFor` lists tell their rows apart by */
  itemIdFns: ItemIdFn[];
  /** Whether an element of it has `vdndGroup` now */
  hasGroup: boolean;
  /** Where the lists are that a `vdndGroup` closer than the one they had counts for now */
  regrouped: number[];
  /** Turns recycling on for each `*vdndVirtualFor`, as it was in 3.x */
  recycle: Edit[];
  /** Turns it off for each sortable list that leaves it to its default, as it was in 3.x */
  noRecycle: Edit[];
}

export interface ItemIdFn {
  /** The member of the component that it is, if it is one */
  member: string | null;
  /** Whether the template uses that member for something else too, such as a `@for` */
  isShared: boolean;
  /** Where it is given to the list */
  start: number;
}

type Attribute = TmplAstTextAttribute | TmplAstBoundAttribute | TmplAstBoundEvent;

/** What is around an element in its template */
interface Scope {
  /** Whether a list is, or a template that a list renders */
  inList: boolean;
  /** The `vdndGroup` that counts for it in 3.x */
  group?: Attribute;
  /** Whether a closer one counts in 4.0, which was for the element it is on only in 3.x */
  isRegrouped: boolean;
}

/**
 * Find what 4.0 changes in a template file, or in the part of a file where an inline one is.
 * Undefined for one that can't be read.
 */
export function readTemplate(
  source: string,
  path: string,
  { start, end } = { start: 0, end: source.length },
): TemplateChanges | undefined {
  const { nodes, errors } = parseTemplate(source, path, {
    // Escapes, such as `\n`, are those of a string in TypeScript
    escapedString: path.endsWith('.ts'),
    range: { startPos: start, startLine: 0, startCol: 0, endPos: end },
  });
  if (errors) return undefined;
  const quote = source[start - 1] === '"' ? "'" : '"';
  const lists = new SortableListReader();
  tmplAstVisitAll(lists, nodes);
  // Where the name of a template is used, not declared (`#item`, `let-item`) or that of an input
  const uses = source.slice(start, end).match(/(?<![-#.\w$])[\w$]+(?![\w$\]])/g) ?? [];
  const itemTemplates = lists.itemTemplates.filter(
    (name) => count(uses, name) === count(lists.itemTemplates, name),
  );
  const reader = new TemplateReader(path, source, quote, itemTemplates);
  tmplAstVisitAll(reader, nodes);
  const names = source.slice(start, end).match(/[\w$]+/g) ?? [];
  for (const fn of reader.itemIdFns) {
    const members = reader.itemIdFns.map(({ member }) => member);
    fn.isShared = count(names, fn.member) > count(members, fn.member);
  }
  return reader;
}

/** Finds the templates that sortable lists show their items with, by name */
class SortableListReader extends TmplAstRecursiveVisitor {
  readonly itemTemplates: string[] = [];

  override visitElement(element: TmplAstElement): void {
    const input = element.inputs.find(({ name }) => name === 'itemTemplate');
    const name = element.name === 'vdnd-sortable-list' && input && memberOf(input.value);
    if (name) this.itemTemplates.push(name);
    super.visitElement(element);
  }
}

/**
 * The compiler gives offsets inside the value of an attribute as it reads it, without escapes, HTML
 * entities and the `\r` of Windows. So what is in a value is found in the source instead.
 */
class TemplateReader extends TmplAstRecursiveVisitor implements TemplateChanges {
  readonly edits: Edit[] = [];
  readonly itemIdFns: ItemIdFn[] = [];
  readonly regrouped: number[] = [];
  readonly recycle: Edit[] = [];
  readonly noRecycle: Edit[] = [];
  hasGroup = false;

  #scope: Scope = { inList: false, isRegrouped: false };
  /** The groups that lists take from around them, those of the lists in the element visited now */
  #taken: Scope['group'][] = [];

  constructor(
    readonly path: string,
    readonly source: string,
    /** The one for what is added: the other quote may be the end of the string it is in */
    readonly quote: string,
    /** The templates that sortable lists show, and nothing else: what is in them is in a list */
    readonly itemTemplates: string[],
  ) {
    super();
  }

  override visitElement(element: TmplAstElement): void {
    const attributes = attributesOf(element);
    const isSortableList = element.name === 'vdnd-sortable-list';
    const isList = isSortableList || has(attributes, 'vdndDroppable');
    if (isList) this.#rename(attributes, 'drop', 'itemDrop');
    if (isSortableList) this.#readSortableList(element, attributes);
    if (has(attributes, 'vdndDraggable')) this.#readEvents(attributes);

    const taken = this.#taken;
    this.#taken = [];
    const listGroup = isSortableList ? 'group' : 'vdndDroppableGroup';
    const scope = this.#readGroup(element, attributes, isList ? listGroup : undefined);
    this.#visitIn(scope, () => super.visitElement(element));

    // An item has the group of the list it is in. Only one that is in none needs its own, as may one
    // whose list is not in this template: not one with a list in it that would take it.
    const { inList, group } = this.#scope;
    if (inList || isList || scope.group !== group || this.#taken.includes(group)) {
      this.#remove(attributes, 'vdndDraggableGroup');
    } else {
      this.#renameToGroup(attributes, 'vdndDraggableGroup');
    }
    this.#taken.push(...taken);
  }

  override visitTemplate(template: TmplAstTemplate): void {
    // A structural directive (`*vdndVirtualFor`) has its inputs in the `templateAttrs`. The element
    // it is on is a child, which comes with its own attributes.
    const isExplicit = template.templateAttrs.length === 0;
    const attributes = isExplicit ? attributesOf(template) : template.templateAttrs;
    const isVirtualFor = has(attributes, 'vdndVirtualForOf');
    if (isVirtualFor) this.#readVirtualFor(attributes, isExplicit);
    const isItem = template.references.some(({ name }) => this.itemTemplates.includes(name));
    const inList = this.#scope.inList || isVirtualFor || isItem;
    this.#visitIn({ ...this.#scope, inList }, () => super.visitTemplate(template));
  }

  #visitIn(scope: Scope, visit: () => void): void {
    const outer = this.#scope;
    this.#scope = scope;
    visit();
    this.#scope = outer;
  }

  /**
   * Name the group of a list with `vdndGroup`. That is also for the lists in it now, so those that
   * have none get the one they had from around it. `name` is the input for the group, if the element
   * is a list. Returns the scope of what is in the element.
   */
  #readGroup(element: TmplAstElement, attributes: Attribute[], name: string | undefined): Scope {
    const { inList, group, isRegrouped } = this.#scope;
    const own = attributes.find((attribute) => attribute.name === name);
    const shared = attributes.find((attribute) => attribute.name === 'vdndGroup');
    const scope = { inList: inList || !!name, group: shared ?? group, isRegrouped: false };
    if (own) {
      this.#remove(attributes, 'vdndGroup');
      this.#renameToGroup(attributes, own.name);
      return { ...scope, isRegrouped: this.#valueOf(own) !== this.#valueOf(scope.group) };
    }
    if (shared) return scope;
    if (!name) return this.#scope;
    this.#taken.push(group);
    if (isRegrouped && group) {
      const { start, end } = group.sourceSpan;
      this.edits.push(this.#insert(element, this.source.slice(start.offset, end.offset)));
    } else if (isRegrouped) {
      this.regrouped.push(element.startSourceSpan.start.offset);
    }
    return scope;
  }

  #readSortableList(element: TmplAstElement, attributes: Attribute[]): void {
    this.#rename(attributes, 'containerHeight', 'style.height.px');
    this.#remove(attributes, 'trackByFn');
    if (!has(attributes, 'recycleRows')) {
      const { quote } = this;
      this.noRecycle.push(this.#insert(element, `[recycleRows]=${quote}false${quote}`));
    }
  }

  #readEvents(attributes: Attribute[]): void {
    for (const { name, sourceSpan } of attributes) {
      if (name !== 'dragStart' && name !== 'dragEnd') continue;
      const { start, end } = sourceSpan;
      const handler = this.source.slice(start.offset, end.offset);
      for (const { index, 0: property } of handler.matchAll(/(?<=\$event\??\.)droppableId\b/g)) {
        const at = start.offset + index;
        this.edits.push({ start: at, end: at + property.length, text: 'sourceDroppableId' });
      }
    }
  }

  #readVirtualFor(attributes: Attribute[], isExplicit: boolean): void {
    const trackBy = attributes.find(({ name }) => name === 'vdndVirtualForTrackBy');
    if (!trackBy || !('value' in trackBy)) return;
    let start = trackBy.keySpan!.start.offset;
    if (isExplicit) {
      this.#rename(attributes, trackBy.name, 'vdndVirtualForItemIdFn');
      const { end } = trackBy.sourceSpan;
      const text = ` [vdndVirtualForRecycleRows]=${this.quote}true${this.quote}`;
      this.recycle.push({ start: end.offset, end: end.offset, text });
    } else {
      // `*vdndVirtualFor="let item of items(); trackBy: id"`: what follows its name, up to the last `;`
      const from = attributes[0].keySpan!.end.offset;
      const [value] = /^\s*=\s*(\\?["'])[^]*?(?=[\s;]*\1)/.exec(this.source.slice(from))!;
      start = from + value.search(/(?<=[^.\w$]|\\[nrt])trackBy\b/);
      this.edits.push({ start, end: start + 'trackBy'.length, text: 'itemIdFn' });
      const end = from + value.length;
      this.recycle.push({ start: end, end, text: '; recycleRows: true' });
    }
    this.itemIdFns.push({ member: memberOf(trackBy.value), isShared: false, start });
  }

  #renameToGroup(attributes: Attribute[], name: string): void {
    this.#rename(attributes, name, 'vdndGroup');
    this.hasGroup ||= has(attributes, name);
  }

  /** What is written for the value of an attribute */
  #valueOf(attribute: Attribute | undefined): string | undefined {
    if (!attribute) return undefined;
    return this.source.slice(attribute.keySpan!.end.offset, attribute.sourceSpan.end.offset);
  }

  /** Add an attribute to an element, before the ones it has */
  #insert({ name, startSourceSpan }: TmplAstElement, attribute: string): Edit {
    const start = startSourceSpan.start.offset + `<${name}`.length;
    const space = /^\s+/.exec(this.source.slice(start))?.[0] ?? ' ';
    return { start, end: start, text: space + attribute };
  }

  #rename(attributes: Attribute[], from: string, to: string): void {
    for (const { name, keySpan } of attributes) {
      if (name === from) {
        this.edits.push({ start: keySpan!.start.offset, end: keySpan!.end.offset, text: to });
      }
    }
  }

  /** Remove an attribute, with the space before it */
  #remove(attributes: Attribute[], from: string): void {
    for (const { name, sourceSpan } of attributes) {
      if (name === from) {
        const start = this.source.slice(0, sourceSpan.start.offset).trimEnd().length;
        this.edits.push({ start, end: sourceSpan.end.offset, text: '' });
      }
    }
  }
}

/**
 * The attributes of a node, without the bindings to its classes, styles and animations, and without
 * the listeners for events of the window or the document
 */
function attributesOf(node: TmplAstElement | TmplAstTemplate): Attribute[] {
  return [
    ...node.attributes,
    ...node.inputs.filter(({ type }) => type === BindingType.Property),
    ...node.outputs.filter(({ type, target }) => type === ParsedEventType.Regular && !target),
  ];
}

function has(attributes: Attribute[], name: string): boolean {
  return attributes.some((attribute) => attribute.name === name);
}

function count(names: readonly (string | null)[], name: string | null): number {
  return names.filter((candidate) => candidate === name).length;
}

/** The member of the component that an expression reads, as `trackById` does */
function memberOf(value: unknown): string | null {
  const ast = value instanceof ASTWithSource ? value.ast : value;
  return ast instanceof PropertyRead &&
    (ast.receiver instanceof ImplicitReceiver || ast.receiver instanceof ThisReceiver)
    ? ast.name
    : null;
}
