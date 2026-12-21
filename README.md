# Atom Material Icons for OpenIDEA

[Atom Material Icons](https://github.com/mallowigi/a-file-icon-idea) by Elior "Mallowigi" Boukhobza, ported from IntelliJ to OpenIDEA by MrBoombastic.

The port includes file and folder icons, icons that depend on a file's folder, UI icons, light/dark variants and folder-specific open icons.

Version 1.3.0 requires OpenIDEA **0.1.62** or newer (plugin API **1.25**): older IDEs refuse its theme file. Version 1.2.0 requires plugin API 1.8 (OpenIDEA 0.1.45). Version 1.1.0 works with plugin API 1.1 (OpenIDEA 0.1.37 or newer). The port's own version starts at **1.0.0**.

## Install

Install `mrboombastic.atom-material-icons-1.3.0.oiplugin` from disk in OpenIDEA's plugin settings, then select **Atom Material Icons** as the icon theme.

The theme's settings page (**Settings › Plugins › Atom Material Icons › Settings…**) follows Atom Material's own settings:

- **File and folder icons:** show or hide file, folder, UI and symbol icons; show file icons for Java and Kotlin classes (the class kind becomes a small badge); open icons for folders containing an open file (**Hollow folders**).
- **Colours:** the generic folder in the accent colour (Atom Material's look) or one of 8 fixed colours; a custom accent colour for folders and tree arrows; monochrome icons; darker shades of the bright UI icons on light themes (on by default, can be switched back to Atom Material's colours).
- **Tree arrows:** Default, Material, Darcula, Plus-Minus or Arrows. OpenIDEA uses the same chevrons in menus and drop-down lists, so those change too.
- **Icon packs:** Atom Material's packs as checkboxes (Tests, NestJS, Next.js, Rails, Redux, NgRx, Recoil, all on by default), Angular or AngularJS icons (Angular by default, as in Atom Material) and the alternative purple CSS icon.
- **Size:** custom icon size and row height.

Every choice and pack shows a preview icon.

Folders with a role in OpenIDEA (source, test and resource roots, packages, modules, excluded and library folders, `.github`) get their Atom Material named icons as well, so `src/main/java` shows the Java folder and `node_modules` the Node folder. A role folder without a named icon keeps the Atom Material role icon. Gradle and Maven project and module folders keep OpenIDEA's icons.

On first install OpenIDEA asks to let the plugin read the project (`project.read`) and receive file events (`events`): it needs them for the icons by folder below.

## Icons by folder

Some Atom Material rules depend on the folder a file is in, for example Java files under `test/`, TypeScript files under `reducers/` or JSON files under `locales/`. OpenIDEA's icon themes refuse these regexes, so from 1.2.0 the plugin's own code matches them and gives each matching file its icon by path (plugin API 1.8, `decorations.set-file-icons`). It follows Atom Material's order: a file only gets one of these icons when no higher-priority rule matches it, so `tests/package.json` keeps the npm icon.

- The rules and their order are generated into [rules/path-icons.json](rules/path-icons.json); the icons are declared as `[[contributes.fileIcons]]` in a generated block of `plugin.toml`.
- The project's files are scanned at start-up, when a project's first file is opened, and after **Atom Material Icons: Refresh Icons by Folder**. New, moved and deleted files update the icons as they happen.
- OpenIDEA shows plugin path icons with any icon theme. Turn off **Settings › Plugins › Atom Material Icons › Icons by folder** if you use another theme.
- The Tests, Redux, NgRx and Recoil packs also have folder rules here. **Settings › Plugins › Atom Material Icons › Icons by folder › Icon packs by folder** turns them off; the plugin can't read the icon theme's settings, so turn a pack off in both places.
- Up to 5,000 such icons per project (the IDE's limit is 10,000 per set and 4 MiB in all).

## Versions

| Port version | Based on Atom Material Icons | Tested with OpenIDEA | Included | Missing from the original |
| --- | --- | --- | --- | --- |
| **1.3.0** | **210.0.2** | **0.1.62** | Same as 1.2.0, plus named icons for role folders, icon packs, Angular/AngularJS and CSS choices, folder colours, arrow styles, accent, monochrome, size settings, file icons for code, 28 more UI icons, readable UI icons on light themes | Koka icons, UI icons without an OpenIDEA counterpart, custom associations, type-based matching |
| **1.2.0** | **210.0.2** | **0.1.45** | Same as 1.1.0, plus the 44 folder-based and other rules OpenIDEA's icon themes refuse, matched by the plugin | Koka icons, UI icons without an OpenIDEA counterpart, IntelliJ-specific settings and type-based matching |
| **1.1.0** | **210.0.2** | **0.1.38** | Same as 1.0.1, plus 241 UI icon replacements (tool windows, actions, file types, symbols) | Koka icons, 44 file regexes, UI icons without an OpenIDEA counterpart, IntelliJ-specific settings and type-based matching |
| **1.0.1** | **210.0.2** | **0.1.38** | Same as 1.0.0, plus Svelte file icons | Same as 1.0.0 |
| **1.0.0** | **210.0.2** | **0.1.37** | 2497 file/folder SVGs, including 47 dark variants; file and folder matching; open-folder icons; visibility settings | Koka icons, 44 file regexes, UI icons and IntelliJ-specific settings and type-based matching. Details below. |

## What's included

- 2497 of the original 2499 file and folder SVGs, with 47 light/dark pairs, plus 16 recoloured folder SVGs and 8 tree arrows.
- 1095 file regexes (136 of them in icon packs), 1253 extensions and 1727 exact file names in the icon theme, plus the remaining 44 file regexes matched by the plugin (47 icons).
- All 346 folder regexes and 2686 exact folder names.
- 269 replacements for OpenIDEA's built-in UI icons (256 SVGs, some with dark variants), taken from the original's IntelliJ icon replacements at the same JetBrains path. OpenIDEA's icon names and paths are listed in [tools/openidea-ui-icons.json](tools/openidea-ui-icons.json).

One source rule can produce several extension or name mappings, so these counts don't correspond one-to-one with the original rules.

## What's missing or different

- **44 file regexes:** OpenIDEA's icon themes reject them ([patterns and reasons](tools/unsupported-patterns.json)). Since 1.2.0 the plugin matches them itself, see [Icons by folder](#icons-by-folder). The Renovate regex uses a lookahead, so the plugin uses an equivalent rewrite (`PATH_RULE_FIXES` in [the converter](tools/convert_atom_material.mjs)).
- **Koka:** both `koka.svg` and `koka_dark.svg` exceed OpenIDEA's 64 KiB limit per SVG.
- **UI icons:** OpenIDEA can only replace icons it has a name for. Many of its 706 icons have no Atom Material replacement at that path (OpenIDEA's own icons, Kotlin, Gradle, Maven, GitHub and some file types), so they stay as they are. The checkbox tick is also left alone, because a fixed-colour tick isn't visible on the accent-coloured box. The original's 505 settings-page SVGs are not used.
- **UI icons on light themes:** Atom Material draws most tool window, toolbar and run icons in one bright colour, also on light themes, where some (the yellow "…" dots, Structure) are hard to see. By default this port gives 145 of them a darker shade of the same hue on light themes, reaching 3:1 contrast on OpenIDEA's light toolbar (`tools/light_variants.mjs`); dark themes and file, folder and symbol icons are unchanged. *Settings › Colours › UI icons on light themes › Atom Material colours* restores the original look.
- **Type-based icons:** IntelliJ file-type and PSI rules are not ported, so OpenIDEA uses its own icons in those places.
- **Folder state:** open icons follow OpenIDEA's **Hollow folders** setting, rather than IntelliJ's folder-state rules. Expanded folders without a matching rule use a generic icon.
- **Customization:** Atom Material's settings are mapped to OpenIDEA's icon theme options (see [Install](#install)). Custom associations, per-rule switches, custom folder/icon colours per rule and the "None" arrow style are not ported. Icon packs are not switched on by the project's dependencies, as in IntelliJ: they are on by default. Rules marked `defaultState="false"` in the original are included if supported.
- **Fixed source patterns:** the original's Svelte regex never matches plain `.svelte` files (IntelliJ uses the Svelte file type instead), so the port corrects it. Fixes are listed in `PATTERN_FIXES` in [the converter](tools/convert_atom_material.mjs).
- **Matching:** names and regexes are case-insensitive. Regexes run before exact names and extensions, with higher-priority source regexes first. Results can differ from IntelliJ.

## Build

You need Node.js, Rust with the `wasm32-wasip2` target (`rustup target add wasm32-wasip2`) and the `openidea-plugin` CLI from OpenIDEA 0.1.62 or newer (`cargo install --locked --force --git https://github.com/l0ng-ai/openidea --tag v0.1.62 ide-host --bin openidea-plugin`). Updating the IDE does not update a separately installed CLI.

Run these commands from the project directory:

```powershell
npm ci --ignore-scripts
npm run convert -- 'C:\path\to\Atom_Material_Icons-210.0.2.zip'
npm run check
cargo test
openidea-plugin build
openidea-plugin pack . --out mrboombastic.atom-material-icons-1.3.0.oiplugin
openidea-plugin check mrboombastic.atom-material-icons-1.3.0.oiplugin
```

`openidea-plugin build` compiles the component to `dist/plugin.wasm` and checks the plugin. The converter rewrites `icons/`, `rules/path-icons.json` and the generated `fileIcons` block of `plugin.toml`.

For development, link the directory instead of installing a package:

```powershell
openidea-plugin link .
```

## License

[MIT](LICENSE), as in the [original plugin](https://github.com/mallowigi/a-file-icon-idea/blob/master/LICENSE).
