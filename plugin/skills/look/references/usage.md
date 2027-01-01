# Configuration and extraction

The skill tries Spotlight first and uses `extract` when Spotlight has no text for a
screenshot. The bundled launcher can also select the newest image by itself, without
Spotlight. This page describes that launcher.

The configuration is a small JSON file at
`$XDG_CONFIG_HOME/haikrew/look.json`, or `~/.config/haikrew/look.json` when XDG is
unset. `--config PATH` selects a different file for one invocation. It is shared
by the CLI and skill, separate from Claude's mod-only settings store so Codex can
use it too.

```json
{
  "model": "auto",
  "screenshot_location": "~/Screenshots",
  "lookback_minutes": 10,
  "apple_intelligence": "auto"
}
```

For Claude Code, replace the Codex directory below with the installed Look skill directory. The plugin includes the same runtime.

```sh
node ~/.codex/skills/look/runtime/scripts/look.mjs config --location ~/Screenshots --lookback 5
node ~/.codex/skills/look/runtime/scripts/look.mjs :sonnet -- 'Why is this button disabled?'
node ~/.codex/skills/look/runtime/scripts/look.mjs --file '/path/to/older screenshot.png' -- 'What failed?'
node ~/.codex/skills/look/runtime/scripts/look.mjs config --model auto --apple-intelligence off
```

The model names are host-specific. `sonnet` is a Claude example, not a Codex
model. In Codex use a model advertised by that session; a config can be shared
only when the chosen model works in both hosts. Flags override config, which
overrides defaults. A malformed config is an error and is not silently replaced.

Discovery examines only the configured directory's immediate regular image
files. It excludes symlinks, future timestamps, stale files, and images larger
than 50 MiB. It chooses the newest eligible file, with a stable tie-breaker.
Supported extensions: PNG, JPEG, HEIC, TIFF, BMP, GIF, WebP. Decode support still
depends on the installed ImageIO codecs. Animated images use their first frame.
Explicit files bypass the age filter but retain type and size checks. No screen
recording, folder watcher, background daemon, or network request is installed.

Apple extraction requires macOS and a Swift toolchain (Xcode or Command Line
Tools). Vision performs OCR, barcode detection, classification, and rectangle
detection locally. Foundation Models is optional: on macOS 26+ with a compatible
SDK and an available Apple Intelligence model, it summarizes bounded OCR evidence
locally. Otherwise extraction reports why that stage was unavailable. It does
not represent that summary as verified visual understanding. The CLI bounds the
helper's execution time and output; the native helper marks truncated evidence.

Apple references:

- [Vision](https://developer.apple.com/documentation/vision)
- [Recognizing text in images](https://developer.apple.com/documentation/vision/recognizing-text-in-images)
- [Foundation Models availability](https://developer.apple.com/documentation/foundationmodels/systemlanguagemodel/availability-swift.property)

The main command prints selection metadata only. `extract` prints image evidence
and belongs in the visual agent's context. This separation is implemented by the
CLI and instructed by the skill; it cannot intercept images a user directly
attaches to the main conversation. OCR still consumes text tokens when a worker
reads it, and opening pixels in a worker still consumes that worker's image
tokens. The benefit is keeping that evidence out of repeated crewboss turns.
