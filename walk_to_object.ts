// walk_to_object.ts — drive at a named object: step forward while it is centred, turn while it
// sits at an edge, and sweep the room while it is out of frame.
//
// The camera answers yes/no and nothing else, so this asks three REGION questions about the same
// object, one per part of the frame. Each is an ordinary "look for" pair — the object is just a
// phrase the vision model can answer about, and the region is written into it. A yes at the right
// edge means turn right, a yes at the left edge means turn left, a yes away from the edges means
// the object is in frame and roughly centred. No to all three means it is not in the frame at all, so
// take one search step and look again.
//
// ARRIVAL: once the object is centred, one more question asks whether part of it is outside the
// photo ("... is cut off by the frame"). Yes means it is close enough, so the loop stops and shows
// a tick. Asking it only when centred is what makes "cut off" mean CLOSE rather than merely
// "standing at the side of the frame".
//
// STRAIGHT-LINE HOLD: forward does not use the named "move forward" block. The wheel motors are
// not matched, so an open-loop step curves; walkStraight() drives in 120 ms timed segments and
// steers against the micro:bit's compass heading, with a dead band and a capped correction. There
// is no gyro on the board and the magnetometer is noisy near the R300's motors and speaker, so the
// heading is filtered; calibrate the compass once before relying on it — see the tunables below.
// ⚠️ MOUNTING: the board is vertical, LED/buttons backward and the USB port up, so board +Y is
// vertical and input.compassHeading() cannot be used; readHeading() derives the forward heading
// from the horizontal X/Z axes instead.
// The spoken cues were removed to make room for the compass driver.
//
//   A   — start walking (waits for the R300 link first; pressing early is fine)
//   B   — stop: ends after the look it is in the middle of
//   A+B — stop the wheels NOW, mid-move, from a different handler (the real emergency stop)
//
// The LED arrow was removed to make room for the compass driver; the matrix is blank while the
// robot moves.
//
// ⚠️ THREE QUESTIONS, NOT ONE, and it is not padding: "touches the right edge" is an EDGE
// condition, so a bottle right of centre but not touching the edge answers no to BOTH edge
// questions — the same pair of answers as a bottle that is not there at all. Without the in-frame
// question the robot drives forward into an empty room. Together the three do partition the frame.
//
// ⚠️ THE LONGEST QUESTION SETS THE OBJECT'S BUDGET. A target is capped at 32 bytes and the block
// flashes 32 when it is over. "...touches right frame edge" is 25 of them, so as written the object
// may be at most 7 bytes ("bottle" 6, "apple" 5). A longer object refuses the RIGHT question alone
// — the other two still work — so the robot quietly stops turning right while the rest carries on.
// Shorten the suffix instead of the object: "... at right edge" is 14 bytes, leaving room for 18.
//
// ⚠️ Every look is a photo and a vision call: a few seconds each (3-6 typical, 20 worst) and they
// run ONE AT A TIME. The in-frame question is asked first so a turn or a search costs one look;
// a forward decision costs TWO, because the arrival question follows the centred one. That is the
// price of knowing when to stop. An unanswered look costs the result block's full 20 s, so a lost
// object is slow.
// The robot is stopped while it looks, because the photo is taken whenever R300 gets round to it,
// not when the block is called. ⚠️ Those rests are what keep the board alive — see GAP_MS before
// shortening them.
//
// ⚠️ A miss and a "no" are the same answer to the waiting block, so a hedged or silent vision reply
// is read as "not in the frame" and the robot sweeps. That is the safe reading, not a fast one.
//
// ⚠️ THE ARRIVAL CONDITION IS A VISUAL PROXY, NOT A DISTANCE. "Cut off by the frame" is the
// close-object cue, but the vision model may also say yes when the object merely touches a side,
// or when the bottom of a floor-standing object is outside the photo at moderate range. If it
// stops too early or too late, change ARRIVED below (e.g. "... fills the frame") or use a
// rangefinder, which measures the distance directly. Until it stops, the loop still has no idea
// how far away the object is.
//
// No AI conversation is needed: the vision endpoint is baked into R300 at boot, so this works on a
// robot straight from power-up. Not part of the extension — add it to pxt.json's testFiles (one
// program at a time) when you flash it.

// The one line to change: what to walk to. Keep it inside the budget above (7 bytes as written).
const TARGET = "bottle"

// The three questions, each written ONCE and handed to the detection block. The result block waits
// on whatever object that block named last, so none of these is retyped anywhere.
const AT_RIGHT = TARGET + " touches right frame edge"    // 31 bytes with "bottle"
const AT_LEFT = TARGET + " touches left frame edge"      // 30 bytes
// Broader than "in the middle" on purpose: a bottle slightly off-centre must still count as
// forward. With the strict phrasing the vision model answered no, the edge questions then ran,
// and the robot turned while the bottle was clearly in front of it.
const CENTRED = TARGET + " is away from the edge"        // 28 bytes
// Arrival: part of the object is outside the photo, which is what "close" looks like. The suffix
// is 24 bytes, inside the budget the right-edge question already sets.
const ARRIVED = TARGET + " is cut off by the frame"      // 30 bytes with "bottle"

// The four directions as names. Forward is the heading-held walkStraight() below; turns are the
// Custom Control "drive rot … fwd … for … ms" block with a short TURN_MS, because the named turn
// blocks are fixed at a whole second and overshoot.
const DIR_FORWARD = 0
const DIR_LEFT = 1
const DIR_RIGHT = 2

// How far forward per decision. Three seconds, with the heading hold below keeping it straight.
// The robot should spend its time moving, not standing: a look still costs GAP_MS plus the robot's
// own few seconds, so even at 3 s the loop stands still more than it drives.
// ⚠️ Turns do NOT use the named "move left/right" blocks: those are a fixed 1000 ms at full speed
// whatever the object needs, which overshoots a small centring correction. This file uses the
// Custom Control block with a shorter, tunable duration instead. Raise TURN_MS if the robot
// under-turns; lower it if it still overshoots.
const FORWARD_SECONDS = 3
// Forward drive level, percent. These motors do not move below ~85%, so this stays at full: the
// heading correction is the only thing that reduces a wheel, and the outer wheel must keep the
// robot moving while the inner one slows or stalls into a pivot.
const FORWARD_SPEED = 100
const CORRECTION_SPEED = 100    // same as forward on purpose; slowing the drive stalls both wheels
const TURN_MS = 300

// Straight-line hold. The two wheel motors are not matched, so an open-loop forward step curves.
// Forward is driven in short timed segments, steering against the micro:bit's compass heading.
// There is no gyro on the board, so the magnetometer is the only heading source — and it sits next
// to the R300's motors and speaker, so the reading is filtered, small errors are ignored, and the
// steer is capped.
// ⚠️ Calibrate the compass once ("calibrate compass" under Input, then tilt the robot); the result
// is stored on the board. Without it the heading can sit at a constant 0 and nothing corrects.
// If the robot weaves, raise HEADING_DEADBAND or lower HEADING_KP. If it still curves, the
// compass is too disturbed and the R300's gyro is the right sensor (it needs a firmware op).
const STRAIGHT_STEP_MS = 120
const HEADING_KP = 2.0          // rot percent per degree; higher corrects harder, too high weaves
const HEADING_MAX_ROT = 50      // never steer harder than this; the outer wheel is already at 100
const HEADING_DEADBAND = 10     // degrees; the compass is not responsive below this, so ignore it

// ⚠️ The rest between looks, and it is load-bearing, not politeness. When the object is in frame
// each question answers quickly, so the three above go out back to back — and R300 cannot take
// vision calls that close together: it runs out of RAM and restarts, and a restart mid-loop is
// unrecoverable. This is the one number to raise if restarts persist. 1500 ms is the spacing a
// working one-look-per-iteration loop leaves (its 1 s move plus the icon), so it is known to hold.
const GAP_MS = 1500

let walking = false
let compassHeading: number = -1

input.onButtonPressed(Button.A, function () {
    if (walking) return
    if (!awaitLink()) return
    walking = true
    walkToObject()
    walking = false
})

// Ends the loop — after the look it is in the middle of, because a look holds this stack for up to
// 20 s. A+B is the one that acts immediately.
input.onButtonPressed(Button.B, function () {
    walking = false
})

// The real emergency stop. A move is waited out by basic.pause(), and every handler runs in its own
// fiber, so this cuts in mid-move — the same shape the bench files use.
input.onButtonPressed(Button.AB, function () {
    walking = false
    r300_movement.stop()
    basic.clearScreen()              // blank the arrow too: a stopped robot must not claim a direction
})

// The object is close enough. Stop the wheels, show a tick, and leave the loop through its
// caller; `walking` is cleared here so the A handler's reset and any B press agree.
function arrived() {
    walking = false
    r300_movement.stop()
    basic.clearScreen()
    basic.showIcon(IconNames.Yes)
    basic.pause(1000)
    basic.clearScreen()
}

function walkToObject() {
    while (walking) {
        r300_movement.stop()            // stop to look: the photo is taken while R300 serves the look
        basic.clearScreen()             // and blank the arrow: the robot is not moving while it looks
        // One decision. The default IS the "not in the frame" answer — turn right and sweep — and
        // each look that answers overrides it.
        // ⚠️ THE IN-FRAME QUESTION IS ASKED FIRST. It is the answer that puts the robot back to
        // driving, so it is the one that must cost a single look; an edge question asked first
        // would charge two or three looks to the common case and leave the robot standing to pay
        // them. The chain stops at the first yes, so only a turn or a lost object pays more.
        let dir = DIR_RIGHT              // nothing in frame -> sweep right for it
        if (sees(CENTRED)) {
            // Centred AND partly outside the photo: close enough to stop. Asking arrival only
            // here is what keeps "cut off" from meaning "at the side of the frame".
            if (sees(ARRIVED)) {
                arrived()
                return
            }
            dir = DIR_FORWARD            // in frame, away from both edges -> keep driving at it
        } else if (sees(AT_RIGHT)) {
            dir = DIR_RIGHT              // at the right edge -> turn right, back towards the middle
        } else if (sees(AT_LEFT)) {
            dir = DIR_LEFT               // at the left edge -> turn left
        }
        // B may have landed during a look. Check before moving: the move below is the only thing
        // that still runs after the flag is cleared, and it should not.
        if (!walking) return
        moveIn(dir)
    }
}

// Filtered heading of the robot's FORWARD axis. The 3:1 low-pass is deliberately heavy: the R300's
// motors make the raw value jump, and a jumpy heading is worse than a slow one for this loop.
//
// ⚠️ MOUNTING. The board is vertical in the chassis: the LED matrix and buttons face BACKWARD and
// the micro-USB port faces UP. So board +Y (the axis input.compassHeading() reports) points at the
// ceiling, which makes that API useless here, while +Z points backward and +X points RIGHT — both
// horizontal. Reading a display that faces backward means standing behind the robot and looking
// forward, so +X is on the ROBOT'S right: the field's left component is -mx, not +mx.
//
// Headings are compass-style: 0 = pointing north, 90 = east, so they rise clockwise. Forward is -Z,
// hence atan2(-mx, -mz). ⚠️ A sign error here is invisible until the robot moves: the heading runs
// backwards, so the steer drives INTO the drift instead of out of it. If the board is ever
// remounted, re-derive this from the mounting; do not copy the formula.
function readHeading(): number {
    const mx = input.magneticForce(Dimension.X)   // horizontal, robot-RIGHT (display faces back)
    const mz = input.magneticForce(Dimension.Z)   // horizontal, board-backward
    if (mx == 0 && mz == 0) return -1             // no usable field
    let raw = Math.atan2(-mx, -mz) * 180 / Math.PI
    if (raw < 0) raw += 360
    if (compassHeading < 0) {
        compassHeading = raw
    } else {
        // Unwrap before averaging: 359 and 0 are one degree apart, not 359.
        let h = raw
        if (h - compassHeading > 180) h -= 360
        else if (h - compassHeading < -180) h += 360
        compassHeading = (compassHeading * 3 + h) / 4
        if (compassHeading < 0) compassHeading += 360
        else if (compassHeading >= 360) compassHeading -= 360
    }
    return compassHeading
}

// Drive forward for `seconds`, holding the heading captured at the start. The wheels never stop:
// each segment is a timed move whose rot is the heading correction, refreshed every
// STRAIGHT_STEP_MS. B/A+B clear `walking`; the loop then stops the wheels and returns.
function walkStraight(seconds: number) {
    compassHeading = -1
    // ⚠️ NOT "target": the Blocks editor matches variables case-insensitively and would merge it
    // into TARGET (the object name, a string), turning this into a string variable.
    const headingTarget = readHeading()
    const deadline = control.millis() + seconds * 1000
    while (walking && control.millis() < deadline) {
        let rot = 0
        let fwd = FORWARD_SPEED
        const h = readHeading()
        if (headingTarget >= 0 && h >= 0) {
            let err = headingTarget - h
            if (err > 180) err -= 360
            if (err < -180) err += 360
            if (Math.abs(err) > HEADING_DEADBAND) {
                rot = r300.clamp(Math.round(err * HEADING_KP), -HEADING_MAX_ROT, HEADING_MAX_ROT)
                fwd = CORRECTION_SPEED
            }
        }
        // The timed move outlasts the loop period, so the next segment replaces it before the
        // motor board's deadline and the wheels never pause between corrections.
        r300_movement.startDrive(rot, fwd, STRAIGHT_STEP_MS + 40)
        basic.pause(STRAIGHT_STEP_MS)
    }
    r300_movement.stop()
}

// One move, in one place. Forward is the heading-held walkStraight(); turns are the Custom Control
// block with the short TURN_MS. The LED arrow was removed to free flash for the compass.
function moveIn(dir: number) {
    if (dir == DIR_FORWARD) walkStraight(FORWARD_SECONDS)
    else if (dir == DIR_LEFT) r300_movement.drive(-100, 0, TURN_MS)
    else r300_movement.drive(100, 0, TURN_MS)
}

// One look: ask about a region, then wait for the verdict about that same question.
// ⚠️ One look at a time on R300: if the previous look is still outstanding, this ask is refused and
// the wait below then sits out its whole timeout and answers false. Expect a miss to cost one extra
// iteration rather than to be reported as an error.
// ⚠️ The pause comes BEFORE the ask, so it is the gap since the last verdict — exactly the spacing
// that keeps R300's memory in one piece. Putting it after the wait instead would delay the drive.
function sees(question: string): boolean {
    basic.pause(GAP_MS)
    r300_camera.startLooking(question)
    return r300_camera.sawResult()
}

// Bounded wait for the R300 link: the handshake takes a few seconds after R300 powers up.
function awaitLink(): boolean {
    let waited = 0
    while (!r300_status.isConnected() && waited < 20000) {
        basic.pause(100)
        waited += 100
    }
    return r300_status.isConnected()
}
