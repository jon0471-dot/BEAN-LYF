# BEAN LYF Living Character System — Collection 001

## Scope

This milestone establishes the reusable personality-to-behaviour foundation and defines the first twenty original starter characters:

- Humans: Arin, Theo, Amara, Marco, Daniel, Leo, Elias, Maya, Oliver, Ravi.
- Anime: Ren, Aiko, Haru, Yuna, Kai, Akira, Sora, Hana, Kenji, Hikari.

The character catalog reserves each character's PNG path and lists a shared animation vocabulary plus signature actions. It deliberately marks every artwork asset as `awaiting-artwork`. A character must not become an adoptable collection entry until its real artwork is supplied, validated and bundled.

## Personality drives behaviour

The Create Your Pet personality field remains owner-authored free text. The local behaviour engine extracts supported traits and selects a matching behaviour family:

- Curious: peek, investigate, tilt.
- Playful: bounce, wiggle, dance.
- Gentle: soft bob, slow blink, nuzzle.
- Shy: peek, glance, hide.
- Bold: proud pose, stretch, cheer.
- Affectionate: heart, nuzzle, wave.
- Silly: silly wiggle, laugh, tumble.
- Calm: breathe, slow blink, float.
- Energetic: hop, spin, dance.
- Sleepy: yawn, doze, stretch.
- Unmatched descriptions use a balanced fallback.

This first pass is deterministic and local. It does not call a cloud service or require a model. A seeded selector allows varied idle actions while keeping tests repeatable. User text is not rewritten or replaced; the derived trait only guides behaviour.

## Current runtime coverage

The floating desktop companion now:
- derives a primary behaviour family from its saved personality;
- reacts to petting / the Say hello control with a matching animation and message;
- performs a lightweight autonomous idle reaction while its window is visible;
- respects reduced-motion preferences.

The first implementation uses transform-based motion on the existing portrait/avatar element. It is an animation foundation, not a full character rig. Rich limb motion, facial rigging, lip-sync, walk cycles and character-specific skeletal animation require actual rigged/sprite assets and will be added in later passes.

## Shared animation vocabulary

All twenty characters are planned for: idle, blink, look-around, walk, run, jump, sit, sleep, wake, wave, laugh, cry, surprise, dance, pet reaction, celebrate, stretch, and fall-and-recover. Each has two signature actions in the catalog. Personality behaviour can select additional compatible actions at runtime.

## Asset requirements before collection activation

For every character, supply a transparent PNG at the reserved path:

- `app/public/creatures/collection-001/humans/<id>.png`
- `app/public/creatures/collection-001/anime/<id>.png`

The source art should be a complete, centered character with a clean silhouette. Validate alpha transparency, dimensions, file size, licensing/originality and visual consistency. Static PNG artwork can use the current CSS motion foundation; genuine frame animation or skeletal animation needs separate approved sprite sheets or rigged assets.

## Next expansion

After Collection 001 is reviewed, reuse the same personality engine for animal, magical plant and living tree categories. Keep the personality system category-neutral: species/category profiles may constrain which actions are valid, while the owner's chosen personality controls the style, frequency and selection of those actions.
