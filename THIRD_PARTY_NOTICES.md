# Third-party notices

## HEIC/HEIF preview — heic-to 1.6.7

Civil uses `heic-to@1.6.7` to decode HEIC/HEIF images in the browser when the browser's native image decoders cannot open them.

- **Package:** `heic-to@1.6.7`
- **Copyright / author:** Hopper Gee
- **License:** GNU Lesser General Public License v3 (the upstream license text permits version 3 or any later version; npm metadata identifies the package as `LGPL-3.0`).
- **Exact upstream source:** https://github.com/hoppergee/heic-to/tree/v1.6.7
- **Package listing:** https://www.npmjs.com/package/heic-to/v/1.6.7
- **License texts:** [GNU LGPL v3](licenses/HEIC-TO-LGPL-3.0.txt) and [GNU GPL v3](licenses/GPL-3.0.txt). LGPL v3 section 4(b) requires the Combined Work to be accompanied by copies of both license documents.

### Embedded decoder components

The exact `v1.6.7` upstream source identifies its CSP-compatible Emscripten decoder as built from:

- **libheif 1.23.7** — GNU LGPL v3; source: https://github.com/strukturag/libheif/tree/v1.23.7
- **libde265 1.0.16** — GNU LGPL v3; source: https://github.com/strukturag/libde265/tree/v1.0.16

The version information is recorded in the upstream generated file `src/lib/libheif-without-unsafe-eval.js` at tag `v1.6.7`. The upstream `esbuild.mjs` bundles the worker and decoder into the published JavaScript module. The corresponding upstream source/build materials must remain available with the release materials; these links identify the exact upstream tags, but this notice alone is not a substitute for a complete LGPL corresponding-source offer.

### How Civil uses the package

- Civil first attempts native browser decoding.
- Only after native decoding of a HEIC/HEIF image fails does Civil dynamically import `heic-to/csp`.
- The converted JPEG is used for preview and image-dimension handling only. The original uploaded HEIC/HEIF Blob remains the original Asset.
- The package is intended to stay outside the initial application load. The final production build must confirm the actual split chunk and its delivery/caching behavior.

### LGPL distribution review — not yet a declaration of full compliance

Before distributing a production build, the release process must verify and document all applicable LGPL v3 section 4 conditions, including:

1. A prominent notice that Civil uses `heic-to` and that the library is covered by LGPL v3.
2. Copies of both the GNU GPL v3 and GNU LGPL v3 license documents (provided above).
3. If Civil displays copyright notices during execution, inclusion of the relevant library copyright notices and directions to both license texts.
4. A valid section 4(d) route for the Combined Work: either the Minimal Corresponding Source plus Corresponding Application Code in a form and under terms that permit relinking with a modified library, or a suitable shared-library mechanism that meets the license's requirements.
5. Availability of the exact corresponding source and any required build scripts for the shipped decoder version.
6. Review of the final Vite production output and PWA service-worker behavior to determine whether the decoder is delivered as a separately replaceable module. A source-level dynamic import alone is not proof that section 4(d)(1) is satisfied.

The Civil repository is publicly readable but currently has no repository-wide license grant. Public visibility alone does not grant recipients permission to modify or relink Civil application code. Do not assume section 4(d)(0) is satisfied unless the required application-code permissions and source delivery are deliberately established. The legal interpretation of the browser-module arrangement under section 4(d)(1) remains to be confirmed before release.

This notice is an engineering compliance record, not legal advice or a certification of LGPL compliance.
