# Third-party notices

## Whale-girl sprites

The whale-girl character illustrations in `assets/whale-girl/` and the plugin
icon (`icon.webp`) are adapted from **dsh-whale-musume**:

- Project: <https://github.com/Sutera-Diffusus/dsh-whale-musume>
- Package: `dsh-whale-musume` 2.5.4
- License: MIT
- Copyright: © 2026 Sutera-Diffusus
- Source files (in `assets/generated/` of that project):
  - `dsh-whale-state-cool-shades.webp` → `steady-0.webp`
  - `dsh-whale-state-wink.webp` → `steady-1.webp`
  - `dsh-whale-state-meme-doubt.webp` → `slight-0.webp`
  - `dsh-whale-state-curious.webp` → `slight-1.webp`
  - `dsh-whale-state-meme-smile-pain.webp` → `wobbly-0.webp`
  - `dsh-whale-state-meme-sike.webp` → `wobbly-1.webp`
  - `dsh-whale-state-work-deadline.webp` → `nervous-0.webp`
  - `dsh-whale-state-meme-shock.webp` → `nervous-1.webp`
  - `dsh-whale-state-daily-melt.webp` → `panic-0.webp`
  - `dsh-whale-state-meme-cry.webp` → `panic-1.webp`

Changes made for this plugin: the images were cropped to their visible content,
scaled down to 224×224, re-encoded as WebP, and embedded into `client.js` as
base64 data URLs. The icon is a cropped, resized version of the `wink` sprite.
The project's own MIT license follows.

### Upstream MIT license

MIT License

Copyright (c) 2026 Sutera-Diffusus

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
