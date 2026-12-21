import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';
import { SaxesParser } from 'saxes';
import { lightVariant } from './light_variants.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

// Source regexes that are wrong upstream. IntelliJ hides these bugs with file-type icons, which aren't ported.
export const PATTERN_FIXES = {
  // `(-kit)` is missing `?`, so plain `.svelte` files never match.
  [String.raw`.*\.svelte(-kit)(\.[cm]?[jt]s)?`]: String.raw`.*\.svelte(-kit)?(\.[cm]?[jt]s)?$`,
};

// Source regexes OpenIDEA's pattern checker refuses are matched by the plugin's code instead (path icons, API 1.8).
// That code uses Rust's regex crate, which has no lookaround: these are equivalent rewrites.
export const PATH_RULE_FIXES = {
  // Any `renovate`, `renovaterc` or `renovate[rc].json` name ending, except the plain name `renovate`.
  [String.raw`(?!^renovate$)(\.|^)renovate(rc)?(\.json)?$`]: String.raw`(.*\.|\.?)renovate(rc|rc\.json|\.json)|.*\.renovate`,
};
// Extra file name globs for path rules whose extension can't be read off the pattern.
const PATH_RULE_GLOBS = {
  [String.raw`(.*\.|\.?)renovate(rc|rc\.json|\.json)|.*\.renovate`]: ['*renovaterc', '*.renovate'],
  [String.raw`^cordova([^.]*\.|-(\d\.)+)[cm]?[jt]s$`]: ['cordova*'],
};

// IntelliJ resource folders Atom Material replaces icons from, in lookup order (see its icon_patchers.xml).
const UI_SOURCES = ['icons/expui/', 'glyphs/expui/', 'files/expui/', 'icons/', 'glyphs/', 'files/'];

// OpenIDEA icons not replaced: `check` is drawn on the accent-coloured checkbox, where a fixed-colour mark disappears.
const UI_EXCLUDED = new Set(['check']);

// Attributes OpenIDEA keeps on the root <svg>; it inlines only the body, inside its own <svg fill="none">.
const ROOT_ONLY = /^(xmlns(:\w+)?|width|height|viewBox|version|id|x|y|xml:space|class|preserveAspectRatio|data-[\w-]+)$/;
// IntelliJ's grey for monochrome icons; OpenIDEA recolours icons drawn only in it to match the theme.
const DEFAULT_FILL = '#6C707E';

// Atom Material's icon packs (`iconPack` in icon_associations.xml) become theme groups, on by default as in
// AtomSettingsConfig. `path` packs also have folder rules the plugin's code matches (rules/path-icons.json).
export const ICON_PACKS = {
  TESTS: { id: 'tests', name: 'Test files', icon: 'testjs', path: true },
  NEST: { id: 'nest', name: 'NestJS', icon: 'nest' },
  NEXTJS: { id: 'nextjs', name: 'Next.js', icon: 'nextjs' },
  RAILS: { id: 'rails', name: 'Rails', icon: 'rails' },
  REDUX: { id: 'redux', name: 'Redux', icon: 'redux-store', path: true },
  NGRX: { id: 'ngrx', name: 'NgRx', icon: 'ngrx-state', path: true },
  RECOIL: { id: 'recoil', name: 'Recoil', icon: 'recoil', path: true },
  // Owned by choices below: they compete for the same files, so the user picks one.
  ANGULAR2: { id: 'angular', name: 'Angular', icon: 'angular2' },
  ANGULAR: { id: 'angularjs', name: 'AngularJS', icon: 'angularjs' },
  CSS: { id: 'css-alt', name: 'CSS, alternative', icon: 'css2' },
};

// OpenIDEA folder roles whose folders also get Atom Material's named folder icons (`roleFolderNames`).
// Listed: the roles the theme overrides, so a role folder with no named icon keeps an Atom role icon, and roles
// whose folders nearly always have a named icon (`resources`, `.github`). Gradle and Maven projects and modules,
// named after the project, keep their IDE icons.
const NAMED_ROLES = new Set(['folder-test-resources', 'folder-github']);
const FOLDER_ROLES = [
  'folder-source', 'folder-test', 'folder-resources', 'folder-test-resources', 'folder-generated-source',
  'folder-generated-test', 'folder-excluded', 'folder-compiled', 'folder-javadoc', 'folder-library', 'folder-github',
  'package', 'module', 'gradle-project', 'gradle-module', 'maven-project', 'maven-module',
];

// Atom Material's tree arrow styles (its "Arrows Style" setting), from assets/icons/ui. Default keeps the IDE chevrons.
const ARROW_STYLES = [
  ['material', 'Material', 'arrow-material'],
  ['darcula', 'Darcula', 'arrow-triangle'],
  ['plus-minus', 'Plus-Minus', 'arrow-plusminus'],
  ['arrows', 'Arrows', 'arrow-arrow'],
];

// Colours for the generic folder. Atom Material draws it in the accent colour (`data-themed`), the default here too.
const FOLDER_COLORS = [
  ['blue-grey', 'Blue grey', '#90A4AE'],
  ['blue', 'Blue', '#42A5F5'],
  ['teal', 'Teal', '#26A69A'],
  ['green', 'Green', '#66BB6A'],
  ['amber', 'Amber', '#FFCA28'],
  ['orange', 'Orange', '#FF7043'],
  ['red', 'Red', '#EF5350'],
  ['purple', 'Purple', '#AB47BC'],
];

// A file rule's icon pack, as a theme group id ('' outside any pack).
const packOf = rule => (rule.iconPack ? ICON_PACKS[rule.iconPack]?.id ?? '' : '');

// OpenIDEA rejects these profile/spacing/rendering attributes; geometry and colours stay intact.
// Paint set on the root <svg> (or left to SVG's default black) would be lost, so it moves to a wrapping <g>.
export function cleanSvg(data) {
  const svg = Buffer.from(data).toString('utf8')
    .replace(/\s+baseProfile="[^"]*"/g, '')
    .replaceAll(' word-spacing="0"', '')
    .replaceAll(' image-rendering="optimizeQuality"', '');
  const open = /<svg\b[^>]*>/.exec(svg);
  const close = svg.lastIndexOf('</svg>');
  if (!open || close < open.index) return svg;
  const kept = [];
  const moved = [];
  for (const [, name, value] of open[0].matchAll(/\s([\w:-]+)\s*=\s*"([^"]*)"/g)) {
    (ROOT_ONLY.test(name) ? kept : moved).push(`${name}="${value}"`);
  }
  if (!/\bfill\s*[=:]/.test(svg)) moved.push(`fill="${DEFAULT_FILL}"`);
  const body = svg.slice(open.index + open[0].length, close);
  const inner = moved.length ? `<g ${moved.join(' ')}>${body}</g>` : body;
  return `${svg.slice(0, open.index)}<svg ${kept.join(' ')}>${inner}</svg>${svg.slice(close + 6)}`;
}

// Accepts the plugin's distribution zip or its main jar (with common.jar next to it).
function loadArchives(input) {
  const svgOrXml = entry => /\.(svg|xml)$/.test(entry.name);
  const bytes = readFileSync(input);
  if (input.toLowerCase().endsWith('.zip')) {
    const jars = unzipSync(bytes, { filter: entry => /\/lib\/(a-file-icon-idea-[^/]+|common)\.jar$/.test(entry.name) });
    const find = re => Object.keys(jars).find(name => re.test(name));
    const main = find(/a-file-icon-idea-[^/]+\.jar$/);
    const common = find(/\/common\.jar$/);
    assert.ok(main && common, 'zip must contain lib/a-file-icon-idea-*.jar and lib/common.jar');
    return { main: unzipSync(jars[main], { filter: svgOrXml }), common: unzipSync(jars[common], { filter: svgOrXml }) };
  }
  const commonJar = resolve(dirname(input), 'common.jar');
  assert.ok(existsSync(commonJar), `${commonJar} not found; pass the plugin zip instead`);
  return { main: unzipSync(bytes, { filter: svgOrXml }), common: unzipSync(readFileSync(commonJar), { filter: svgOrXml }) };
}

// Replacements for OpenIDEA's built-in icons: `overrides` maps an OpenIDEA icon name to an Atom Material SVG
// at the same JetBrains path. OpenIDEA's own icons (`openidea/…`) have no Atom counterpart.
function uiOverrides(common, definitions, skipped) {
  const { icons } = JSON.parse(readFileSync(resolve(root, 'tools/openidea-ui-icons.json')));
  const overrides = Object.create(null);
  for (const [name, path] of Object.entries(icons)) {
    if (path.startsWith('openidea/') || UI_EXCLUDED.has(name)) continue;
    const source = UI_SOURCES.map(prefix => prefix + path).find(candidate => common[`${candidate}.svg`]);
    if (!source) continue;
    const iconId = `ui__${source.replaceAll('/', '.')}`.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
    assert.match(iconId, /^[a-z0-9][a-z0-9._-]{0,63}$/);
    if (!Object.hasOwn(definitions, iconId)) {
      const variants = {};
      for (const [variant, suffix] of [['light', '.svg'], ['dark', '_dark.svg']]) {
        const data = common[source + suffix];
        if (!data) continue;
        if (data.length > 64 * 1024) {
          skipped.push(source + suffix);
          continue;
        }
        const destination = `icons/ui/${source}${suffix}`;
        mkdirSync(dirname(resolve(root, destination)), { recursive: true });
        writeFileSync(resolve(root, destination), cleanSvg(data));
        variants[variant] = destination;
      }
      if (!variants.light) continue;
      definitions[iconId] = variants.dark ? variants : variants.light;
    }
    overrides[name] = iconId;
  }
  return overrides;
}

export function literalExtensions(pattern) {
  const match = /^\.\*\\\.(?:\(([A-Za-z0-9|]+)\)|([A-Za-z0-9]+))\$?$/.exec(pattern);
  return match ? (match[1] || match[2]).split('|') : [];
}

export function associationRules(xml) {
  const rules = [];
  const parser = new SaxesParser();
  parser.on('doctype', () => { throw new Error('XML document types are not supported'); });
  parser.on('error', error => { throw error; });
  parser.on('opentag', tag => {
    if (tag.attributes.icon) rules.push({ ...tag.attributes });
  });
  parser.write(xml).close();
  return rules.sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0));
}

// Expands a small regex (literals, `[ab]`, `(a|b)`, `?`, escapes) into every string it matches; null if it can't.
export function expandRegex(source) {
  let i = 0;
  const alternatives = () => {
    const out = [];
    for (;;) {
      let seq = [''];
      while (i < source.length && source[i] !== '|' && source[i] !== ')') {
        let atom;
        const c = source[i++];
        if (c === '(') {
          if (source.startsWith('?:', i)) i += 2;
          atom = alternatives();
          if (!atom || source[i++] !== ')') return null;
        } else if (c === '[') {
          const end = source.indexOf(']', i);
          if (end < 0) return null;
          atom = [...source.slice(i, end)];
          if (atom.some(ch => !/[A-Za-z0-9]/.test(ch))) return null;
          i = end + 1;
        } else if (c === '\\') {
          const next = source[i++];
          if (!/[.\-]/.test(next)) return null;
          atom = [next];
        } else if (/[A-Za-z0-9_-]/.test(c)) atom = [c];
        else return null;
        if (source[i] === '?') {
          i++;
          atom = ['', ...atom];
        }
        seq = seq.flatMap(prefix => atom.map(part => prefix + part));
        if (seq.length > 256) return null;
      }
      out.push(...seq);
      if (source[i] !== '|') return out;
      i++;
    }
  };
  const result = alternatives();
  return result && i === source.length ? [...new Set(result)] : null;
}

// File extensions a rule can end with: the part after its last `\.`, expanded.
export function patternExtensions(pattern) {
  const body = pattern.replace(/\$$/, '');
  // The last `\.` outside any group.
  let dot = -1;
  for (let i = 0, depth = 0; i < body.length; i++) {
    if (body[i] === '\\') {
      if (body[i + 1] === '.' && depth === 0) dot = i;
      i++;
    } else if (body[i] === '(') depth++;
    else if (body[i] === ')') depth--;
  }
  if (dot < 0) return null;
  const tail = body.slice(dot + 2);
  // An optional extension group (`\.(a|b)?`) can also end in a bare dot; ignore that case.
  const expanded = expandRegex(tail.endsWith(')?') ? tail.slice(0, -1) : tail);
  return expanded && expanded.every(Boolean) ? expanded.map(e => e.toLowerCase()) : null;
}

// File rules for the plugin's code (rules/path-icons.json): the source regexes OpenIDEA refuses, plus every other
// rule that could outrank them. Atom Material picks the highest-priority match (the first one on a tie), with
// regexes that contain `/` matched against the whole path and the rest against the name.
export function pathIconRules(rules, sourceIds, unsupported) {
  const all = [];
  for (const [order, rule] of rules.entries()) {
    const iconId = sourceIds.get(`files/${basename(rule.icon, '.svg')}`);
    if (!iconId || !rule.pattern) continue;
    const original = PATTERN_FIXES[rule.pattern] ?? rule.pattern;
    const dynamic = Object.hasOwn(unsupported, original);
    const pattern = dynamic ? (PATH_RULE_FIXES[original] ?? original) : original;
    // The plugin's settings can turn off the packs with folder rules; rules of other packs stay on there.
    const pack = rule.iconPack && ICON_PACKS[rule.iconPack]?.path ? packOf(rule) : '';
    all.push({ order, priority: Number(rule.priority || 0), original, pattern, icon: dynamic ? iconId : '', pack });
  }
  const dynamic = all.filter(rule => rule.icon);
  assert.equal(new Set(dynamic.map(rule => rule.original)).size, Object.keys(unsupported).length,
    'every unsupported pattern needs a source rule');
  const lowest = Math.min(...dynamic.map(rule => rule.priority));
  // Rules are listed best first, so the plugin can stop at the first match.
  const listed = all.filter(rule => rule.priority >= lowest)
    .sort((a, b) => b.priority - a.priority || a.order - b.order);
  const extensions = new Set();
  const names = new Set();
  for (const rule of dynamic) {
    const extra = PATH_RULE_GLOBS[rule.pattern];
    if (extra) extra.forEach(glob => names.add(glob));
    else {
      const found = patternExtensions(rule.pattern);
      assert.ok(found, `no file extensions in ${rule.pattern}`);
      found.forEach(extension => extensions.add(extension));
    }
  }
  const globs = [`**/*.{${[...extensions].sort().join(',')}}`, ...[...names].sort().map(name => `**/${name}`)];
  return {
    globs,
    rules: listed.map(rule => [rule.priority, rule.pattern, rule.icon, rule.pack]),
    packs: [...new Set(listed.map(rule => rule.pack).filter(Boolean))].sort(),
    icons: [...new Set(dynamic.map(rule => rule.icon))].sort(),
  };
}

// Rewrites the generated `[[contributes.fileIcons]]` block of plugin.toml: one entry per path-rule icon.
function writeFileIcons(icons, definitions) {
  const manifestPath = resolve(root, 'plugin.toml');
  const begin = '# BEGIN generated by tools/convert_atom_material.mjs: icons for path rules\n';
  const end = '# END generated\n';
  const entries = icons.map(id => {
    const definition = definitions[id];
    const { light, dark } = typeof definition === 'string' ? { light: definition } : definition;
    return `[[contributes.fileIcons]]\nid = "${id}"\nicon = "${light}"\n${dark ? `iconDark = "${dark}"\n` : ''}`;
  });
  const manifest = readFileSync(manifestPath, 'utf8').replace(/\r\n/g, '\n');
  const start = manifest.indexOf(begin);
  const stop = manifest.indexOf(end);
  assert.ok(start >= 0 && stop > start, 'plugin.toml must contain the generated fileIcons markers');
  writeFileSync(manifestPath, manifest.slice(0, start) + begin + entries.join('\n') + '\n' + end + manifest.slice(stop + end.length));
}

// Writes a generated SVG and registers it as an icon definition.
function addIcon(definitions, iconId, destination, svg) {
  assert.match(iconId, /^[a-z0-9][a-z0-9._-]{0,63}$/);
  mkdirSync(dirname(resolve(root, destination)), { recursive: true });
  writeFileSync(resolve(root, destination), svg);
  definitions[iconId] = destination;
}

// "Arrows style": Atom Material's tree arrows replace the expand/collapse chevrons, in the accent colour.
function arrowChoice(archive, definitions, overrides) {
  const options = [{ id: 'default', name: 'Default', icon: overrides['chevron-right'] }];
  for (const [id, name, stem] of ARROW_STYLES) {
    const choiceOverrides = {};
    for (const [chevron, direction] of [['chevron-right', 'right'], ['chevron-down', 'down']]) {
      const data = archive[`assets/icons/ui/${stem}-${direction}.svg`];
      assert.ok(data, `${stem}-${direction}.svg`);
      // The colour moves from the root to a group; `data-themed` there makes it follow the accent colour.
      const svg = cleanSvg(data).replace(/<g fill="([^"]+)">/, '<g fill="$1" data-themed="true">');
      assert.match(svg, /data-themed/);
      const iconId = `arrow__${id}-${direction}`;
      addIcon(definitions, iconId, `icons/ui/arrows/${id}-${direction}.svg`, svg);
      choiceOverrides[chevron] = iconId;
    }
    options.push({ id, name, icon: choiceOverrides['chevron-right'], overrides: choiceOverrides });
  }
  return { id: 'arrows', name: 'Arrows style', default: 'default', options };
}

// "Folder colour": the generic folder in the accent colour (Atom Material's look) or in a fixed colour.
function folderColorChoice(archive, definitions) {
  const recolor = (data, color) => {
    const svg = Buffer.from(data).toString('utf8');
    assert.match(svg, /fill="#78909c" d="[^"]*" data-themed="true"/i);
    return svg.replace(/fill="#78909c"/i, `fill="${color}"`).replace(' data-themed="true"', '');
  };
  const options = [{ id: 'accent', name: 'Accent', icon: 'folder__folder' }];
  for (const [id, name, color] of FOLDER_COLORS) {
    addIcon(definitions, `folder-color__${id}`, `icons/folders-color/${id}.svg`, recolor(archive['assets/icons/folders/folder.svg'], color));
    addIcon(definitions, `folder-color__${id}-open`, `icons/folders-color/${id}-open.svg`,
      recolor(archive['assets/icons/foldersOpen/folder.svg'], color));
    options.push({ id, name, icon: `folder-color__${id}`, folder: `folder-color__${id}`,
      folderExpanded: `folder-color__${id}-open`, folderOpen: `folder-color__${id}-open` });
  }
  return { id: 'folder-color', name: 'Folder colour', default: 'accent', options };
}

// "UI icons on light themes": Atom Material's bright single-colour UI icons get darker light-theme variants
// (tools/light_variants.mjs), so they stay readable on light surfaces; dark themes keep the originals. A choice, so
// the original colours remain one click away. Left out: icons another choice replaces (the tree arrows), and
// file type and node icons (folders, symbols), which sit next to Atom Material's file icons in trees and keep
// their colours like them.
const LIGHT_UI_SKIPPED = /\/(nodes|fileTypes)\//i;
function lightUiChoice(definitions, overrides, taken) {
  const choiceOverrides = {};
  const made = new Map();
  for (const [name, iconId] of Object.entries(overrides)) {
    const definition = definitions[iconId];
    if (taken.has(name) || typeof definition !== 'string' || LIGHT_UI_SKIPPED.test(definition) || /^(file|folder)-/.test(name)) continue;
    if (!made.has(iconId)) {
      const variant = lightVariant(readFileSync(resolve(root, definition), 'utf8'));
      if (variant) {
        const lightId = iconId.replace(/^ui__/, 'ui-light__');
        const destination = definition.replace(/^icons\/ui\//, 'icons/ui-light/');
        addIcon(definitions, lightId, destination, variant);
        definitions[lightId] = { light: destination, dark: definition };
      }
      made.set(iconId, variant ? iconId.replace(/^ui__/, 'ui-light__') : null);
    }
    if (made.get(iconId)) choiceOverrides[name] = made.get(iconId);
  }
  const preview = 'more-horizontal';
  assert.ok(choiceOverrides[preview], preview);
  return { id: 'light-ui', name: 'UI icons on light themes', default: 'darker', options: [
    { id: 'darker', name: 'Darker shades', icon: choiceOverrides[preview], overrides: choiceOverrides },
    { id: 'original', name: 'Atom Material colours', icon: overrides[preview] },
  ] };
}

function convert(jar) {
  const definitions = Object.create(null);
  const sourceIds = new Map();
  const darkPaths = new Map();
  const skipped = [];
  const unsupported = JSON.parse(readFileSync(resolve(root, 'tools/unsupported-patterns.json')));
  const directories = { files: 'files', folders: 'folders', foldersOpen: 'folders-open' };
  const { main: archive, common } = loadArchives(jar);
  for (const entry of Object.keys(archive).sort()) {
    if (!/^assets\/icons\/(files|folders|foldersOpen)\/[^/]+\.svg$/.test(entry)) continue;
    const [, , kind, filename] = entry.split('/');
    const stem = basename(filename, '.svg');
    const data = archive[entry];
    if (data.length > 64 * 1024) {
      skipped.push(entry);
      continue;
    }
    const prefix = { files: '', folders: 'folder__', foldersOpen: 'folder_open__' }[kind];
    const iconId = (prefix + stem.replace(/_dark$/, '')).toLowerCase();
    assert.match(iconId, /^[a-z0-9][a-z0-9._-]{0,63}$/);
    const destination = `icons/${directories[kind]}/${filename}`;
    mkdirSync(resolve(root, 'icons', directories[kind]), { recursive: true });
    writeFileSync(resolve(root, destination), cleanSvg(data));
    if (stem.endsWith('_dark')) darkPaths.set(iconId, destination);
    else {
      assert.ok(!Object.hasOwn(definitions, iconId), iconId);
      definitions[iconId] = destination;
      sourceIds.set(`${kind}/${stem}`, iconId);
    }
  }
  for (const [iconId, dark] of darkPaths) {
    assert.ok(Object.hasOwn(definitions, iconId), iconId);
    definitions[iconId] = { light: definitions[iconId], dark };
  }

  const extensions = Object.create(null);
  const names = Object.create(null);
  const folders = Object.create(null);
  const patterns = [];
  let pathIcons;
  for (const [xmlName, kind, mapping, attr] of [
    ['icon_associations.xml', 'files', names, 'fileNames'],
    ['folder_associations.xml', 'folders', folders, 'folderNames'],
  ]) {
    const rules = associationRules(Buffer.from(archive[`iconGenerator/${xmlName}`]).toString('utf8'));
    if (kind === 'files') pathIcons = pathIconRules(rules, sourceIds, unsupported);
    const convertedPatterns = [];
    for (const rule of rules) {
      const stem = basename(rule.icon, '.svg');
      const iconId = sourceIds.get(`${kind}/${stem}`);
      if (!iconId) continue;
      const group = kind === 'files' ? packOf(rule) : '';
      assert.ok(group || !rule.iconPack, `unknown icon pack ${rule.iconPack}`);
      if (group) {
        // A pack's rule is a pattern of its group, so the pack can be turned off; its `fileNames` are examples
        // the pattern already matches.
        const pattern = PATTERN_FIXES[rule.pattern] ?? rule.pattern;
        if (pattern && !Object.hasOwn(unsupported, pattern)) {
          convertedPatterns.push({ pattern, icon: iconId, ignoreCase: true, ...(pattern.includes('/') && { path: true }), group });
        }
        continue;
      }
      for (const value of (rule[attr] || '').split(',')) {
        const name = value.trim().toLowerCase();
        if (name && !/[*?/\\]/.test(name)) mapping[name] = iconId;
      }
      const pattern = PATTERN_FIXES[rule.pattern] ?? (rule.pattern || '');
      const literal = kind === 'files' ? literalExtensions(pattern) : [];
      if (literal.length) {
        for (const extension of literal) extensions[extension.toLowerCase()] = iconId;
      } else if (pattern && !Object.hasOwn(unsupported, pattern)) {
        const converted = { pattern, icon: iconId, ignoreCase: true };
        if (pattern.includes('/')) converted.path = true;
        if (kind === 'folders') {
          converted.target = 'folder';
          const opened = sourceIds.get(`foldersOpen/${stem}`);
          if (opened) converted.openIcon = opened;
        }
        convertedPatterns.push(converted);
      }
    }
    // Higher-priority rules must run before generic extension patterns.
    patterns.push(...convertedPatterns.reverse());
  }
  const overrides = uiOverrides(common, definitions, skipped);
  const roleFolderNames = FOLDER_ROLES.filter(role => Object.hasOwn(overrides, role) || NAMED_ROLES.has(role));
  const arrows = arrowChoice(archive, definitions, overrides);
  const folderColor = folderColorChoice(archive, definitions);
  const lightUi = lightUiChoice(definitions, overrides,
    new Set(arrows.options.flatMap(option => Object.keys(option.overrides ?? {}))));
  const pack = key => ICON_PACKS[key].id;
  const groups = Object.values(ICON_PACKS).map(({ id, name, icon }) => ({ id, name, enabled: true, icon }));
  const theme = {
    iconDefinitions: definitions, file: 'file', folder: 'folder__folder',
    folderExpanded: 'folder_open__folder', fileExtensions: extensions,
    fileNames: names, folderNames: folders, patterns, overrides, folderOpen: 'folder_open__folder',
    roleFolderNames, groups,
    choices: [
      folderColor,
      arrows,
      lightUi,
      { id: 'angular', name: 'Angular', default: 'angular', options: [
        { id: 'angular', name: 'Angular', icon: 'angular2', groups: [pack('ANGULAR2')] },
        { id: 'angularjs', name: 'AngularJS', icon: 'angularjs', groups: [pack('ANGULAR')] },
        { id: 'none', name: 'None', icon: 'typescript' },
      ] },
      { id: 'css', name: 'CSS', default: 'default', options: [
        { id: 'default', name: 'Default', icon: 'css' },
        { id: 'alternative', name: 'Alternative', icon: 'css2', groups: [pack('CSS')] },
      ] },
    ],
    accent: true,
    settings: [
      { title: 'File and folder icons', items: [
        { option: 'hideFiles', invert: true, label: 'Show file icons' },
        { option: 'hideFolders', invert: true, label: 'Show folder icons' },
        { option: 'hideUiIcons', invert: true, label: 'Show UI icons', hint: 'Tool windows, actions and file types' },
        { option: 'hidePsiIcons', invert: true, label: 'Show symbol icons', hint: 'Classes, methods and other code elements' },
        { option: 'fileIconsForCode', label: 'Show file icons for Java and Kotlin classes', hint: 'The class kind becomes a small badge on the icon' },
        { option: 'hollowFolders', label: 'Use open icons for folders containing an open file' },
      ] },
      { title: 'Colours', items: [
        { option: 'choice', choice: folderColor.id, presentation: 'radio' },
        { option: 'accent', label: 'Custom accent colour', hint: 'Folders and tree arrows drawn in the accent colour', default: '#80CBC4' },
        { option: 'monochrome', label: 'Monochrome icons', default: '#546E7A' },
        { option: 'choice', choice: lightUi.id, presentation: 'radio',
          hint: 'Bright tool window, toolbar and run icons in darker shades so they stay readable on light themes. Dark themes are unchanged.' },
      ] },
      { title: 'Tree arrows', items: [
        { option: 'choice', choice: arrows.id, label: 'Arrows style', presentation: 'radio',
          hint: 'Also used by menus and drop-down lists' },
      ] },
      { title: 'Icon packs', items: [
        { option: 'groups', columns: 2, label: 'Framework icons' },
        { option: 'choice', choice: 'angular', presentation: 'radio' },
        { option: 'choice', choice: 'css', label: 'CSS icon', presentation: 'radio' },
      ] },
      { title: 'Size', items: [
        { option: 'iconSize', label: 'Custom icon size', default: 16 },
        { option: 'rowHeight', label: 'Custom row height', default: 24 },
      ] },
    ],
  };
  assert.ok(Object.keys(definitions).length <= 5000);
  assert.ok([extensions, names, folders, patterns].reduce((sum, value) => sum + Object.keys(value).length, 0) <= 20000);
  for (const field of ['file', 'folder', 'folderExpanded', 'folderOpen']) assert.ok(definitions[theme[field]]);
  for (const mapping of [extensions, names, folders]) {
    for (const iconId of Object.values(mapping)) assert.ok(definitions[iconId], iconId);
  }
  for (const iconId of Object.values(overrides)) assert.ok(definitions[iconId], iconId);
  for (const rule of patterns) {
    assert.ok(definitions[rule.icon]);
    if (rule.openIcon) assert.ok(definitions[rule.openIcon]);
    if (rule.group) assert.ok(groups.some(group => group.id === rule.group), rule.group);
  }
  for (const group of groups) {
    assert.ok(definitions[group.icon], group.icon);
    assert.ok(patterns.some(rule => rule.group === group.id), `empty group ${group.id}`);
  }
  for (const choice of theme.choices) {
    for (const option of choice.options) {
      for (const id of [option.icon, option.folder, option.folderExpanded, option.folderOpen,
        ...Object.values(option.overrides ?? {})].filter(Boolean)) assert.ok(definitions[id], id);
    }
  }
  writeFileSync(resolve(root, 'icons/theme.json'), JSON.stringify(theme, null, 2) + '\n');
  for (const iconId of pathIcons.icons) assert.ok(definitions[iconId], iconId);
  mkdirSync(resolve(root, 'rules'), { recursive: true });
  // One rule per line: [priority, regex, icon id ('' for rules the icon theme already handles), icon pack ('' for none)].
  // Packs: the icon packs (theme group ids) of folder rules, which the plugin's settings can turn off.
  for (const id of pathIcons.packs) {
    assert.ok(Object.values(ICON_PACKS).some(pack => pack.id === id && pack.path), `pack ${id} needs path: true`);
  }
  writeFileSync(resolve(root, 'rules/path-icons.json'), `{"globs": ${JSON.stringify(pathIcons.globs)},\n"packs": ${
    JSON.stringify(pathIcons.packs)},\n"rules": [\n${
    pathIcons.rules.map(rule => JSON.stringify(rule)).join(',\n')}\n]}\n`);
  writeFileIcons(pathIcons.icons, definitions);
  console.log(JSON.stringify(Object.fromEntries(Object.entries(theme)
    .filter(([, value]) => typeof value === 'object')
    .map(([key, value]) => [key, Object.keys(value).length])), null, 2));
  console.log('Oversized SVGs skipped:', skipped.join(', '));
  console.log('Unsupported source patterns (matched by the plugin by path):', Object.keys(unsupported).length);
  console.log('Light-theme UI variants:', Object.keys(lightUi.options[0].overrides).length, 'overrides');
  console.log('Role folders with named icons:', roleFolderNames.join(', '));
  console.log('Icon packs:', groups.map(group => `${group.id} (${patterns.filter(rule => rule.group === group.id).length})`).join(', '));
  console.log('Path rules:', pathIcons.rules.length, 'with', pathIcons.icons.length, 'icons; globs:', pathIcons.globs.join(' '));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(process.argv.length, 3, 'Usage: node tools/convert_atom_material.mjs <plugin zip or jar>');
  convert(process.argv[2]);
}
