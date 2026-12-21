import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { literalExtensions, associationRules, cleanSvg } from './convert_atom_material.mjs';
import { darken, contrast, lightVariant, LIGHT_BACKGROUNDS, MIN_CONTRAST } from './light_variants.mjs';

assert.deepEqual(literalExtensions(String.raw`.*\.(ts|tsx)$`), ['ts', 'tsx']);
assert.deepEqual(literalExtensions(String.raw`.*\.rs$`), ['rs']);
assert.deepEqual(literalExtensions(String.raw`.*\.([cm]?js|es\d)$`), []);
assert.deepEqual(literalExtensions(String.raw`.*\.(json-?ld|ldjson)$`), []);
assert.deepEqual(associationRules('<associations><!-- <regex icon="fake"/> --><regex icon="high" priority="2"/><associations><regex icon="a&amp;b" priority="1" pattern="x&quot;y"/></associations></associations>'), [
  { icon: 'a&b', priority: '1', pattern: 'x"y' }, { icon: 'high', priority: '2' },
]);
assert.throws(() => associationRules('<associations>'));
assert.equal(cleanSvg('<svg xmlns="http://www.w3.org/2000/svg" width="16" fill="#4DB6AC" viewBox="0 0 24 24"><path d="M0 0"/></svg>'),
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" viewBox="0 0 24 24"><g fill="#4DB6AC"><path d="M0 0"/></g></svg>');
assert.equal(cleanSvg('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>'), '<svg viewBox="0 0 1 1"><g fill="#6C707E"><path d="M0 0"/></g></svg>');
assert.equal(cleanSvg('<svg viewBox="0 0 1 1"><path fill="red" d="M0 0"/></svg>'), '<svg viewBox="0 0 1 1"><path fill="red" d="M0 0"/></svg>');
assert.deepEqual(associationRules('<regex icon="a\n\tb" pattern="&#10;"/>'), [{ icon: 'a  b', pattern: '\n' }]);

for (const color of ['#FFEB3B', '#FC0', '#91B859', '#FF5370', '#80CBC4']) {
  for (const bg of LIGHT_BACKGROUNDS) assert.ok(contrast(darken(color), bg) >= MIN_CONTRAST, `${color} on ${bg}`);
}
assert.equal(darken('#6C707E'), '#6C707E');
assert.equal(lightVariant('<svg><g fill="#6C707E"><path/></g></svg>'), null);
assert.equal(lightVariant('<svg><g fill="#FFEB3B" data-themed="true"><path/></g></svg>'), null);
assert.equal(lightVariant('<svg><path fill="#fff"/><path style="fill:#FC0"/></svg>'), '<svg><path fill="#fff"/><path style="fill:#A38300"/></svg>');

const root = new URL('../', import.meta.url);
const theme = JSON.parse(readFileSync(new URL('icons/theme.json', root)));
const definitions = theme.iconDefinitions;
for (const [id, definition] of Object.entries(definitions)) {
  assert.match(id, /^[a-z0-9][a-z0-9._-]{0,63}$/);
  for (const path of typeof definition === 'string' ? [definition] : Object.values(definition)) {
    assert.ok(existsSync(new URL(path, root)), path);
  }
}
// Groups on with default settings: a group a choice owns is on while the choice's default option lists it.
const owned = new Map();
for (const choice of theme.choices ?? []) {
  for (const option of choice.options) for (const group of option.groups ?? []) {
    owned.set(group, (owned.get(group) ?? false) || option.id === choice.default);
  }
}
const active = new Set((theme.groups ?? []).filter(group => owned.get(group.id) ?? group.enabled).map(group => group.id));
const patterns = theme.patterns.filter(rule => !rule.group || active.has(rule.group))
  .map(rule => ({ ...rule, regex: new RegExp(rule.pattern, rule.ignoreCase ? 'i' : '') }));
for (const rule of patterns) {
  assert.ok(definitions[rule.icon]);
  if (rule.openIcon) assert.ok(definitions[rule.openIcon]);
}
for (const [name, id] of Object.entries(theme.overrides ?? {})) assert.ok(definitions[id], `${name} -> ${id}`);
assert.equal(theme.overrides['toolwindow-project'], 'ui__icons.expui.toolwindows.project');
for (const field of ['fileExtensions', 'fileNames', 'folderNames']) {
  for (const [name, id] of Object.entries(theme[field])) {
    assert.ok(!/[\\/]/.test(name), name);
    assert.ok(definitions[id], id);
  }
}
// Offline check of OpenIDEA's documented pattern/name/longest-extension order.
function resolve(name, path = null) {
  const pattern = patterns.find(rule => rule.target !== 'folder' && rule.regex.test(rule.path ? (path ?? '') : name));
  if (pattern) return pattern.icon;
  const lower = name.toLowerCase();
  if (theme.fileNames[lower]) return theme.fileNames[lower];
  const parts = lower.split('.');
  while (parts.length > 1) {
    parts.shift();
    if (theme.fileExtensions[parts.join('.')]) return theme.fileExtensions[parts.join('.')];
  }
  return theme.file;
}
for (const [name, expected] of Object.entries({
  'main.js': 'nodejs', 'example.js': 'js', 'example.mjs': 'js', 'example.cjs': 'js', 'example.ts': 'typescript',
  'main.rs': 'rust', 'main.py': 'python', 'main.go': 'go', 'Main.java': 'java',
  'README.md': 'readme', 'package.json': 'npm', 'Dockerfile': 'docker',
  '.gitignore': 'gitignore', 'unknown.zzznotanextension': 'file',
  '+page.svelte': 'svelte', 'counter.svelte.ts': 'svelte', 'svelte.config.js': 'svelte_config',
  // Icon packs: Angular (not AngularJS) and the default CSS icon unless the user picks otherwise.
  'app.component.ts': 'angular2component', 'style.css': 'css', 'user.test.js': 'testjs', 'page.tsx': 'next-page',
})) assert.equal(resolve(name), expected, name);
assert.equal(theme.folderNames['.github'], 'folder__github');
assert.equal(theme.folderNames['node_modules'], 'folder__node');
assert.equal(definitions.readme.dark, 'icons/files/readme_dark.svg');
for (const role of ['folder-source', 'folder-test', 'package', 'module']) assert.ok(theme.roleFolderNames.includes(role), role);
assert.equal(theme.choices.find(choice => choice.id === 'folder-color').options[0].folder, undefined);
for (const [group, pattern] of [['angularjs', /component/], ['css-alt', /css/]]) {
  assert.ok(!active.has(group) && theme.patterns.some(rule => rule.group === group && pattern.test(rule.pattern)), group);
}
const src = patterns.find(rule => rule.target === 'folder' && rule.regex.test('src'));
assert.equal(src.icon, 'folder__src');
assert.equal(src.openIcon, 'folder_open__src');
// Light-theme UI variants: darker light SVG, the untouched Atom SVG for dark themes, readable on light surfaces.
const lightUi = theme.choices.find(choice => choice.id === 'light-ui');
assert.equal(lightUi.default, 'darker');
const darker = lightUi.options.find(option => option.id === 'darker').overrides;
assert.ok(Object.keys(darker).length > 100);
for (const [name, id] of Object.entries(darker)) {
  const { light, dark } = definitions[id];
  assert.equal(definitions[theme.overrides[name]], dark, name);
  assert.equal(lightVariant(readFileSync(new URL(light, root), 'utf8')), null, `${light} still too light`);
}
assert.equal(darker['more-horizontal'], 'ui-light__icons.expui.general.morehorizontal');
assert.ok(!darker['chevron-right'] && !darker['chevron-down'], 'the arrows choice owns the chevrons');
for (const name of ['file-js', 'folder-source', 'class', 'module']) assert.ok(!darker[name], `${name} keeps Atom colours`);
for (const path of new Set(Object.values(definitions).flatMap(d => (typeof d === 'string' ? [d] : Object.values(d))))) {
  assert.ok(!readFileSync(new URL(path, root), 'utf8').includes('<metadata'), `${path} has metadata`);
}
console.log(`OK: ${Object.keys(definitions).length} assets, ${patterns.length} regexes, common file/folder mappings`);
