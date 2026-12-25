# Offline Subsetted Serif WebFont (`noto-serif-sc-sub.woff2`)

This directory stores the subsetted offline display-serif webfont bundled by
`atlas-engine/src/engine/build.mjs` into `assets/noto-serif-sc.<sha256_16>.woff2`
and declared as `"Atlas Serif SC"` in `../style.css`.

## License & Attribution

- **Font Family**: Noto Serif SC (`Version 2.02;241114204558;non-release`)
- **Copyright**: © 2017-2023 Adobe (`http://www.adobe.com/`)
- **Foundry / URL**: Adobe · `https://fonts.google.com/noto`
- **Designers**: Ryoko NISHIZUKA (kana & ideographs); Frank Grießhammer (Latin,
  Greek & Cyrillic); Wenlong ZHANG (bopomofo); Sandoll Communications, Soohyun
  PARK, Yejin WE & Donghoon HAN (hangul elements, letters & syllables)
- **Project Architects / Production**: Dr. Ken Lunde, Masataka HATTORI, Zachary
  Quinn Scheuren
- **License**: **SIL Open Font License, Version 1.1** (`http://scripts.sil.org/OFL`)

> This Font Software is licensed under the SIL Open Font License, Version 1.1.
> This Font Software is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR
> CONDITIONS OF ANY KIND, either express or implied. See the SIL Open Font
> License for the specific language, permissions and limitations governing your
> use of this Font Software.

Verified directly from the OpenType `name` table (`nameID` 0, 1, 4, 5, 8, 9, 10,
11, 13, 14) of `C:\Windows\Fonts\NotoSerifSC-VF.ttf` (`23.97 MB`, variable axis
`wght=200..900`, default `200`).

## Subset Details

- **Output**: `noto-serif-sc-sub.woff2`
- **Mode**: Static `wght=700` (chosen because variable `wght=400:700` exceeded
  the `600 KiB` / `614,400 byte` budget)
  - Variable `wght=400:700`: `749,496 bytes` (`731.93 KiB` / `749.50 KB`)
  - Static `wght=700`: `417,624 bytes` (`407.84 KiB` / `417.62 KB`) — **emitted**
- **Coverage**: `76` text files scanned across `atlas-engine/specs/`,
  `atlas-engine/src/`, `atlas-layers/`, `atlas-styles/`,
  `atlas-data/datasets/coastal-china/`, `coastal-cities/atlas/index.html`,
  `map-atlas/index.html`, and `index.html`, plus printable ASCII (`0x20–0x7E`)
  and CJK/scientific/currency punctuation.
  - `2,159` unique characters harvested
  - `2,146` codepoints present in source cmap and emitted (`2,581` glyphs)
  - `13` characters absent from `NotoSerifSC-VF.ttf` (`₀₁₂₃₄₅₆₇₈₉`, `⌕`, `▸`,
    `▾`) fall through cleanly to the CSS fallback stack.
- **Note**: Under CSS Fonts matching rules, elements requesting `font-weight: 600`
  or `700` with `var(--atlas-font-serif)` resolve directly to this `700` face
  without synthetic bolding.

## Reproduction

Requires Python with `fontTools` (including `varLib.instancer`) and `brotli`.

```bash
python atlas-engine/src/engine/browser/fonts/generate_fonts.py
```

Pass `--source <path>` or set `ATLAS_SOURCE_FONT` if `NotoSerifSC-VF.ttf` is
stored outside `C:\Windows\Fonts\NotoSerifSC-VF.ttf`.
