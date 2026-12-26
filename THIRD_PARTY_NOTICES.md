# Third-party notices

piezo is under the [MIT license](LICENSE). What it carries from others keeps its own license, listed here with the notices those licenses ask to pass on. This file, the license and the texts in [`licenses/`](licenses) are in both published images: in `/srv` of the page's (a running piezo serves this file at `/THIRD_PARTY_NOTICES.md`) and in `/app` of the backend's.

## In the audio engine (`engine.wasm`)

| What | License | Notice |
|------|---------|--------|
| [Faust libraries](https://github.com/grame-cncm/faustlibraries): filters, oscillators, noises, delays, smoothers | [STK 4.3](licenses/STK-4.3.txt), MIT-style | Copyright (C) 2003-2019 Julius O. Smith III; Copyright (C) 2020 Oleg Nesterov; Bart Brouns, Stéphane Letz, Jonatan Liljedahl, Dario Sanfilippo, Romain Michon |
| Faust libraries: `maths.lib`, `envelopes.lib` and the other parts by GRAME | LGPL 2.1 or later, with an exception that lets programs generated from them be distributed under any terms | Copyright (C) 2003-2016 GRAME, Centre National de Création Musicale |
| Faust libraries: `jpverb` (Reverb) | [MIT](#mit-license) | Julian Parker, with changes by Till Bovermann |
| Faust libraries: `lowpassLadder4` (Ladder filter) | [MIT](#mit-license) | Dario Sanfilippo |
| Faust libraries: `polyblep_square` | [MIT](#mit-license) | Jacek Wieczorek |
| C library of [Emscripten](https://emscripten.org), from musl | [MIT](#mit-license) | Copyright © 2005-2020 Rich Felker, et al. |

## In the page

| What | License | Notice |
|------|---------|--------|
| [Geist and Geist Mono](https://github.com/vercel/geist-font) fonts | [SIL Open Font License 1.1](licenses/OFL-1.1-Geist.txt) | Copyright 2024 The Geist Project Authors |
| JavaScript packages | Each its own | Collected by the build of the page, served at `/licenses/packages.md` |

## In the backend

| What | License | Notice |
|------|---------|--------|
| [LAION's CLAP](https://huggingface.co/laion/clap-htsat-unfused), checkpoint `clap-htsat-unfused`: only in the images that carry the search by description | [Apache 2.0](licenses/Apache-2.0.txt) | LAION. Changed: exported to ONNX by `backend/scripts/export_clap.py` |
| Audio features in `backend/app/clap/mel.py`, adapted from [Transformers](https://github.com/huggingface/transformers) | [Apache 2.0](licenses/Apache-2.0.txt) | Copyright 2023 The HuggingFace Inc. team. Changed: rewritten on NumPy for this model alone |
| Python packages | Each its own | In the `*.dist-info` folder of each, under `/app/.venv` |

## MIT license

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
