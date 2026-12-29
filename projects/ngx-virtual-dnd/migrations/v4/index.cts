import {
  callRule,
  type DirEntry,
  type Rule,
  type SchematicContext,
  type Tree,
} from '@angular-devkit/schematics';
import { addRootProvider, readWorkspace } from '@schematics/angular/utility';
import { dirname, join } from 'node:path/posix';
import { type Component, isProvided, Source } from './source.cjs';
import { type Edit, readTemplate, type TemplateChanges } from './template.cjs';

const GUIDE = 'https://gultyayev.github.io/ngx-virtual-dnd/guide/more/upgrade-to-4';

const PROVIDER = 'provideVdndRecycleRows';

/** A `*vdndVirtualFor` of 3.x, which required `trackBy` */
const VIRTUAL_FOR_3 =
  /\*vdndVirtualFor\s*=\s*\\?(["'])(?:(?!\1)[^])*?\btrackBy\b\s*:?\s*[\w$]|vdndVirtualForTrackBy/;

/** What the app has to change itself */
const ITEM_ID_FN =
  '`itemIdFn` gets the item only and returns its ID, a string. Change the function given to it here.';
const REGROUPED =
  'The group of the list around this one counts for it too now. Give it the `vdndGroup` it had.';
const UNREAD = 'This template could not be read. Look in it for what 4.0 changes.';

/**
 * Rename in the app what 4.0 renames, and keep the rows of its lists as they were: those of
 * `*vdndVirtualFor` recycled, those of `<vdnd-sortable-list>` new.
 */
export default function migrate(): Rule {
  return async (tree, context) => {
    const recyclingApps = await provideRecycling(tree, context);
    const edits = new Map<string, Edit[]>();
    const change = (path: string, changes: Edit[]) =>
      edits.set(path, [...(edits.get(path) ?? []), ...changes]);
    const notes = new Set<string>();
    const note = (path: string, offset: number, text: string) => {
      const line = read(tree, path).slice(0, offset).split('\n').length;
      notes.add(`${path.slice(1)}:${line}: ${text}`);
    };

    const templates = new Map<string, TemplateChanges | undefined>();
    const readTemplateOf = (source: Source, { template, templateUrl }: Component) => {
      const path = templateUrl ? join(dirname(source.path), templateUrl) : source.path;
      if ((!template && !templateUrl) || !tree.exists(path)) return undefined;
      const key = `${path}:${template?.start ?? 0}`;
      const text = read(tree, path);
      if (templates.has(key) || !text.includes('vdnd')) return templates.get(key);
      const changes = readTemplate(text, path, template);
      templates.set(key, changes);
      if (changes) {
        const isRecycling = recyclingApps.some((folder) => path.startsWith(folder));
        change(path, changes.edits);
        if (!isRecycling) change(path, changes.recycle);
        if (recyclingApps.length > 0) change(path, changes.noRecycle);
        for (const start of changes.regrouped) note(path, start, REGROUPED);
      }
      return changes;
    };

    const sources: Source[] = [];
    const withGroup = new Set<Component | undefined>();
    for (const path of filesIn(tree.root, '.ts')) {
      const text = read(tree, path);
      if (!/vdnd|ngx-virtual-dnd|@Component\b/.test(text)) continue;
      const source = new Source(path, text);
      source.renameImports();
      source.renameEventProperties();
      source.renameDropOutput();
      for (const component of source.components) {
        const changes = readTemplateOf(source, component);
        if (!changes) continue;
        // An array of directives that is in no component can be for the templates of any
        if (changes.hasGroup) withGroup.add(component).add(undefined);
        for (const { member, isShared, start } of changes.itemIdFns) {
          if (!member || isShared || !source.dropIndex(component, member)) {
            note(changes.path, start, ITEM_ID_FN);
          }
        }
      }
      for (const { start } of source.templates) {
        if (!templates.get(`${path}:${start}`)) note(path, start, UNREAD);
      }
      // Most files of an app have nothing to change, and take a lot of memory
      if (source.edits.length > 0) sources.push(source);
    }
    for (const path of filesIn(tree.root, '.html')) {
      if (read(tree, path).includes('vdnd') && !templates.get(`${path}:0`)) note(path, 0, UNREAD);
    }
    for (const source of sources) {
      source.importGroup((component) => withGroup.has(component));
      change(source.path, source.edits);
    }

    for (const [path, changes] of edits) {
      if (changes.length > 0) tree.overwrite(path, applyEdits(read(tree, path), changes));
    }
    for (const text of [...notes].sort()) context.logger.warn(text);
    context.logger.info(`4.0 also changes how some things behave. See ${GUIDE}`);
  };
}

function applyEdits(text: string, edits: Edit[]): string {
  let result = '';
  let end = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
    // The same edit again, found in another scope around it
    if (edit.start < end) continue;
    result += text.slice(end, edit.start) + edit.text;
    end = edit.end;
  }
  return result + text.slice(end);
}

/**
 * Turn recycling on in the apps that have a `*vdndVirtualFor` of 3.x. Returns the folders of those it
 * could be turned on for: the lists of the others, and of libraries, turn it on themselves.
 */
async function provideRecycling(tree: Tree, context: SchematicContext): Promise<string[]> {
  const roots: string[] = [];
  const { projects } = await readWorkspace(tree);
  for (const [name, { root, sourceRoot }] of projects) {
    const folder = join('/', sourceRoot ?? join(root, 'src'), '/');
    const files = [
      ...filesIn(tree.getDir(folder), '.ts'),
      ...filesIn(tree.getDir(folder), '.html'),
    ];
    if (!files.some((path) => VIRTUAL_FOR_3.test(read(tree, path)))) continue;
    const provider = addRootProvider(
      name,
      ({ code, external }) => code`${external(PROVIDER, 'ngx-virtual-dnd')}(true)`,
    );
    const branch = tree.branch();
    await new Promise<void>((resolve) => {
      callRule(provider, branch, context).subscribe({ complete: resolve, error: () => resolve() });
    });
    // In a library, and without an array of providers, it fails, adds nothing or a second `providers`
    const isAdded = branch.actions.some(({ path }) => {
      const text = read(branch, path);
      return text !== read(tree, path) && isProvided(text, PROVIDER);
    });
    if (isAdded) {
      tree.merge(branch);
      roots.push(folder);
    }
  }
  return roots;
}

/** The files of the app with an extension, below a folder */
function* filesIn(folder: DirEntry, extension: string): Generator<string> {
  for (const file of folder.subfiles) {
    if (file.endsWith(extension) && !file.endsWith('.d.ts')) yield join(folder.path, file);
  }
  for (const name of folder.subdirs) {
    if (name !== 'node_modules' && name !== 'dist' && !name.startsWith('.')) {
      yield* filesIn(folder.dir(name), extension);
    }
  }
}

function read(tree: Tree, path: string): string {
  return tree.read(path)!.toString();
}
