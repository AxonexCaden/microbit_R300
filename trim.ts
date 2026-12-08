// trim.ts — find this chassis' wheel trim: drive at full speed and slow one wheel until the robot
// runs straight. No compass, no camera. ⚠️ It starts driving the moment R300 answers the handshake,
// so have the floor and the runway ready before you power it up.
//
// Why this bench exists: at 100/100 this robot's LEFT wheel runs slower than the right, so rot = 0
// curves it left. "Straight" is therefore not 100/100 but a pair like 100/90 — and the walk benches
// need that number as a constant. r300_movement sends ONE rot/fwd pair and R300 splits it between
// the wheels (left = fwd + rot, right = fwd - rot, each clamped at 100), so there is no per-wheel
// block: the only way to slow a wheel is to steer away from it.
//
// Use it:
//   1. Put this file in pxt.json's testFiles (one program at a time) and flash.
//   2. Set the robot down with a clear runway. It drives forward as soon as the link is up.
//   3. A trims LEFT (slower left wheel). B trims RIGHT (slower right wheel). Each press moves
//      TRIM_STEP percent, scrolls the pair the motor board is being told (e.g. "100/80") and
//      STOPS THE WHEELS FOR A SECOND — that pause is the signal that the new pair is now in force.
//      A+B stops the wheels for good.
//   4. Press until it holds a line. That pair is the answer; the walk bench wants it as
//      WHEEL_TRIM = 100 - right, so "100/80" is WHEEL_TRIM = 20.
//
// The pair is what the motor board is TOLD, not what the wheels do: a wheel under ~85 mostly
// stalls, so 100/40 is a pivot rather than a slow wheel. Tune at the battery level you will run
// at — a weak pack changes which wheel falls behind first.

const BASE_SPEED = 100          // the fast wheel runs at full speed, so the trim is the only loss
const TRIM_STEP = 2             // percent per press
const TRIM_MIN = -60            // strongest left trim: 40/100
const TRIM_MAX = 60             // strongest right trim: 100/40
const REFRESH_MS = 500          // re-send the timed move this often, so it never runs out
const TRIM_SETTLE_MS = 1000     // wheels stay OFF this long after a press, so the new pair is plain

let trim = 0                    // rot offset: positive slows the right wheel, curving right
let running = false
let displayDirty = false
let holdUntil = 0               // wheels stay stopped until this millis: the post-press pause

input.onButtonPressed(Button.A, function () {   // trim left: slow the left wheel
    applyTrim(-TRIM_STEP)
})

input.onButtonPressed(Button.B, function () {   // trim right: slow the right wheel
    applyTrim(TRIM_STEP)
})

// Change the pair, then stop the wheels for TRIM_SETTLE_MS. The stop is the point of this bench:
// it marks the switch, so the new pair is unmistakably the one the robot drives off on — there is
// no guessing whether a press has landed yet. Pressing again re-arms it, so a run of presses holds
// the wheels off until a second after the last one.
function applyTrim(delta: number) {
    trim = r300.clamp(trim + delta, TRIM_MIN, TRIM_MAX)
    displayDirty = true
    holdUntil = control.millis() + TRIM_SETTLE_MS
}

input.onButtonPressed(Button.AB, function () {
    running = false
})

// The matrix scrolls the pair in its own fiber. showString blocks for seconds, and doing that in
// the drive loop would freeze the loop while the numbers scroll: the timed move would run out and
// the wheels would stop for reasons of their own, on top of the deliberate pause after a press.
control.inBackground(function () {
    while (true) {
        if (displayDirty) {
            displayDirty = false
            // 80 ms per column: the default is too slow to keep up with repeated presses.
            basic.showString(wheelPair(), 80)
        }
        basic.pause(100)
    }
})

if (!awaitLink()) {
    basic.showIcon(IconNames.No)
} else {
    running = true
    displayDirty = true                      // show the starting pair, 100/100
    let nextSend = 0
    let stopped = false
    while (running) {
        const now = control.millis()
        if (now < holdUntil) {
            // Just after a press: wheels off, and off until the hold runs out. `stopped` keeps this
            // from re-sending the stop on every poll.
            if (!stopped) {
                r300_movement.stop()
                stopped = true
            }
            basic.pause(25)
            continue
        }
        stopped = false
        if (now >= nextSend) {
            // rot = trim: left is 100 + trim (clamped at 100), right is 100 - trim. The timed move
            // outlasts the poll period, so it is refreshed before the motor board's deadline and
            // the wheels run on through the pause.
            r300_movement.startDrive(trim, BASE_SPEED, REFRESH_MS * 2)
            nextSend = now + REFRESH_MS
        }
        basic.pause(25)
    }
    r300_movement.stop()
    basic.clearScreen()
}

// What the motor board will actually make of the current trim.
function wheelPair(): string {
    const left = r300.clamp(BASE_SPEED + trim, -100, 100)
    const right = r300.clamp(BASE_SPEED - trim, -100, 100)
    return left + "/" + right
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
