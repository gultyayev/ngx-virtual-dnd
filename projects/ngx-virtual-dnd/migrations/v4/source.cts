import * as ts from 'typescript';
import type { Edit } from './template.cjs';

/** What 4.0 exports under another name */
const RENAMED = new Map([
  ['DraggableDirective', 'VdndDraggable'],
  ['DroppableDirective', 'VdndDroppable'],
  ['DroppableGroupDirective', 'VdndGroup'],
  ['ScrollableDirective', 'VdndScrollable'],
  ['VirtualForDirective', 'VdndVirtualFor'],
  ['ContentHeaderDirective', 'VdndContentHeader'],
  ['VirtualSortableListComponent', 'VdndSortableList'],
  ['VirtualViewportComponent', 'VdndVirtualViewport'],
  ['VirtualContentComponent', 'VdndVirtualContent'],
  ['DragPreviewComponent', 'VdndDragPreview'],
  ['PlaceholderComponent', 'VdndPlaceholder'],
  ['VirtualScrollItemContext', 'VirtualForContext'],
]);

/** A string or template literal of a file, without its quotes */
export interface Literal {
  start: number;
  end: number;
}

/** A component: its class, and where its template is */
export interface Component {
  members: readonly ts.ClassElement[];
  imports: ts.Expression | undefined;
  template?: Literal;
  templateUrl?: string;
}

/** A TypeScript file of the app, and what 4.0 changes in it */
export class Source {
  readonly edits: Edit[] = [];
  readonly components: Component[] = [];
  /** What looks like a template that uses the library, such as a constant */
  readonly templates: Literal[] = [];

  readonly #file: ts.SourceFile;
  /** What the file imports from the library, by the name it has there */
  readonly #imports = new Map<string, ts.ImportSpecifier>();

  constructor(
    readonly path: string,
    text: string,
  ) {
    this.#file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    visit(this.#file, (node) => {
      if (ts.isImportSpecifier(node)) {
        const { moduleSpecifier } = node.parent.parent.parent;
        if (ts.isStringLiteral(moduleSpecifier) && moduleSpecifier.text === 'ngx-virtual-dnd') {
          this.#imports.set((node.propertyName ?? node.name).text, node);
        }
      } else if (ts.isClassLike(node)) {
        const component = readComponent(node);
        if (component) this.components.push(component);
      } else if (isLiteral(node) && /<[^>]*vdnd/.test(node.getText())) {
        this.templates.push(contentOf(node));
      }
    });
  }

  /** Use the new names of what the file imports */
  renameImports(): void {
    const locals = new Map<string, string>();
    for (const [name, specifier] of this.#imports) {
      const renamed = RENAMED.get(name);
      if (!renamed) continue;
      const isTwice = !specifier.propertyName && this.#imports.has(renamed);
      const alias = isTwice ? ` as ${name}` : '';
      this.#replace(specifier.propertyName ?? specifier.name, renamed + alias);
      if (!specifier.propertyName && !isTwice) locals.set(name, renamed);
    }
    visit(this.#file, (node) => {
      if (!ts.isIdentifier(node) || ts.isImportSpecifier(node.parent)) return;
      const renamed = locals.get(node.text);
      if (!renamed) return;
      if (ts.isShorthandPropertyAssignment(node.parent)) {
        this.#replace(node, `${node.text}: ${renamed}`);
      } else if (!isKey(node)) {
        this.#replace(node, renamed);
      }
    });
  }

  /** `droppableId` of the events of an item is `sourceDroppableId` */
  renameEventProperties(): void {
    const types = ['DragStartEvent', 'DragEndEvent'].map((name) => this.#localName(name));
    visit(this.#file, (node) => {
      if (!ts.isParameter(node) || !node.type || !types.includes(node.type.getText())) return;
      const event = node.name.getText();
      visit(node.parent, (use) => {
        if (
          ts.isPropertyAccessExpression(use) &&
          use.name.text === 'droppableId' &&
          use.expression.getText() === event
        ) {
          this.#replace(use.name, 'sourceDroppableId');
        }
      });
    });
  }

  /** The `drop` of a list is its `itemDrop`, also for code that listens to it */
  renameDropOutput(): void {
    const lists = ['DroppableDirective', 'VirtualSortableListComponent']
      .map((name) => this.#localName(name))
      .filter((name) => name !== undefined);
    const uses: ts.PropertyAccessExpression[] = [];
    visit(this.#file, (node) => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'drop') uses.push(node);
    });
    if (lists.length === 0 || uses.length === 0) return;
    const checker = checkerOf(this.#file);
    for (const { expression, name } of uses) {
      // One that the file declares is the app's own
      const isOwn = !!checker.getSymbolAtLocation(name)?.valueDeclaration;
      if (!isOwn && isInstanceOf(lists, expression, checker)) this.#replace(name, 'itemDrop');
    }
  }

  /**
   * Take the index out of the function that told the rows apart: `(index, item) => item.id`.
   * Returns whether it could: not when the function needs the index, when the class or one it extends
   * calls it, or when it is not one of the class.
   */
  dropIndex({ members }: Component, name: string): boolean {
    const member = members.find((candidate) => candidate.name?.getText() === name);
    const fn = member && ts.isPropertyDeclaration(member) ? member.initializer : member;
    if (!fn || !(ts.isArrowFunction(fn) || ts.isMethodDeclaration(fn)) || !fn.body) return false;
    const [index, item] = fn.parameters.filter((parameter) => parameter.name.getText() !== 'this');
    const isTyped = fn !== member && (member as ts.PropertyDeclaration).type !== undefined;
    const isOverride = ts.getCombinedModifierFlags(member!) & ts.ModifierFlags.Override;
    if (!item || isTyped || isOverride) return false;
    // The names of the index and of the member are the one use there may be of each
    if (count([fn], index.name.getText()) > 1 || count(members, name) > 1) return false;
    this.edits.push({ start: index.getStart(), end: item.getStart(), text: '' });
    return true;
  }

  /**
   * Import `VdndGroup` for templates that have a `vdndGroup` now, where they get the other
   * directives of the library from: the `imports` of their component, or any other array with them
   * (that of an `NgModule`, or one that components share).
   */
  importGroup(isNeededBy: (component: Component | undefined) => boolean): void {
    const directives = ['DraggableDirective', 'DroppableDirective', 'VirtualSortableListComponent']
      .map((name) => this.#imports.get(name))
      .filter((specifier) => specifier !== undefined);
    const group = this.#localName('DroppableGroupDirective');
    let next: ts.ImportSpecifier | undefined;
    visit(this.#file, (node) => {
      if (!ts.isArrayLiteralExpression(node)) return;
      if (ts.isPropertyAssignment(node.parent) && node.parent.name.getText() === 'hostDirectives') {
        return;
      }
      const names = node.elements.map((element) => element.getText());
      const directive = directives.find(({ name }) => names.includes(name.text));
      const component = this.components.find(({ imports }) => imports === node);
      if (!directive || (group && names.includes(group)) || !isNeededBy(component)) return;
      this.#append(node.elements.at(-1)!, group ? (RENAMED.get(group) ?? group) : 'VdndGroup');
      if (!group) next = directive;
    });
    if (next) this.#append(next, 'VdndGroup');
  }

  #localName(name: string): string | undefined {
    return this.#imports.get(name)?.name.text;
  }

  /** Add an element to a list, after its last one */
  #append({ end }: ts.Node, text: string): void {
    this.edits.push({ start: end, end, text: `, ${text}` });
  }

  #replace(node: ts.Node, text: string): void {
    this.edits.push({ start: node.getStart(), end: node.end, text });
  }
}

/** Whether a file has a call to a function in an array of `providers`, the only ones of an object */
export function isProvided(text: string, name: string): boolean {
  let isFound = false;
  visit(ts.createSourceFile('', text, ts.ScriptTarget.Latest, true), (node) => {
    if (!ts.isCallExpression(node) || node.expression.getText() !== name) return;
    const providers = node.parent.parent;
    isFound ||=
      ts.isPropertyAssignment(providers) &&
      providers.parent.properties.filter((property) => property.name?.getText() === 'providers')
        .length === 1;
  });
  return isFound;
}

function readComponent(node: ts.ClassLikeDeclaration): Component | undefined {
  const metadata = (ts.getDecorators(node) ?? [])
    .map(({ expression }) => expression)
    .filter(ts.isCallExpression)
    .find(({ expression }) => expression.getText() === 'Component')?.arguments[0];
  if (!metadata || !ts.isObjectLiteralExpression(metadata)) return undefined;
  const valueOf = (name: string): ts.Expression | undefined =>
    metadata.properties.filter(ts.isPropertyAssignment).find((p) => p.name.getText() === name)
      ?.initializer;
  const template = valueOf('template');
  const templateUrl = valueOf('templateUrl');
  return {
    members: node.members,
    imports: valueOf('imports'),
    ...(template && isLiteral(template) && { template: contentOf(template) }),
    ...(templateUrl && ts.isStringLiteralLike(templateUrl) && { templateUrl: templateUrl.text }),
  };
}

/** Finds where the names in a file are declared, by the scopes in it. It reads no other file. */
function checkerOf(file: ts.SourceFile): ts.TypeChecker {
  const options = { noLib: true, noResolve: true, types: [] };
  const getSourceFile = (path: string) => (path === file.fileName ? file : undefined);
  const host = { ...ts.createCompilerHost(options), getSourceFile };
  return ts.createProgram([file.fileName], options, host).getTypeChecker();
}

/** Whether an expression is an instance of one of these classes, as far as its file tells */
function isInstanceOf(
  classes: string[],
  expression: ts.Expression,
  checker: ts.TypeChecker,
): boolean {
  const isNamed = (nodes: readonly ts.Node[] = []) =>
    classes.some((name) => count(nodes, name) > 0);
  const seen = new Set<ts.Node>();
  let node: ts.Node | undefined = expression;
  while (node && !seen.has(node)) {
    seen.add(node);
    if (ts.isCallExpression(node)) {
      // `viewChild(DroppableDirective)`, `viewChild<DroppableDirective>('list')`
      if (isNamed(node.arguments) || isNamed(node.typeArguments)) return true;
      node = node.expression;
    } else if (ts.isPropertyAccessExpression(node) || ts.isIdentifier(node)) {
      const name: ts.Node = ts.isIdentifier(node) ? node : node.name;
      const declaration = checker.getSymbolAtLocation(name)?.valueDeclaration as
        ts.VariableDeclaration | undefined;
      if (declaration?.type && isNamed([declaration.type])) return true;
      node = declaration?.initializer;
    } else {
      // `this.list()!`
      node = ts.isNonNullExpression(node) ? node.expression : undefined;
    }
  }
  return false;
}

/** Whether a name is that of a member of an object or a class, not of what the file imports */
function isKey(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isObjectLiteralElement(parent) ||
      ts.isClassElement(parent) ||
      ts.isTypeElement(parent)) &&
    parent.name === node
  );
}

function isLiteral(node: ts.Node): boolean {
  return ts.isStringLiteralLike(node) || ts.isTemplateExpression(node);
}

function contentOf(literal: ts.Node): Literal {
  return { start: literal.getStart() + 1, end: literal.end - 1 };
}

function visit(node: ts.Node, visitor: (node: ts.Node) => void): void {
  visitor(node);
  ts.forEachChild(node, (child) => visit(child, visitor));
}

/** How often a name is used in these nodes */
function count(nodes: readonly ts.Node[], name: string): number {
  let uses = 0;
  for (const scope of nodes) {
    visit(scope, (node) => {
      if (ts.isIdentifier(node) && node.text === name) uses++;
    });
  }
  return uses;
}
