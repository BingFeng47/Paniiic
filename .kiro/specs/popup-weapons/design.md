# Design Document: popup-weapons
## Overview
Weapons get a second front. Five pieces:
1. **Pointer mode** (`holstered` in the Economy_State). Right-click or Esc puts the weapon away;
   any weapon key, Q/E, the wheel or buying a weapon takes one back. While a weapon is In_Hand the
   ad systems ignore `adClick`, so weapons never press pop-up buttons.
2. **Ad armour and damage** (`src/game/ads/adDamage.ts`, new). Pure rules for which Ads break,
   what a point or the flame cone hits, and what happens when damage reaches Ad_HP.
3. **Weapons on the `ads` Front** (`src/game/economy/adWeapons.ts`, new, called from the
   existing `weaponSystem`). The weapon system already owns the shared resources (hammer
   cooldown, Fuel, gun rate limit), so it decides the Front once per Tick and runs either the lane
   branch or the ads branch.
4. **Weapon_Overlay** (`src/render/weaponOverlay.ts`, new Session_View). Pointer input off the
   lane canvas, right-click and Esc, and the weapon cursor and effects drawn over the browser
   front with the same code the Lane_View uses.
5. **Damage marks and sounds** (`src/render/browser/adDamage.ts`, new; `adLayer.ts`,
   `browserSounds.ts`). Marks are folded from events and drawn on a canvas inside each Plain_Ad.
All rules stay in `src/game/`. The views read state and send commands.
## Architecture
```mermaid
flowchart LR
  subgraph views[Session_Views]
    LV[Lane_View<br/>lanePointer, hammer, keys] 
    WO[Weapon_Overlay NEW<br/>adPointer, adHammer, holster]
    AL[Ad_Layer<br/>adClick, adHover]
  end
  subgraph tick[one Tick, systems stage]
    H[hammerSystem<br/>lane swings, skipped while holstered] --> W[weaponSystem<br/>inputs, Front, lane branch,<br/>ads branch NEW, ad burns NEW]
    W --> M[mobSystem, spawner]
    M --> A[ad systems<br/>adInput ignores adClick while In_Hand]
    A --> WA[wallet<br/>+rewardKb on adDestroyed]
    WA --> B[bandwidth]
    B --> S[stats<br/>adDestroyed counts as closed]
  end
  LV --> H
  WO --> W
  AL --> A
```
The ads branch runs inside `weaponSystem`, before the ad systems, so an Ad destroyed this Tick
is gone before `adInputSystem`, the blocker in the wallet system and the bandwidth count see it.
On the first Tick `draft.ads` is still undefined and the ads branch does nothing.
## Components and Interfaces
### Economy types (`src/game/economy/economyTypes.ts`)
```ts
export interface AdPointer { readonly x: number; readonly y: number; readonly down: boolean } // Screen px
// EconomyState gains:
readonly holstered: boolean;          // false at start
readonly adPointer: AdPointer | null; // latest adPointer command, null until the first one
export type HolsterCommand = { readonly type: 'holster' };
export type AdPointerCommand = { readonly type: 'adPointer'; readonly x: number; readonly y: number; readonly down: boolean };
export type AdHammerCommand = { readonly type: 'adHammer'; readonly x: number; readonly y: number };
// EconomyCommand adds the three. KbReason adds 'adDestroyed'.
// EconomyEventBody adds { type: 'weaponHolstered' }.
// gunFired gains `readonly front?: 'ads'`. Absent means the lane, so lane bullets keep their
// shape; with 'ads', x and y are Screen px and `hit` is an Ad id or null.
```
### Ad types (`src/game/ads/adTypes.ts`)
```ts
// Ad gains:
readonly damage: number;               // 0 at open; only Plain_Ads ever change it
readonly burnUntilTick: number | null; // flame Burn on a Plain_Ad
// AdEventBody adds (x, y relative to the Ad's top-left unless noted):
| { type: 'adSwing'; x: number; y: number; adId: number | null }           // Screen px
| { type: 'adHit'; id: number; weapon: WeaponId; x: number; y: number; amount: number }
| { type: 'adDeflected'; id: number; weapon: WeaponId; x: number; y: number }
| { type: 'adDestroyed'; id: number; kind: AdKind; weapon: WeaponId; rewardKb: number }
```
`openAd` sets `damage: 0, burnUntilTick: null`. `adSignature` does not include them, so damage
never rebuilds an Ad's DOM.
### Ad damage rules (`src/game/ads/adDamage.ts`, new)
```ts
export function isPlainAd(ad: Ad): boolean;            // kind !== 'fake' && pattern === 'plain'
export function adHpOf(lane: LaneState): number;       // lane.balance.enemies.tank.hp
/** Req 4.1: walk ids high → low; a containing Ad wins; an open Interrupter whose Page holds the point stops the walk. */
export function adTargetAt(ads: AdState, x: number, y: number): Ad | null;
/** True when an open Interrupter with a higher id exists and the Ad's rect overlaps the Page. */
export function isShielded(ads: AdState, ad: Ad): boolean;
/** Req 4.2: Ads overlapping the cone, ascending id, Shielded ones left out. */
export function adsInCone(ads: AdState, x: number, y: number, reach: number, halfAngleDeg: number): readonly Ad[];
/**
 * One weapon hit. An Armoured_Ad emits adDeflected and is returned unchanged. A Plain_Ad takes
 * `amount` (emits adHit); at damage ≥ hp − 1e-9 it is removed, its pause source cleared for an
 * Interrupter, and adDestroyed emitted with `ads.balance.rewardKb`.
 */
export function strikeAd(ads: AdState, ctx: TickContext, ad: Ad, weapon: WeaponId, amount: number,
  point: { x: number; y: number }, hp: number): AdState;
```
The cone test is the lane's nearest-point test on a Screen rectangle: clamp the origin into the
rect, then check distance ≤ reach, dx > 0 and |atan2(dy, dx)| ≤ half angle (an origin inside the
rect counts). Screen y grows downward; the test is symmetric in y, so no flip is needed. The
cone's hit point for `adHit` is that nearest point, relative to the Ad.
### Shop (`src/game/economy/shop.ts`)
- `holster(e)`: no change while holstered; otherwise `holstered: true`, saw and gun targets and
  carries cleared, `weaponHolstered` emitted.
- `equipWeapon(e, w)`: no change only when `w` is unowned, or `w` is active and not holstered.
  Otherwise `active: w, holstered: false`, emits `weaponSwitched`.
- `switchWeapon(e, dir)`: while holstered, it takes the next or previous owned weapon back in
  hand, or the only one with a single weapon, and emits `weaponSwitched`. Not holstered, it
  behaves as today.
- `buy` of a weapon also sets `holstered: false`.
### Hammer (`src/game/hammer.ts`)
The early return becomes `economy.active !== 'hammer' || economy.holstered`. Lane swings set
`lane.hammerReadyTick` as today. The ads branch reads and writes the same field.
### Weapon system (`src/game/economy/weapons.ts`, `src/game/economy/adWeapons.ts` new)
`applyInputs` adds `holster` (calls `shop.holster`) and `adPointer` (non-finite points ignored).
Then:
```ts
/** Req 4.4: lane first. null while holstered or when neither pointer is down. */
export function frontOf(e: EconomyState): 'lane' | 'ads' | null;
```
- Saw: the lane block runs when `active === 'saw' && front === 'lane'` (was `down`). With
  `front === 'ads'`, `sawAds` strikes `adTargetAt(adPointer)` for `sawDps (× highRpmFactor) /
  TICK_RATE`; the lane target and carry are cleared.
- Machine gun: fires when `front !== null` and `tick ≥ gunReadyTick`. The lane shot is today's
  code. The ads shot emits `gunFired { front: 'ads', x, y, hit: adId | null, heavy }`, then strikes
  the target for `gunDamage × (cal50 ? cal50Factor : 1)`. The lane carry is cleared.
- Flamethrower: `latched = flameLatched && (laneDown || adDown)`; `firing = active ===
  'flamethrower' && front !== null && fuel > 0 && !latched`. Lane cone with `front === 'lane'`,
  `adsInCone` with `front === 'ads'`: each Ad is struck for `flameDps / TICK_RATE`, and a
  Plain_Ad's `burnUntilTick` is set to `tick + secondsToTicks(burnSeconds)`. Fuel use and refill
  are unchanged and shared.
- Ad burns (`burnAds`, every Tick, firing or not): each Plain_Ad with `burnUntilTick > tick` is
  struck by `'flamethrower'` for `burnDps / TICK_RATE`. The point is the Ad's centre.
- `adHammer` commands (`hammerAds`, in arrival order): skipped unless the hammer is In_Hand;
  non-finite points skipped; skipped while `tick < lane.hammerReadyTick`. An accepted swing sets
  `hammerReadyTick = tick + secondsToTicks(cooldownSeconds)`, emits `adSwing`, and strikes the
  target for the heavy-head or lane hammer damage. `hammerSystem` runs earlier in the Tick, so a
  lane swing and an ads swing can never both land on one Tick.
Strikes use `adHpOf(draft.lane)`. No new balance key is needed: every number comes from the
lane, economy or ad balance. Lane_Units equal Screen px at the default layout, so `flameReach`
(220) is used as px on the browser front.
### Ad input (`src/game/ads/adSystems.ts`)
`adInputSystem` skips `adClick` when `draft.economy !== undefined && !draft.economy.holstered`.
`adHover` is unchanged. Runs without an Economy_State behave as today.
### Wallet and stats (`src/game/economy/wallet.ts`, `src/game/stats.ts`)
- Wallet: `adDestroyed` → `addKb(e, ctx, ev.rewardKb, 'adDestroyed')`.
- Stats: `adDestroyed` → `adsClosed += 1`.
### Bots (`tools/mcp-sim/src/policies.ts`)
- `clickAd`: when the Economy_State is not holstered, the Intent's commands become
  `[{ type: 'holster' }, { type: 'adClick', … }]`. `holster` runs in `weaponSystem`, before
  `adInputSystem`, so both land on the same Tick.
- Hunting: re-equip when `e.active !== want || e.holstered`.
- Bots never send `adPointer` or `adHammer`.
### Rendering
#### Shared weapon cursor (`src/render/weaponCursor.ts`, new)
The cursor block in `laneView.ts` `draw()` moves here unchanged in look:
```ts
export interface CursorFx { readonly lastShotTick: number | null; readonly swingTick: number | null }
export function drawWeaponCursor(g: CanvasRenderingContext2D, atlas: SpriteAtlas, e: EconomyState,
  pointer: Point, tick: number, fx: CursorFx, palette: LanePalette): void;
```
`weaponFiring(e)` and `heldSound` treat `holstered` as nothing in hand: no firing, `off`, so no
idle loops play and no cursor animates. The Lane_View draws no cursor while holstered and puts
`is-holstered` on `.lane-view`; `lane.css` then shows the default pointer on the canvas.
The Lane_View's `onPointerMove` takes `down` from `(e.buttons & 1) !== 0`, so a held button
dragged in from the browser keeps firing (Req 10.5). Its lane gun effects only take `gunFired`
events without `front`.
#### Weapon_Overlay (`src/render/weaponOverlay.ts`, new Session_View, mounted last)
- DOM: `canvas.weapon-overlay` appended to `ctx.overlayHost`, 1024 × 740 Screen px at
  `laneDpr`, `pointer-events: none`, `z-index: 6` (above the Ad_Layer 1, hints 2 and juice 5).
- Input, on `document` in the capture phase, because the Ad_Layer stops propagation on Ads:
  - `pointermove` / `pointerdown` / `pointerup`: the Screen point from `ctx.toScreenPoint`.
    `onField` is true when the point is inside 1024 × 740, the target is not inside the lane
    canvas, and the target is not inside the taskbar or Start_Menu. `down` is
    `(e.buttons & 1) !== 0`.
  - A primary `pointerdown` with `onField` and the hammer In_Hand queues one `adHammer`.
  - A right-button `pointerdown` anywhere on the screen queues one `holster`; `contextmenu` is
    prevented while the Session runs.
  - `keydown` Escape outside text fields queues one `holster`.
- `update(state, events)`: sends queued commands, then one `adPointer` if the point or `down`
  changed (`down: false` once on leaving the field). Folds `adSwing` into the swing Tick and
  `gunFired { front: 'ads' }` into its own `GunFxState`; steps its own `FlameState` and
  `SawSparkState` at the overlay pointer with `reachPx = flameReach`. Draws effects, then the
  cursor via `drawWeaponCursor`, then break-apart shards.
- Pointer visibility: while a weapon is In_Hand, the phase is `connected` or `downloading` and
  the pointer is `onField`, the overlay draws the cursor and puts `is-weapon-cursor` on
  `ctx.overlayHost.parentElement`; `desktop.css` sets `cursor: none !important` on it and its
  descendants. Otherwise the class is removed and nothing is drawn but shards.
- Break-apart: the overlay keeps each Ad's last rect. On `adDestroyed` it adds 8 shards cut from
  that rect (deterministic from the id), which fall and fade over `SHATTER_TUNING.ticks` (24).
  Shards are grey, or charred when the weapon was the flamethrower.
- Smoke (added 2 Dec): `smokeOf(rect, id, age)` gives 14 puffs that start over the rect, burst
  out from its centre (up to 46 px, easing out), rise 38 px, swell from 8 to about 32 px and
  fade over 70–100% of `smokeTicks` (72, 1.2 s). Each puff is a dark grey body for the light
  page with a light top for the dark camera feed; sootier after the flamethrower. A shatter is
  kept for `SHATTER_LIFE_TICKS`, the longer of the shards and the smoke.
- `unmount` removes the canvas, the class and every listener.
#### Damage marks (`src/render/browser/adDamage.ts`, new)
Render-only, pure, plain data, folded from events per frame like `laneEffects`:
```ts
export const AD_DAMAGE_TUNING = Object.freeze({
  crackTicks: 6,         // a crack grows to full length over 0.1 s
  holeCoolTicks: 90,     // rim glows orange, cools to a dark ring over 1.5 s
  fireFadeTicks: 45,     // corner fire dies down 0.75 s after the last flame or Burn
  scorchFullTicks: 240,  // 4 s of burning to full char
  scorchEase: 0.02,      // per Tick, shown darkness moves this share toward its target
  maxScorch: 0.8,
  maxCracks: 12, maxCutPoints: 400, maxHoles: 60,
});
export interface AdMarks {
  readonly cracks: readonly { tick: number; x: number; y: number }[];
  readonly cuts: readonly (readonly { x: number; y: number }[])[]; // one polyline per unbroken run of saw Ticks
  readonly holes: readonly { tick: number; x: number; y: number; heavy: boolean }[];
  readonly burnTicks: number;          // flame and Burn Ticks so far
  readonly lastFireTick: number | null;
  readonly scorch: number;             // shown darkness in [0, maxScorch]
  readonly lastSawTick: number | null;
}
export interface AdDamageState { readonly lastTick: number | null; readonly ads: Readonly<Record<string, AdMarks>> }
export function stepAdDamage(s: AdDamageState, events: readonly GameEvent[], tick: number, liveIds: readonly number[]): AdDamageState;
export function drawAdMarks(g: CanvasRenderingContext2D, m: AdMarks, w: number, h: number, tick: number): void;
```
- Hammer crack: 5 to 7 jagged rays from the hit point, 14 to 40 px, each with up to two
  branches, plus a small dent. Shapes come from `hash32(adId, tick)`. A ray's drawn length is
  `min(1, age / crackTicks)` of its full length.
- Saw cut: a 3 px dark gash with a 1 px light edge along each polyline, with small tooth nicks.
  A gap of more than 2 Ticks between saw hits starts a new polyline.
- Flame: while `tick − lastFireTick < fireFadeTicks`, flickering tongues at the four corners,
  sized by burn exposure. Scorch target `min(maxScorch, burnTicks / scorchFullTicks)`; shown
  scorch eases toward it every Tick, so the pop-up keeps darkening for a moment after the fire
  ("then slowly turns darker"). Drawn as a dark radial wash from the corners inward.
- Gun hole: a 3 px hole (5 px with `heavy`), a dark core, and a rim lerped from `#ff9a2e` to
  `#3a2a20` over `holeCoolTicks`, with a faint glow while hot.
`heavy` for a hole comes from the matching `gunFired { front: 'ads' }` in the same frame.
#### Ad_Layer (`src/render/browser/adLayer.ts`, `adDom.ts`)
- `buildAd` appends `canvas.ad-damage` (absolute, inset 0, `pointer-events: none`, above every
  control) to Plain_Ads only.
- `update(state, damage?: AdDamageState)`: for each Plain_Ad with marks, sizes its canvas to the
  rect at the device pixel ratio and redraws it when its marks changed or are still animating
  (crack growing, hole cooling, fire, scorch easing).
#### Browser_View (`src/render/browser/browserView.ts`)
Holds the `AdDamageState`, steps it each frame with the live Ad ids, and passes it to the
Ad_Layer.
#### Sounds (`src/render/browser/browserSounds.ts`)
New ids, synthesized like the rest and following `src/core/soundKit.ts`:
- `metalDing` (0.7 s): inharmonic sines at 1.0, 2.76, 5.4 and 8.93 × 1.25 kHz, 1 ms attack,
  exponential decays shortest on the highest partial, plus a 4 ms high-passed noise tick for the
  strike. For `adDeflected`; the player keeps the Tick of the last ding and skips one within
  `DING_GAP_TICKS` (12).
- `adCrack` (0.18 s): a high-passed noise snap and two short falling clicks. For `adHit` with
  `weapon: 'hammer'`.
- `adShatter` (0.6 s, level 0.75, above the 0.6 saw and flame loops): a small pane of glass.
  A 40 ms crack of noise through a 3 kHz high-pass, a 180 ms hiss whose band-pass falls 6 → 2.5
  kHz, then 16 seeded glass pieces landing over the first 75%, crowded at the start, each a pair
  of sine pings (2.6–7.5 kHz and 2.31 × that, 15–90 ms), quieter the later they land. For
  `adDestroyed`. Replaced the 2 Dec noise-burst version, which did not read as glass.
- `adSwing` plays the lane's `hammerWhiff`, so a swing over the browser sounds like one on the
  lane.
Gunshots and shells already play on every `gunFired` (Lane_View, `economySoundsFor`), and the
saw and flame loops follow `heldSound`, so they play on both fronts with no change.
### Guide (`src/ui/hints/hintTable.ts`, `hintTriggers.ts`, `src/ui/guideCopy.ts`)
- `HintTrigger` adds `{ type: 'adDeflected' }`, matched like `adOpened`: the first
  `adDeflected` event, anchored on its Ad id. `HINT_TABLE` adds `{ id: 'armour', trigger: {
  type: 'adDeflected' }, anchor: 'ad' }` after `interrupter`.
- Copy, checked against `retro-copy.md`:
  - `armour`: "Pop-up is armoured" / "Weapons bounce off tricky pop-ups. Right-click or press
    Esc for the mouse pointer, then find the real close button."
  - `clutter` body: "Open pop-ups slow the download and let zombies out. Smash plain ones, or
    right-click for the pointer and close them."
  - Guide lines and README: "Right-click / Esc: put the weapon away (mouse pointer)".
## Data Models
All additions are numbers, booleans, `null`, string unions or plain objects of those. `damage`
is a non-negative float. Every state still survives a JSON round trip.
## Correctness Properties
1. **Armour holds**: for random command lists, every Armoured_Ad's `damage` is 0 at every Tick
   and every Plain_Ad's is in [0, Ad_HP). _Req 3.3, 3.4_
2. **Weapons never press buttons**: while In_Hand, no `adClick` produces `adClosed`,
   `adMistake`, `adStage` or `fakeButtonClicked`. _Req 2.1_
3. **Holstered is harmless**: while holstered, no `hammerSwing`, `adSwing` or `gunFired`
   happens, every `adHit` is a Burn already lit (flamethrower, `burnDps / TICK_RATE`), and Fuel
   never falls. Burns on Mobs keep ticking too, as they do after any release. _Req 1.5_
4. **Destroy accounting**: every `adDestroyed` names a Plain_Ad, appears once per id, is never
   followed by `adClosed` for that id, and adds exactly `rewardKb`. Wallet conservation
   (economy-weapons Req 1.3) still holds. _Req 9_
5. **One hammer**: at most one `hammerSwing` or `adSwing` per Tick, and consecutive swings are at
   least the cooldown apart. _Req 5.3_
6. **Lane first**: with both pointers down, the saw and gun touch no Ad. _Req 4.4_
7. **Determinism**: same seed and inputs (new commands included) give identical states and
   events; states survive JSON. _Req 15_
Examples rather than properties: a default Plain_Ad breaks on the 3rd hammer hit (2nd with the
heavy head); the gun breaks one in 6 bullets (3 with the .50 cal); an Interrupter destroyed
removes its pause source; a Shielded Ad is never a target.
## Error Handling
Non-finite pointer and hammer points are ignored without side effects. Stale Ad ids cannot occur
in the new commands, because they carry points, not ids. A destroyed Ad id in a later `adClick`
is ignored as a stale id, as today. The new views catch nothing new: a missing 2D context makes
the Weapon_Overlay skip drawing while input keeps working, like the Lane_View.
## Testing Strategy
- Unit: `adDamage.ts` (target walk, shield, cone, strike, destroy), `shop.ts` holster, equip and
  switch, the weapon branches per weapon, wallet and stats.
- Properties 1–7 with fast-check in `tests/game/economy/popupWeaponsProperties.test.ts`,
  generating command lists with `adPointer`, `adHammer`, `holster`, `equipWeapon`, `adClick` and
  `lanePointer` over Runs from `tests/helpers/bots.ts`.
- Render: Weapon_Overlay commands (one `adPointer` per frame on change, `adHammer` on press,
  `holster` on right-click and Esc, context menu prevented, text fields ignored, `down: false` on
  leaving the field, cleanup), cursor class toggling, Lane_View holstered pointer and the
  `buttons` drag, `weaponFiring` and `heldSound` while holstered, `stepAdDamage` folding and
  drawing with the recording context, the damage canvas on Plain_Ads only, sound mapping and the
  ding gap, and every new recipe inside its window.
- Shipped tests that send `adClick` in a Run with economy systems now send `holster` first:
  `economyProperties`, `stats`, `downloadRate`, `bossTrigger`, `hatch`, `adPressureProperties`,
  and the bot policy and runBot tests. The `Ad` factories gain `damage: 0, burnUntilTick: null`,
  the Hint_Table test gains `armour`, and the equip tests gain the holstered cases. Each change
  is listed in the task notes.
