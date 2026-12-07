# BEAN LYF Pet Life and Transparent Companion

## What this milestone adds

Pet Life is a local companion-life layer shared by every saved companion identity. It is not a hosted service and does not require an account.

### Implemented in this milestone

- **Needs and emotions:** fullness, energy, fun and freshness values. The displayed mood is derived from these needs.
- **Care and activities:** pet/greet, feed, play, nap/wake, clean, train and celebrate actions update needs, bond, experience, activity, memories and diary entries.
- **Gentle offline progression:** needs decay slowly and are capped to a maximum of 12 hours of catch-up when the profile is next opened. A companion cannot die, be deleted or enter a permanent fail state because the owner was away.
- **Daily rhythm:** owners can choose wake hour, bedtime and play duration. The app derives a quiet-time, morning-hello or adventure phase using the device's local clock. It is descriptive and does not force actions.
- **Friendship:** two saved companions can visit. Friend links and affinity are recorded on both desktop profiles.
- **Growth:** shared activities grant experience and levels. A crown unlocks at level 3 and a backpack at level 5.
- **Starter accessories:** cap, glasses, scarf and bow are available from the beginning; unlocked accessories can be equipped or removed.
- **Home themes:** cozy, meadow, moonlit, sunny and rainy themes can be selected and are saved in the local profile.
- **Memory and diary:** meaningful actions are stored locally. The memory list is bounded to the latest 40 entries and the diary to the latest 90 entries.
- **Personality-led reactions:** the owner's free-text personality is analysed locally into simple traits. The existing floating companion behaviour controller chooses matching idle and interaction reactions. This is deterministic keyword-based behaviour, not a claim of natural-language emotional understanding.
- **Transparent desktop pet:** Tauri creates the floating window with native transparency and no native shadow. The companion surface, app root, name, speech and control surfaces are forced transparent in CSS. The main BEAN LYF application retains its regular dark-glass UI.

### Persistence

The desktop application stores Pet Life profiles in a new SQLite table keyed to the existing companion ID. The migration is additive and uses `CREATE TABLE IF NOT EXISTS`; it does not rewrite or delete existing companion records. Browser preview uses a companion-keyed localStorage record.

### Pet Home and play space

- **Illustrated room:** a separate Pet Home page renders a lightweight 2D room using local CSS and inline artwork, with the selected home theme.
- **Furnishings:** bed, rug, window, plant, lamp and shelf can be placed or removed. The layout is saved per companion.
- **Interactive toy box:** ball, feather wand, puzzle box, plush friend and bubbles each change needs and bond by a different amount.
- **Play progress:** toy sessions update play count, favourite/recent toy, experience, memories and the diary.
- **Reduced motion:** room idle and toy motion respect the system reduced-motion preference.
- **Window separation:** this room exists only in the main app. It does not add a box or background to the always-transparent floating desktop companion.
- **Profile compatibility:** the Pet Life JSON decoder supplies defaults for new room/toy fields so older local profiles can be opened without a destructive migration.

## Honest boundaries

This is a working first layer, not the final simulation or complete animation asset pack.

- Accessory selection and unlocks are saved, but character-specific clothing meshes/layers and artwork have not been created yet.
- The Pet Home room is a lightweight illustrated 2D scene with fixed furniture positions, not a freely walkable 3D space. Furniture can be toggled in and out; free dragging and rotation are future work.
- Toy buttons update the saved Pet Life state and trigger a small scene animation. Physics-based toy movement, pet navigation/pathfinding, and character-specific play cycles remain future work.
- Routine phases are shown, but scheduled autonomous actions/notifications are not enabled.
- The diary records actions from the app; it is not an AI-generated daily narrative.
- Voice input, speech output, sound effects, and OS activity awareness are not included. They should be separate, opt-in integrations with local processing and clear privacy controls.
- Real Windows transparency and packaged behaviour must still pass the Windows runner and an on-device visual check; CSS/native configuration alone cannot prove every desktop compositor will render identically.

## Next expansion

Reuse the same local Pet Life schema and behaviour contract for the remaining animal, magical plant and living-tree categories. Add category-specific valid actions and animation assets without replacing the owner's selected personality or existing companion identity.
