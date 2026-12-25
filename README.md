# PrinCube Studio

**A modern drag & drop editor for the [PrinCube](https://www.princube.com/) handheld colour inkjet printer. It runs from the printer itself.**

*[Česky níže ↓](#česky)*

![Editor](docs/editor-en.png)

The stock PrinCube app is form-based and fiddly. PrinCube Studio replaces it with a WYSIWYG editor: the canvas *is* the 14.3 mm print strip, and what you see is what gets printed. The app is a static web app installed on the printer at `http://<printer>/v2/`. It works offline from a computer or a phone (desktop browsers and iPhone Safari), and the original app at `/` stays untouched as a fallback.

## Features

- **Editor**
  - Drag & drop editing: move, resize and rotate objects, with snapping, alignment, layers, locking and multi-select.
  - Undo/redo, keyboard shortcuts and paste from the clipboard.
- **Text**
  - Edit text in place on the canvas, using bundled fonts with full Latin-Extended (Czech) support.
  - Outline, letter spacing and stretch.
  - "Fit to strip height".
- **Handwriting mode**
  - For long text in a school-script font, set in blue "ink".
  - Automatic line balancing (1–3 lines) and fill-to-height.
- **Images, logos and photos**
  - Manual crop like in Photoshop, with ratios and rule-of-thirds.
  - Auto-trim margins and flip.
  - Brightness, contrast and saturation.
  - Background removal (colour key).
  - Convert to one colour, with or without shading.
- **Emoji palette**
  - About 1,850 emoji, either Apple/system emoji rasterised from the device font or Twemoji.
  - Search in English and Czech.
- **QR codes and barcodes**
  - QR codes for text/URL, Wi-Fi, phone, e-mail and SMS.
  - Barcodes: CODE128, EAN-13, EAN-8, UPC-A, CODE39 and ITF-14.
- **Variables and series**
  - Variables: `{n}`, `{datum}`, `{datum+30}`, `{cas}` and more.
  - Number series printed as separate jobs or combined into one.
- **Jobs and storage**
  - Multiple jobs as tabs, switched by the printer's button.
  - Projects are stored on the printer and shared between devices, with a gallery of saved jobs and templates.
- **Remote start**
  - Optional printing without pressing the printer's button. The printer is "armed" from the app and prints as soon as you move it.
  - Two modes: a single print, or a series.
- **Length compensation**
  - Corrects prints that come out shorter or longer than designed.
  - Measure the bundled 100 mm ruler and the app computes the correction.
- **Printer settings**: chip width, colour order, C/M/Y calibration, DPI, density and more, with explanations.
- **Languages**: English and Czech. The language is detected from the browser and can be switched with the CZ/EN button.

| Handwriting mode | Emoji palette |
|---|---|
| ![Handwriting](docs/handwriting-en.png) | ![Emoji](docs/emoji-en.png) |

## How it works

- **No firmware changes.**
  - The app uses the printer's own image converter (`/js/workers/mbc/mbc-m.js`, WebAssembly), so the output is identical to the stock app.
  - It uses the same upload protocol (`/cgi-bin/upload` in 128 KB chunks, `N.mbd` files).
- **Two small shell CGI scripts** are added:
  - [`cgi/prj`](cgi/prj) stores projects in `/root/mb_ser/prj`.
  - [`cgi/remote`](cgi/remote) and [`cgi/remote_loop.sh`](cgi/remote_loop.sh) provide the optional remote start.
- **How remote start works.** The firmware exposes a simulated button press: `echo 1 > /sys/mb/ctrl` behaves like the physical button and loads the next job into memory, while `echo 2` re-arms the job already loaded. One press keeps the printer ready for only about 0.8 s, so a small loop keeps re-arming it until the printer moves.

## Install on the printer

Requirements: Node.js 18+ and a PrinCube on your network. By default the printer runs its own hotspot at `192.168.44.1`.

```bash
npm install
./deploy.sh                 # printer at 192.168.44.1 (printer hotspot)
./deploy.sh 192.168.1.50    # or any IP
```

Then open `http://<printer>/v2/`.

What `deploy.sh` does:
- Builds the app.
- Uploads it through the printer's own `/cgi-bin/upload`.
- Unpacks it into `/root/mb_ser/v2`.
- Installs the CGI scripts.
- Adds mime types for fonts to `httpd.conf`.
- Backs up projects stored on the printer to `~/princube_backup/projekty/`.

The tool uses the stock firmware's `cmd=eval` endpoint. To make the printer's IP the default, put `PRINTER_IP=…` into `.env.local`.

> The `--wifi` option re-installs a custom Wi-Fi client setup from a local backup (`~/princube_backup`). It is specific to the author's setup and is not part of this repository.

### Handwriting font

Handwriting mode is designed for the Czech school font **Školáček CE**, which is not included because its redistribution licence is unclear. Download it yourself, for example from fonts2u.com, and save it as `public/fonts/skolacek-ce.ttf` before running `deploy.sh`. Without it the mode falls back to another font.

## Development

```bash
echo PRINTER_IP=192.168.44.1 > .env.local
npm run dev                 # http://localhost:5199, proxies /cgi-bin, /prj and the converter to the printer
npm run build               # type-check + production build into dist/
```

Tests are Playwright scripts in `tests/`. Run them with `node tests/smoke.mjs`; the options are listed in `tests/_env.mjs`. Most tests need the dev server and a reachable printer.

### Adding a language

UI texts are written in Czech and passed through `tr('…')` in [`src/i18n.ts`](src/i18n.ts). Translations are dictionaries keyed by the Czech text, for example [`src/locales/en.ts`](src/locales/en.ts). Any untranslated text falls back to Czech, and `window.__i18nMissing` in the browser console lists it.

## Registration jig (optional)

[`jig/`](jig/) contains a parametric 3D-printable "registration window" (Python + trimesh/manifold3d) with ready STL files. The printer slides along a rail, so repeated prints land in exactly the same track, and marks show the top and bottom edges of the print stripe. **The printer dimensions in it are estimates from a photo**, so print the short test piece first and adjust `PRINTER_W` and `OFFSET` in `pasovac.py`.

## Disclaimer

This is an unofficial community project, not affiliated with or endorsed by the makers of PrinCube / MBrush. Installing it changes files on your printer; you use it at your own risk. Keep the stock app at `/` available as a fallback.

## License

[MIT](LICENSE). Bundled assets keep their own licences: Twemoji is CC-BY 4.0 and the fonts are OFL 1.1.

---

## Česky

**PrinCube Studio** je nový editor pro ruční inkoustovou tiskárnu PrinCube s ovládáním drag & drop. Běží přímo v tiskárně na adrese `http://<tiskárna>/v2/` a funguje z počítače i z mobilu bez internetu. Plátno odpovídá tiskovému pásu 14,3 mm, takže co vidíš, to se vytiskne. Původní aplikace zůstává beze změny na `/`.

![Editor](docs/editor-cs.png)

**Co umí:**
- **Objekty:** text, psaní školním písmem, emoji (Apple i Twemoji), obrázky, loga a fotky.
- **Úpravy obrázků:** ruční ořez, automatický ořez okrajů, odstranění pozadí, převod na 1 barvu.
- **Kódy a série:** QR kódy, čárové kódy, proměnné a číselné řady.
- **Úlohy a projekty:** více úloh najednou, projekty a galerie uložené v tiskárně.
- **Tisk:** vzdálené spuštění bez tlačítka, kompenzace délky tisku podle měřicího pásu, kompletní nastavení tiskárny.
- **Jazyk:** čeština i angličtina, přepíná se tlačítkem CZ/EN.

**Instalace:**
1. Spusť `npm install`.
2. Spusť `./deploy.sh <IP tiskárny>`. Výchozí je hotspot tiskárny 192.168.44.1, stálou IP si můžeš uložit do `.env.local` jako `PRINTER_IP=…`.
3. Pro režim Psaní si sám stáhni font **Školáček CE** a ulož ho jako `public/fonts/skolacek-ce.ttf`.

Neoficiální projekt, který s výrobcem PrinCube nijak nesouvisí. Používáš ho na vlastní riziko.
