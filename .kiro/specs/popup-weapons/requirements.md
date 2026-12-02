# Requirements Document
## Introduction
Request, 2 Dec 2026: every weapon also works on the pop-up ads. The hammer cracks them, the saw
cuts lines into them, the flamethrower sets their corners on fire and chars them, and the machine
gun punches burning holes in them. Enough damage destroys a pop-up.
Decisions agreed with the user on 2 Dec:
- Only pop-ups with the plain ✕ can be destroyed. Trick pop-ups (decoy, hidden, swapped,
  countdown, confirm and runaway) and fake "DOWNLOAD NOW!!" buttons are armoured. A weapon hit
  on one plays a solid metal ding and does nothing else; the player must close it with the mouse
  pointer.
- A destroyable pop-up has the tank zombie's HP (6 by default). There is no health bar; the
  damage marks show how hurt it is.
- Right-click once or press Esc to put the weapon away and get the mouse pointer back.
- The weapon cursor and its effects are drawn over the browser front too, not only on the lane.
- Destroying a pop-up pays like closing it (+3 KB), and destroying an interrupter resumes the
  download.
- The balance bots keep closing pop-ups with the pointer and never attack them.
This spec changes shipped specs on purpose:
- `browser-front`: a click on a pop-up's controls only counts while the weapon is put away.
- `economy-weapons`: weapons can be put away; the saw, flamethrower and machine gun also fire
  over the browser front; `gunFired` can name the browser front.
- `player-guide`: one new hint and new copy for the clutter hint and the guide.
- `leaderboard`: a destroyed pop-up counts as a closed one for the score.
- `zombie-sim-mcp`: the bots put the weapon away before clicking a pop-up.
Where a shipped test pins an old rule, the test is updated to the new rule in the same task and
the change is named in the task notes. Tests are never weakened. `docs/game-design.md` sections
6, 7, 8 and 9 are updated at the end.
Out of scope: bots that attack pop-ups, team art for the damage marks, and any balance retune
beyond checking that `npm run sim:check` still passes.
## Glossary
Terms from earlier specs keep their meaning (Run, Tick, Ad, Clutter, Interrupter, Fake_Button,
Close_Pattern, Control, Lane_Cover, Page, Weapon, Active_Weapon, Economy_State, Hit_Box,
Lane_Pointer_Command, Burn, Fuel, Session_View, Ad_Layer, Lane_View, Hint_Table). New terms:
- **Pop-up**: the player's word for an Ad. Both words mean the same thing in this spec.
- **Plain_Ad**: a clutter or interrupter Ad whose Close_Pattern is `plain`. The only Ads a
  weapon can damage.
- **Armoured_Ad**: every other Ad: trick Close_Patterns and Fake_Buttons.
- **Ad_HP**: the damage that destroys a Plain_Ad: the tank's `hp` in the Run's lane balance.
- **Ad_Damage**: damage a Plain_Ad has taken so far, in [0, Ad_HP). Fractional.
- **Holstered**: the weapon is put away. The player has the plain mouse pointer and no weapon
  acts on either front. Also called pointer mode.
- **In_Hand**: an Economy_State exists and is not Holstered.
- **Holster_Command**: the input command `{ type: 'holster' }`.
- **Ad_Pointer_Command**: the input command `{ type: 'adPointer', x, y, down }` with the pointer
  in Screen px while it is over the game screen but not over the lane canvas.
- **Ad_Hammer_Command**: the input command `{ type: 'adHammer', x, y }`: a hammer press in
  Screen px off the lane canvas.
- **Front**: where a weapon acts this Tick: `lane` (the latest Lane_Pointer_Command is down) or
  `ads` (the latest Ad_Pointer_Command is down).
- **Shielded**: an Ad on the Page under an open Interrupter with a higher id, behind that
  Interrupter's modal shield.
- **Ad_Target**: the Ad a point hits: the highest-id Ad whose rectangle contains the point,
  edges included, unless an open Interrupter's shield covers the point first.
- **Ad_Cone**: the flame cone over the browser front, from the Ad_Pointer toward +x, with the
  lane's `flameReach` and `flameHalfAngleDeg`. Lane_Units equal Screen px at the default lane
  layout, so the cone looks and reaches the same on both fronts.
- **Deflect**: a weapon hitting an Armoured_Ad. It emits `adDeflected` and does nothing else.
- **Damage_Marks**: render-only marks drawn on a Plain_Ad where it was hit.
- **Weapon_Overlay**: a new Session_View that draws the weapon cursor and its effects over the
  browser front and turns pointer input there into commands.
## Requirements
### Requirement 1: Pointer mode
**User Story:** As a player, I want to put my weapon away with one click, so that I can click a
tricky pop-up's buttons with the normal mouse pointer.
#### Acceptance Criteria
1. WHEN a Run gets its Economy_State, THE Economy_State SHALL start with `holstered` false and
   the hammer In_Hand.
2. WHEN a Holster_Command arrives while a weapon is In_Hand, THE economy systems SHALL set
   `holstered` to true, clear the saw and machine-gun targets and emit `weaponHolstered`. A
   Holster_Command while Holstered SHALL change nothing.
3. WHEN an `equipWeapon` command names an owned weapon or a weapon is bought, THE economy
   systems SHALL set `holstered` to false, make that weapon the Active_Weapon and emit
   `weaponSwitched`. This includes an `equipWeapon` for the weapon that was active before
   holstering.
4. WHEN a `switchWeapon` command arrives while Holstered, THE economy systems SHALL take the next
   or previous owned weapon back in hand, or the only one when the player owns a single weapon,
   and emit `weaponSwitched`. Not Holstered, `switchWeapon` SHALL behave as today.
5. WHILE Holstered, THE game systems SHALL swing no hammer on either front and fire no saw,
   flamethrower or machine gun. Fuel SHALL refill as when not firing, and Data_Packets SHALL
   still be collected by hovering.
6. WHILE a Session runs, THE Weapon_Overlay SHALL send one Holster_Command on each right-button
   press anywhere on the game screen, lane canvas included, and SHALL prevent the browser's
   context menu there.
7. WHEN Esc is pressed during a Session and focus is not in a text field, THE Weapon_Overlay
   SHALL send one Holster_Command.
8. WHILE Holstered, THE Lane_View and the Weapon_Overlay SHALL show the normal mouse pointer
   and draw no weapon cursor, and THE Shop_Tray SHALL light no weapon slot.
### Requirement 2: Pop-up controls need the pointer
**User Story:** As a player, I want weapons never to press pop-up buttons, so that holding a
weapon can't trigger a trick button by accident.
#### Acceptance Criteria
1. WHILE a weapon is In_Hand, THE ad systems SHALL ignore every `adClick` command: no close, no
   stage change, no mistake and no fake-button penalty.
2. WHILE Holstered, or in a Run without an Economy_State, THE ad systems SHALL resolve `adClick`
   exactly as `browser-front` does today. A click on a pop-up's background is still a mistake.
3. THE ad systems SHALL resolve `adHover` the same way In_Hand or Holstered, so a runaway ✕
   still jumps away from a weapon cursor.
4. WHILE a weapon is In_Hand, a click on page content that is not an Ad (the real link, a window,
   the taskbar, the Shop_Tray) SHALL work as a normal click.
### Requirement 3: Which pop-ups break
**User Story:** As a player, I want plain pop-ups to break and trick pop-ups to be armoured, so
that weapons speed me up without making the close patterns pointless.
#### Acceptance Criteria
1. WHEN an Ad opens, THE ad systems SHALL give it `damage` 0 and `burnUntilTick` null.
2. THE Ad_HP SHALL be the tank's `hp` from the Run's lane balance, 6 by default, so tuning the
   tank also tunes the pop-ups.
3. WHEN a weapon hits an Armoured_Ad, THE game systems SHALL leave the Ad unchanged and emit
   `adDeflected` with the Ad id, the weapon and the hit point relative to the Ad.
4. FOR ALL Runs and Ticks, every Armoured_Ad SHALL have `damage` 0, and every Plain_Ad SHALL have
   `damage` in [0, Ad_HP).
### Requirement 4: Aiming at pop-ups
**User Story:** As a player, I want my weapon to hit the pop-up I see under the cursor, so that
aiming works the same as on the lane.
#### Acceptance Criteria
1. THE Ad_Target of a point SHALL be found by walking the Ads from the highest id down: the first
   Ad whose rectangle contains the point is the target, and an open Interrupter whose Page
   contains the point ends the walk with no target.
2. THE Ad_Cone SHALL hit every Ad whose rectangle overlaps the cone, using the same nearest-point
   test as the lane's `inFlameCone`, except Shielded Ads.
3. IF an Ad_Pointer_Command or an Ad_Hammer_Command has a non-finite coordinate, THEN THE game
   systems SHALL ignore it.
4. WHERE both the lane pointer and the Ad_Pointer are down in the same Tick, THE lane SHALL be the
   Front.
### Requirement 5: Hammer on pop-ups
**User Story:** As a player, I want to smash a plain pop-up with the hammer, so that it cracks
and breaks in a few hits.
#### Acceptance Criteria
1. WHEN an Ad_Hammer_Command arrives while the hammer is In_Hand and ready, THE game systems
   SHALL start the hammer cooldown shared with the lane, emit `adSwing` with the point and the
   Ad_Target id or null, then damage or Deflect the Ad_Target.
2. THE hammer SHALL deal the same damage to a Plain_Ad as to a zombie: 2, or 3 with the heavy
   head, so a default pop-up breaks in 3 hits, or 2 with the heavy head.
3. WHILE the hammer is cooling down, THE game systems SHALL ignore Ad_Hammer_Commands, the same
   as lane Hammer_Commands, and at most one swing SHALL be accepted per Tick across both fronts.
### Requirement 6: Saw on pop-ups
**User Story:** As a player, I want to hold the saw on a plain pop-up, so that it cuts through.
#### Acceptance Criteria
1. WHILE the saw is In_Hand and the Front is `ads`, THE game systems SHALL deal
   `sawDps / TICK_RATE` damage per Tick (times `highRpmFactor` with high RPM) to the Ad_Target of
   the Ad_Pointer and emit `adHit` with the point, or Deflect it.
2. THE saw's lane state (target and carry) SHALL be cleared while the Front is `ads`.
### Requirement 7: Flamethrower on pop-ups
**User Story:** As a player, I want to burn plain pop-ups, so that their corners catch fire and
they char and break.
#### Acceptance Criteria
1. WHILE the flamethrower is In_Hand, the Front is `ads`, Fuel is above 0 and the flame is not
   latched, THE flame SHALL fire: every Ad hit by the Ad_Cone SHALL take `flameDps / TICK_RATE`
   damage per Tick and emit `adHit`, or be Deflected.
2. WHEN the flame hits a Plain_Ad, THE game systems SHALL set its `burnUntilTick` to the current
   Tick plus `burnSeconds`. WHILE the current Tick is before `burnUntilTick`, the Ad SHALL take
   `burnDps / TICK_RATE` damage per Tick.
3. THE flame SHALL use and refill Fuel, and latch when Fuel runs out, the same way on both
   fronts.
### Requirement 8: Machine gun on pop-ups
**User Story:** As a player, I want to shoot plain pop-ups full of burning holes, so that they
break fast.
#### Acceptance Criteria
1. WHILE the machine gun is In_Hand and the Front is `ads`, THE game systems SHALL fire one
   bullet every `1 / gunFireRate` seconds, sharing the rate limit with the lane, at the Ad_Target
   of the Ad_Pointer.
2. WHEN a bullet is fired over the browser front, THE game systems SHALL emit `gunFired` with
   `front: 'ads'`, the point in Screen px and `hit` set to the Ad id or null. Lane bullets SHALL
   keep their current shape.
3. A bullet SHALL deal `gunDamage`, times `cal50Factor` with the .50 cal, to a Plain_Ad and emit
   `adHit`, or Deflect an Armoured_Ad.
### Requirement 9: Destroying a pop-up
**User Story:** As a player, I want a broken pop-up to count like a closed one, so that smashing
it is worth it.
#### Acceptance Criteria
1. WHEN a Plain_Ad's damage reaches Ad_HP, THE game systems SHALL remove it, emit `adDestroyed`
   with its id, kind, the weapon and the reward, and, for an Interrupter, remove its pause source.
2. WHEN `adDestroyed` arrives, THE Wallet SHALL gain the ad balance's `rewardKb` with reason
   `adDestroyed`.
3. WHEN `adDestroyed` arrives, THE stats system SHALL count it in `adsClosed`.
4. A destroyed Ad SHALL never emit `adClosed`, and SHALL never be hit, clicked or blocked again.
### Requirement 10: The weapon over the browser front
**User Story:** As a player, I want to see my weapon over the browser, so that I can aim it at a
pop-up and watch it work.
#### Acceptance Criteria
1. THE Weapon_Overlay SHALL mount a canvas covering the session overlay (1024 × 740 Screen px)
   above the Ad_Layer and the hint balloons, taking no pointer input.
2. WHILE a weapon is In_Hand, the Run phase is `connected` or `downloading`, and the pointer is
   over the game screen but not over the lane canvas, THE Weapon_Overlay SHALL hide the mouse
   pointer and draw the weapon cursor, its aim mark and its effects the same way the Lane_View
   does: the hammer swing, saw sparks, flame particles and smoke, and the machine gun's flash,
   tracer, sparks, shells and smoke.
3. THE Weapon_Overlay SHALL send at most one Ad_Pointer_Command per frame, only when the point
   or the button changed, and SHALL send `down: false` once when the pointer moves onto the lane
   canvas or leaves the game screen.
4. WHEN the primary button is pressed off the lane canvas while the hammer is In_Hand, THE
   Weapon_Overlay SHALL send one Ad_Hammer_Command.
5. WHILE the primary button is held, THE weapon SHALL keep firing when the pointer crosses
   between the lane canvas and the browser front, on both views.
6. WHEN `adDestroyed` arrives, THE Weapon_Overlay SHALL draw the Ad breaking apart at its last
   rectangle for 0.4 s, and a burst of smoke that puffs out of it, rises and fades over 1.2 s
   (added 2 Dec, so a break is obvious).
7. THE Weapon_Overlay SHALL never change the state; `ctx.send` SHALL be its only way to change
   the Run, and `unmount` SHALL remove its canvas, listeners and voices.
### Requirement 11: Damage marks
**User Story:** As a player, I want each weapon to leave its own marks on a pop-up, so that I can
see how close it is to breaking.
#### Acceptance Criteria
1. THE Ad_Layer SHALL draw Damage_Marks inside each Plain_Ad's element, so an Ad on top covers
   the marks of an Ad below, and the marks SHALL take no pointer input.
2. WHEN the hammer hits a Plain_Ad, THE Damage_Marks SHALL show cracks spreading from the hit
   point over 0.1 s.
3. WHEN the saw hits a Plain_Ad on consecutive Ticks, THE Damage_Marks SHALL show a cut line
   through the hit points.
4. WHILE the flame or a Burn hits a Plain_Ad, THE Damage_Marks SHALL show fire at its four
   corners, and the Ad SHALL slowly turn darker with each second of burning, keeping the
   darkness after the fire dies.
5. WHEN a bullet hits a Plain_Ad, THE Damage_Marks SHALL show a hole at the hit point whose rim
   glows orange, then slowly cools to a dark burnt ring over 1.5 s.
6. THE Damage_Marks SHALL stay until the Ad is destroyed or closed, SHALL be render-only and
   deterministic, and THE game SHALL show no health bar.
### Requirement 12: Sounds
**User Story:** As a player, I want to hear whether my weapon is hurting a pop-up, so that I know
when to switch to the pointer.
#### Acceptance Criteria
1. WHEN a frame's events include `adDeflected`, THE Browser_View SHALL play a solid metal ding,
   at most once every 0.2 s.
2. WHEN a frame's events include an `adHit` from the hammer, THE Browser_View SHALL play a crack;
   WHEN they include `adDestroyed`, it SHALL play a small pane of glass shattering, loud enough
   to hear over a held saw or flamethrower (glass added 2 Dec).
3. THE weapon sounds SHALL play over the browser front as on the lane: the hammer swing, a
   gunshot and shell per bullet, and the saw and flamethrower loops.
4. Every new sound SHALL be synthesized with Web Audio nodes and load no audio files.
### Requirement 13: Guide
**User Story:** As a new player, I want to learn that weapons work on pop-ups and how to get the
pointer back, so that I'm not stuck on an armoured pop-up.
#### Acceptance Criteria
1. THE Hint_Table SHALL add an `armour` Hint, shown once per Run on the first `adDeflected`, with
   its tail on that Ad, telling the player to right-click or press Esc for the pointer.
2. THE `clutter` Hint, the guide lines in `src/ui/guideCopy.ts` and the README controls table
   SHALL say that plain pop-ups can be smashed and that right-click or Esc puts the weapon away.
3. All new copy SHALL follow `.kiro/steering/retro-copy.md` and be set through `textContent`.
### Requirement 14: Bots and balance
**User Story:** As a developer, I want the balance tool to keep measuring the game, so that the
targets in `game-balance.md` stay meaningful.
#### Acceptance Criteria
1. THE bot policies in `tools/mcp-sim/src/policies.ts` SHALL send a Holster_Command before an
   `adClick` while a weapon is In_Hand, and SHALL equip their weapon again before attacking a
   zombie while Holstered.
2. THE bots SHALL NOT attack pop-ups.
3. AFTER this spec, `npm run sim:check` SHALL pass. Any target that moves SHALL be reported with
   its old and new value.
### Requirement 15: Determinism and data
**User Story:** As a developer, I want the new rules to keep the simulation pure, so that runs,
replays and the balance tool still agree.
#### Acceptance Criteria
1. All new rules SHALL live in `src/game/` with no DOM, timers, `Date.now()` or `Math.random()`.
2. FOR ALL seeds and input lists, two Runs SHALL give identical states and events, and every state
   SHALL survive a JSON round trip.
3. Every number new to the rules SHALL come from a balance table; render timings (crack spread,
   hole cooling, ding gap, break-apart) SHALL live in one tuning object per render module.
### Requirement 16: Docs
**User Story:** As a teammate, I want the design doc to describe the new rules, so that it stays
the source of truth.
#### Acceptance Criteria
1. THE `docs/game-design.md` sections 6, 7, 8 and 9 SHALL describe weapons on pop-ups, armour,
   pointer mode and the reasons, and the controls table in `README.md` SHALL list right-click and
   Esc.
2. THE `docs/roadmap.md` SHALL list this spec and its rows in the design coverage table.
3. THE `add-weapon` and `add-ad` skills SHALL say what a new weapon or Ad must do on the browser
   front.
