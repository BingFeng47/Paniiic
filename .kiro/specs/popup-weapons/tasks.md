# Implementation Plan: popup-weapons
## Overview
Rules first, then the bots, then the views, then polish. After task 6 the feature is playable:
plain pop-ups break, trick pop-ups are armoured, the weapon shows over the browser and pointer
mode works. Tasks 7–9 add the damage marks, sounds and hints. Read `design.md` first, and
`.kiro/steering/game-balance.md` before touching `src/game/balance/` or the bots.
Run `npm test` before starting; it should pass (1,723 tests on 2 Dec).
## Tasks
- [x] 1. Types and pointer mode
  - [x] 1.1 Extend the economy and ad types
    - `holstered`, `adPointer`, the `holster`, `adPointer` and `adHammer` commands,
      `weaponHolstered`, `gunFired.front?`, KbReason `adDestroyed` in `economyTypes.ts`;
      `damage`, `burnUntilTick` and the four ad events in `adTypes.ts`; `createEconomyState` and
      `openAd` set the new fields
    - Update the `Ad` and Economy_State factories in `tests/helpers/` and any inline literals the
      type-check lists
    - _Requirements: 1.1, 3.1, 15.1_
  - [x] 1.2 Holster, equip and switch in `src/game/economy/shop.ts`; `holster` and `adPointer` in
    `applyInputs`; the holstered early return in `src/game/hammer.ts`; no saw, flame or gun while
    holstered in `weaponSystem`
    - _Requirements: 1.2, 1.3, 1.4, 1.5_
  - [x] 1.3 `adInputSystem` ignores `adClick` while In_Hand
    - Shipped tests that click ads in a Run with economy systems send `holster` first:
      `economyProperties`, `stats`, `downloadRate`, `bossTrigger`, `hatch`,
      `adPressureProperties`. List each one in the task notes
    - _Requirements: 2.1, 2.2, 2.3_
  - [x] 1.4 Tests: holster, equip and switch cases in `tests/game/economy/equip.test.ts`;
    holstered fires nothing; `adClick` ignored In_Hand and resolved Holstered or without economy
    - _Requirements: 1.1–1.5, 2.1–2.3_
- [x] 2. Ad damage rules
  - [x] 2.1 Create `src/game/ads/adDamage.ts`: `isPlainAd`, `adHpOf`, `adTargetAt`,
    `isShielded`, `adsInCone`, `strikeAd`
    - _Requirements: 3.2, 3.3, 4.1, 4.2, 9.1_
  - [x] 2.2 Write `tests/game/ads/adDamage.test.ts`
    - Target walk by id, edges included; the shield stops the walk; cone overlap, Shielded Ads
      left out; Armoured_Ads deflect; destroy removes the Ad and an Interrupter's pause source
    - _Requirements: 3.2, 3.3, 4.1, 4.2, 9.1_
- [x] 3. Weapons on the `ads` Front
  - [x] 3.1 Create `src/game/economy/adWeapons.ts` (`frontOf`, `hammerAds`, `sawAds`, the ads
    gun shot, the ads flame cone, `burnAds`) and wire it into `weaponSystem`
    - Fuel, latch and gun rate limit stay shared; non-finite points ignored; every number read
      from a balance table
    - _Requirements: 4.3, 4.4, 5.1, 5.2, 5.3, 6.1, 6.2, 7.1, 7.2, 7.3, 8.1, 8.2, 8.3, 15.1, 15.3_
  - [x] 3.2 Wallet `adDestroyed` reward and stats `adsClosed`
    - _Requirements: 9.2, 9.3, 9.4_
  - [x] 3.3 Example tests in `tests/game/economy/adWeapons.test.ts`
    - 3 hammer hits (2 with the heavy head); 6 bullets (3 with the .50 cal); saw and flame
      timings with Burn; a destroyed Interrupter resumes the download; a lane swing blocks an
      ads swing on the same Tick; lane first when both pointers are down
    - _Requirements: 5.1–5.3, 6.1, 7.1–7.3, 8.1–8.3, 9.1–9.4_
  - [x] 3.4 Properties 1–7 in `tests/game/economy/popupWeaponsProperties.test.ts`
    - _Requirements: 1.5, 2.1, 3.4, 4.4, 5.3, 9.1–9.4, 15.2_
- [x] 4. Bots
  - [x] 4.1 `holster` before `adClick` and re-equip before hunting in
    `tools/mcp-sim/src/policies.ts` (`tests/helpers/bots.ts` only hunts zombies and needs no change)
    - Update `tests/tools/mcp-sim/policies.test.ts` and `runBot.test.ts` to the new command
      lists; note each change
    - Run `npm run sim:check` before and after; report each Balance_Target's old and new value
    - _Requirements: 14.1, 14.2, 14.3_
- [x] 5. Checkpoint
  - Run `npm run typecheck`, `npm test` and `npm run sim:check`; ask the user if questions arise.
- [x] 6. The weapon over the browser front
  - [x] 6.1 Move the cursor drawing from `laneView.ts` into `src/render/weaponCursor.ts`
    (`drawWeaponCursor`) with no visual change
    - `weaponFiring` and `heldSound` treat holstered as no weapon; the Lane_View draws no cursor
      and sets `is-holstered` while holstered; `onPointerMove` takes `down` from `buttons`; lane
      gun effects skip `gunFired` with `front`
    - _Requirements: 1.8, 10.2, 10.5_
  - [x] 6.2 Create `src/render/weaponOverlay.ts` and its CSS; register it last in
    `src/dialup/sessionRegistry.ts`
    - `sessionRegistry.ts` has uncommitted TEMP dev-testing lines from the team: add the view to
      the `views` list only and leave those lines untouched
    - Capture-phase input on `document`, `onField`, queued `adHammer` and `holster`, batched
      `adPointer`, prevented context menu, Esc outside text fields, `is-weapon-cursor` on the
      desktop element, the shared cursor and its own flame, sparks and gun effects
    - _Requirements: 1.6, 1.7, 1.8, 2.4, 10.1, 10.2, 10.3, 10.4, 10.5, 10.7_
  - [x] 6.3 Break-apart shards on `adDestroyed`
    - _Requirements: 10.6_
  - [x] 6.4 Shop_Tray lights no weapon slot while holstered
    - _Requirements: 1.8_
  - [x] 6.5 Render tests for 6.1–6.4
    - Existing `laneView` cursor tests pass unchanged after the move
    - _Requirements: 1.6, 1.7, 1.8, 2.4, 10.1–10.7_
- [x] 7. Damage marks
  - [x] 7.1 Create `src/render/browser/adDamage.ts` (`stepAdDamage`, `drawAdMarks`) with its
    timings in `AD_DAMAGE_TUNING`
    - _Requirements: 11.2, 11.3, 11.4, 11.5, 11.6, 15.3_
  - [x] 7.2 `canvas.ad-damage` on Plain_Ads in `adDom.ts`; `adLayer.update(state, damage)`
    redraws changed or animating marks; the Browser_View holds and steps the state
    - _Requirements: 11.1, 11.6_
  - [x] 7.3 Tests: event folding, cut polylines split on gaps, hole cooling, scorch easing,
    caps, the canvas only on Plain_Ads, drawing with the recording context
    - _Requirements: 11.1–11.6_
- [x] 8. Sounds
  - [x] 8.1 `metalDing`, `adCrack` and `adShatter` in `browserSounds.ts`; `adSwing` plays
    `hammerWhiff`; the ding gap
    - _Requirements: 12.1, 12.2, 12.3, 12.4_
  - [x] 8.2 Tests: event mapping, one ding per gap, every recipe inside its window
    - _Requirements: 12.1, 12.2, 12.4_
- [x] 9. Guide
  - [x] 9.1 `armour` Hint row and `adDeflected` trigger; `armour` and `clutter` copy; guide lines
    - Load `.kiro/steering/retro-copy.md` for the copy; update the Hint_Table tests to include
      `armour`
    - _Requirements: 13.1, 13.2, 13.3_
- [x] 10. Checkpoint
  - Run `npm run typecheck`, `npm test` and `npm run build`; ask the user if questions arise.
- [x] 11. Docs and playtest
  - [x] 11.1 Update `docs/game-design.md` sections 6, 7, 8 and 9, the `README.md` controls
    table, the `docs/roadmap.md` design coverage rows, and the `add-weapon` and `add-ad`
    skills; add a dated note to `docs/kiro-log.md`
    - _Requirements: 13.2, 16.1, 16.2, 16.3_
  - [ ] 11.2 Run the `playtester` agent for a smoke run
    - A plain pop-up cracks and breaks in 3 hammer hits; a trick pop-up dings and shows the
      `armour` hint; right-click gives the pointer and its ✕ closes; 1 brings the hammer back;
      the saw cuts, the flame lights the corners and chars, the gun's holes cool; a destroyed
      Interrupter resumes the download
    - _Requirements: 10.2, 11.2–11.5, 12.1, 13.1_
- [x] 12. Final checkpoint
  - Run `npm run typecheck`, `npm test`, `npm run build` and `npm run sim:check`; ask the user
    if questions arise.
## Task notes (2 Dec)
- 1.1: the `Ad` literals in `bandwidth`, `closePatterns`, `hatch`, `economyExamples`,
  `adGeometry`, `adLayer` and `downloadPanel` tests gained `damage: 0, burnUntilTick: null`.
- 1.3: tests that click pop-ups in a Run with economy systems now send `holster` first through
  `pointerClick` in `tests/helpers/bots.ts`: `stats`, `hatch`, `bossTrigger`, `downloadRate`,
  `adPressureProperties`, `economyProperties`. `killerBot` takes its weapon back when holstered.
  `economyProperties` Property 3's shop model gained `holstered` and the switch-while-holstered
  rule.
- 3.4: the first generator never broke a pop-up in 60 runs. It now aims mostly inside live
  pop-ups, and Property 4 asserts that destroys, deflects and closes all occur.
- 4.1: `policies.test.ts` and `runBot.test.ts` allow `equipWeapon` and `holster` as player
  commands. `sim:check` (competent, 20 seeds) before → after: win rate 0.85 → 0.80, median win
  194.50 → 195.71 s, saw 82 → 82 s, flamethrower 129 → 129 s, shop choice 642 → 669 KB (WARN
  both), critical in plot turn 2 0.15 → 0.30 (WARN both), boss arrives 0.59 → 0.56. Same PASS /
  WARN set before and after. The two WARNs were there before this spec.
- 6.2: `session.test.ts` pins the view count; it now expects 5 views. `sessionRegistry.ts` keeps
  the team's TEMP dev-testing lines untouched.
- 7.2: the Ad_Layer ignores a pointerdown that names a non-primary button, so a right-click to
  holster over a fake button never springs it.
- 8.1: the hammer whiff over the browser plays on a miss only; a hit plays the crack or the ding,
  like the lane's thud and whiff.
- 9.1: `hintTable.test.ts` expects ten hints with `armour`; `copy.test.ts` has the new README
  lines.
- 11.2: not done. The Playwright MCP tools were not available to the sub-agent, so no
  real-browser run happened. `tests/render/popupWeaponsFlow.test.ts` drives the real views and
  systems with DOM events in jsdom instead (hammer break, saw break, armour and pointer mode,
  Esc and the fake button), but it cannot check the look or the sound.
- 12: `economyProperties` Property 3 failed once on a random seed, for two blocker buys on one
  Tick. The same counterexample also fails on the code before this spec, so it is an existing
  gap in the shop model, not part of this spec. Replay: seed -745135155, path
  "581:5:1:0:0:3:0:3:2:4:5:5:4:4:5".
## Notes
- The deadline is 4 Dec. Tasks 1–6 are the playable core; 7–9 can ship a day later if needed.
- No new balance keys: Ad_HP comes from the tank, and the flame cone reuses `flameReach`.
- Never weaken a failing test; update it to the new rule only where this spec changes the rule,
  and say so in the task notes.
## Task Dependency Graph
```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1"] },
    { "id": 2, "tasks": ["1.4", "2.2", "3.1"] },
    { "id": 3, "tasks": ["3.2", "4.1"] },
    { "id": 4, "tasks": ["3.3", "3.4"] },
    { "id": 5, "tasks": ["5"] },
    { "id": 6, "tasks": ["6.1", "6.4", "7.1", "8.1"] },
    { "id": 7, "tasks": ["6.2", "7.2", "8.2", "9.1"] },
    { "id": 8, "tasks": ["6.3", "7.3"] },
    { "id": 9, "tasks": ["6.5"] },
    { "id": 10, "tasks": ["10"] },
    { "id": 11, "tasks": ["11.1"] },
    { "id": 12, "tasks": ["11.2"] },
    { "id": 13, "tasks": ["12"] }
  ]
}
```
