# APPLS Image

Image effects for print and video, sibling of [APPLS Generative](https://github.com/wojtkiewicz-michal/appls-generative) with the same look and workflow. Runs in Chrome or Edge on PC and as a Home Screen app on iPad, offline.

App: https://wojtkiewicz-michal.github.io/appls-image/

## Mirrors (first effect)

The canvas is a wall of small flat mirrors reflecting your image. Each mirror tilts slightly in 3D, so the reflection breaks at its edges while every mirror keeps part of the subject. Rendered per pixel on the GPU: the eye ray is reflected about each mirror's normal and meets the image plane at the reflection distance, so flat mirrors show the image exactly.

- **Mirrors**: grid, random split (guillotine cuts: smallest size, depth, chance, off-centre cuts) or irregular quads (grid with moved corners). Gap and outlines.
- **Rotation**: tilt only (2 axes) or full 3D (tilt, spin in its own plane, depth offset). The tilt is set by how far the reflection shifts, as a share of the mirror's size (a tilt of θ turns the reflected ray by 2θ). Reflection distance: low gives steep, visibly foreshortened mirrors, high gives nearly flat mirrors and a pure shift. Spin alone changes only the outline: a flat mirror turned in its plane reflects the same image.
- **Pattern**: random, smooth field, focus point (Fresnel: all mirrors aim at one point), wave, ripple, vortex, ramp, alternating, from the image (brightness slope, contours, brightness). Strength (negative reverses), random on top, phase. Drag on the image to move the centre.
- **Motion**: every pattern animates (Play, scrub). Speed and video length.
- **Adjust image** and **Canvas**: fit, zoom, offset, beyond-edge behaviour, exposure, contrast, saturation, black and white, invert; format (same as image, 1:1, 4:5, 3:4, 2:3, A-series, 9:16), orientation, background.

## Workflow (as in APPLS Generative)

- **Projects / Studio** at the top left. Projects is a gallery with dated names (`261212 Name`), rename, duplicate, delete and each project's variations. New project: pick or drop an image, a preset and a format.
- **Studio**: preview with pan (drag), zoom (wheel, pinch, + −, Fit, double-click), Hold: original, Undo / Redo (Ctrl+Z), Play (Space).
- **Inspector**: source image (Replace, or drop or paste an image), presets, settings by section (click a heading to fold it), seed, variations (saved seed and settings with thumbnails, `*` when changed).
- **Export**: tick the files. PC: choose a folder once; files go to `<folder>/projects/<yymmdd_name>/exports/<print|video|settings>/`. iPad: each file opens the share sheet.
  - Image: PNG or JPEG, 2048 to 14000 px long edge, sRGB with profile, rendered in bands so large prints work on iPad.
  - Preview JPEG: 2048 or 1080 px.
  - Video: MP4 (H.264) through WebCodecs, 30 fps, every frame rendered at its exact time, 1920 / 2560 / 3840 px long edge.
  - Settings: JSON with seed and parameters (Load settings in Presets).

Storage: projects and their source images stay on the device (IndexedDB). No GitHub sync yet.

## Develop

```
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/, deployed by .github/workflows/pages.yml on every push to main
```

Code: `src/effects/mirrors.ts` (parameters, mirror layout, patterns), `src/render/gl.ts` (WebGL renderer, band rendering), `src/export/` (still, video, streaming PNG/JPEG encoders shared with APPLS Generative), `src/ui/` (gallery, export sheet), `src/main.ts` (Studio). New effects implement `Effect` in `src/effects/types.ts`.
