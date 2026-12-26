# Brand icons

`prod/logo.svg` is the DAL Code app icon for desktop and web in every channel.
Use `prod/logo-transparent.svg` for in-app logos, including the startup screen and sidebar.

Run `vp run icons:export` from the repository root after changing either SVG.
It regenerates the web and docs icons, the 512px and 1024px transparent PNGs, and each
channel's desktop icons, including the Windows ICO and the 1024px macOS PNG with a 100px inset.
Run `vp run icons:check` to verify the generated files without changing them.
Do not edit the generated PNG or ICO files directly.

## iOS exports

The three Icon Composer projects supply the iOS icons:

- `dev/app-icon.icon`
- `nightly/app-icon.icon`
- `prod/app-icon.icon`

Each project uses `text.svg` for the T3 mark and `background.svg` when the background is a vector layer. Additional layers use semantic names that describe their role and placement.

Use `vp run icons:export --ios` or `vp run icons:check --ios` for these projects.

Exporting requires Icon Composer 2 or newer on macOS. The script selects the newest compatible exporter from Xcode or a standalone Icon Composer installation and pins design generation 26. Set `ICON_COMPOSER_TOOL` to the full path of `Icon Composer.app/Contents/Executables/ictool` to override automatic discovery.

## Android launcher artwork

Android masks the central 72dp of a 108dp adaptive canvas, so the Icon Composer exports cannot be
used directly: their rounded-square silhouette gets framed again and the wordmark is cropped. The
Android artwork is instead rendered from the same Icon Composer SVG sources by
`vp run icons:export:android`:

- `apps/mobile/assets/android-icon-foreground.png` and `android-icon-mark.png`: the shared
  transparent wordmark, sized to stay inside the safe zone for both the adaptive foreground and
  Android's monochrome themed icon
- `apps/mobile/assets/android-icon-background-dev.png` and `-nightly.png`: full-bleed variant
  artwork (blueprint grid and annotations; night sky and clouds). Production uses a solid color.

Rerun the export after changing a layer SVG.
