# StudyBook

Turn your handouts, Word documents, PowerPoint slides, PDFs and photos into **one flip-able study book**, control it with **hand gestures**, and have it **read aloud** in different tones of voice.

Everything runs **locally in your browser**. Files are never uploaded. Books are saved on your device (IndexedDB), and the app works offline.
The one exception is up to you: voices marked “online” send the text being read to their provider (see [Voice reading](#voice-reading)).

## Run it

Requires [Node.js](https://nodejs.org) 20+.

```bash
npm install        # also copies the hand-tracking and text recognition files for offline use
npm run dev        # open http://localhost:5173
```

Production build: `npm run build`, then `npm run preview`. You can install it as an app from the browser's address bar (PWA).

## Features

- **Supported files:** PDF, Word (.docx), PowerPoint (.pptx) and images (JPG/PNG/WebP). Each file becomes a chapter.
  Old `.doc` / `.ppt` files must be re-saved as .docx / .pptx / .pdf first.
- **Generated book:** cover, clickable table of contents, chapter divider pages, and the original pages with their original look.
- **Reader:** realistic page flips, two-page spreads (single page on small screens), zoom and pan, autoplay (3–30 s per page), and it remembers your last page.
- **Voice reading:** reads the book aloud from the page you are on and turns the pages by itself, in 8 tones of voice.
- **Highlighter:** marks text in five colors.
- **Library:** rename, delete, and export/import books as `.studybook` files to back them up or share them.

## Controls

| Hand gesture (press ✋ or `G`) | Action |
|---|---|
| Hold up 2 fingers (index + middle) | Next page |
| Hold up 1 finger (index, thumb tucked) | Previous page |
| Hold up 3 fingers (index + middle + ring) | Autoplay on/off, or pause the voice |
| Open palm and move (while zoomed) | Pan |
| Pinch (thumb + index): spread / close | Zoom in / out |
| Hold fist 1 s | Reset zoom |

Keyboard: `←/→` pages, `+/-/0` zoom, `Space` autoplay (or pause the voice), `R` read aloud, `H` highlighter, `G` gestures, `F` fullscreen, `?` help.

## Highlighting

Press 🖍 or `H` in an open book, pick one of five colors and drag across the text. The highlight snaps to whole words. Tap a highlight to change its color or delete it, and press `Ctrl+Z` to undo. Highlights are saved with the book and included in `.studybook` files.

On photos, scans and older books the words are first recognized on your device, which takes a few seconds per page. Away from any text, dragging marks a rectangle.

## Voice reading

Press 🔊 or `R` in an open book. Change the tone, voice and speed while it reads; `⚙` hides these settings to leave more room for the book.

- **Tones:** Natural, Calm, Cheerful, Teacher, Storyteller, Energetic, Serious and Bedtime. They work with every voice, because each one is a mix of speed, pitch, loudness and pauses.
- **Voices:** come from your browser and your device. Voices “on this device” work offline and keep the text private. “Online” voices sound more natural (Microsoft Edge has the most), but they send the text being read to their provider, so they are only used if you choose one.
  More voices on Windows: Settings → Time & language → Speech → Add voices, then restart the browser.
- **Photos, scans and books made before this feature** have no stored text. It is recognized on your device the first time a page is read, which takes a few seconds, and then saved. This works for printed English text, not for handwriting.

## How it works

| Part | Tech |
|---|---|
| UI | React + TypeScript + Vite + Tailwind CSS |
| Storage | IndexedDB via Dexie |
| PDF | pdf.js renders each page to an image |
| DOCX | docx-preview → HTML, sliced into pages at paragraph boundaries |
| PPTX | Built-in renderer (`src/import/pptxRender.ts`): theme colors, masters/layouts, text, shapes, pictures, tables |
| Flipbook | StPageFlip (`page-flip`) |
| Gestures | MediaPipe Gesture Recognizer (WASM + model bundled in `public/mediapipe`). Logic lives in `src/gestures/gestureEngine.ts` |
| Voice | The browser's Web Speech API. Tones live in `src/voice/tones.ts` |
| Text to read | Saved with each page during import. Pictures are recognized with tesseract.js (bundled in `public/ocr`) |
| Highlights | Word positions saved during import or found by tesseract.js. Selection logic lives in `src/highlight/select.ts` |
| Offline | `vite-plugin-pwa` service worker |

To tune gesture sensitivity, edit `TUNING` in `src/gestures/gestureEngine.ts`. To change or add a tone of voice, edit `TONES` in `src/voice/tones.ts`.

`npm run samples` (re)creates the example files in `samples/`.
