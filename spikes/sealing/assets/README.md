# Certificate font

`Inter-Regular.ttf` is the unmodified Inter 4.0 regular font from
[the upstream release](https://github.com/rsms/inter/releases/tag/v4.0), archive
member `extras/ttf/Inter-Regular.ttf`. Its SHA-256 is
`64f8be6e55c37e32ef03da99714bf3aa58b8f2099bfe4f759a7578e3b8291123`.

The [SIL Open Font License](LICENSE.txt) permits redistribution and embedding.
Keeping the font here lets certificate stamping and its unit tests run without
Python, a system font installation or a network download. The Chromium setup
uses the same Inter 4.0 release in OTF form. This entire spike remains excluded
from the API image.

The certificate embeds a subset through `@pdf-lib/fontkit`; the tests cover
Latin extensions and Cyrillic, measured-width wrapping and explicit rejection
of an unsupported glyph. This font is not a universal script fallback.
