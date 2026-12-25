# Component previews

A tiny Vite harness for rendering one component at a time, without launching
the whole app.

## Use it

```bash
npm run preview:ui
# or: npm run dev   → open http://localhost:5173/preview.html
```

Then pick a component from the list, or deep-link to one:

```
http://localhost:5173/preview.html?c=QNA
```

To scaffold and open a component preview directly:

```bash
npm run preview:component -- src/components/Thing.tsx
```

This creates `Thing.preview.tsx` beside the component only when one does not
already exist. Existing preview files are left untouched. Pass `--no-open` to
start the preview server without opening a browser.

## Add a preview

Create a `*.preview.tsx` file next to the component and export a default
component. It is discovered automatically — no registry to edit.

```tsx
// src/utils/Thing.preview.tsx
import Thing from "./Thing";

export default function ThingPreview() {
  return <Thing label="hello" onSave={(v) => console.log(v)} />;
}
```

Files under `src/` and `components/` are picked up. Previews are only served by
the dev server; `preview.html` is not part of the production build.

## Tips

- Keep the preview stateless-ish: render the component in its interesting
  states (empty, loading, error, selected) with a couple of buttons to switch.
- Log or render callback results so you can see what the component emits.
- Components that call `window.neoDesktop` / `invoke()` only work in the
  Electron shell, not in this browser preview.
