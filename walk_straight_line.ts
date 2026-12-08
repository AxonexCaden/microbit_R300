// walk_straight_line.ts — compass straight-line bench: drive forward and steer against the
// micro:bit's compass heading. No camera, no AI, no turns. Press A and the robot should hold a
// heading; B stops after the current segment; A+B stops the wheels now.
//
// ⚠️ Calibrate the compass first: the micro:bit shows "TILT TO FILL SCREEN", then "DRAW A CIRCLE".
// The result is stored on the board, so it is a one-time job. Do it before mounting the board in
// the robot if the robot is hard to tilt.
//
// ⚠️ MOUNTING: the board is vertical, LED/buttons facing BACKWARD and the USB port UP. Board +Y
// (the axis input.compassHeading() uses) is therefore vertical and that API is useless here;
// readHeading() computes the forward heading from the horizontal X/Z axes instead.
//
// ⚠️ There is no gyro on the micro:bit; the magnetometer is the only heading source. It sits near
// the R300's motors and speaker, so the reading is filtered, small errors are ignored, and the
// steer is capped. If the robot weaves, raise HEADING_DEADBAND or lower HEADING_KP. If it still
// curves, the compass is too disturbed and the R300's gyro is the right sensor.
//
// Tuning:
//   FORWARD_SPEED     100% — these motors do not move below ~85%; 80/40 stalls the robot.
//   CORRECTION_SPEED  100% — do NOT slow the drive to steer. The outer wheel must stay at full
//                     so the robot keeps moving; a large rot then slows or stalls the inner
//                     wheel and pivots the robot, instead of stalling both wheels.
//   STRAIGHT_STEP_MS  500 ms = 2 Hz. Each step holds the proportional wheel speeds (100 ± rot)
//                     for half a second, then re-reads the compass. Longer steps correct harder
//                     but oscillate more; the 3:1 compass filter already lags ~1.5 s at this
//                     rate, so lower HEADING_KP if it overshoots.
//   HEADING_KP        1.0 — rot percent per degree. Was 2.0, which hunted left-right across the
//                     dead band: the compass lags ~1.5 s, so the robot is still turning when the
//                     old error says turn harder. Raise it only if the robot under-corrects.
//   HEADING_MIN_ROT   20 — corrections START at 100/80, the gentlest steer worth trying. 80 is at
//                     or under the ~85 movement threshold, so the first stage may not turn the
//                     robot at all; the ramp below is what makes a real drift bite.
//   HEADING_STEP_ROT  10 — while the error stays above the dead band, each 500 ms step adds this:
//                     100/80 -> 100/70 -> 100/60 (then HEADING_MAX_ROT), so a drift the gentle
//                     stage cannot fix is still being corrected properly within a step or two.
//                     Reversing the drift resets it.
//   HEADING_MAX_ROT   50 — cap on the steer. At 60 forward the outer wheel reaches 100 at rot 40,
//                     so the last 10 points mostly slow the inner wheel (a pivot).
//   HEADING_DEADBAND  20° — errors inside 20° are ignored: no steer, matrix blank, full speed.
//                     Was 10°, but the loop hunted across the narrower band, so a wide band is
//                     cheaper than a fight. Cost: the heading may sit up to 20° off the target,
//                     which is ~36 cm of side drift per metre travelled.
//
// LED: the matrix is split in two. The LEFT two columns show the COMPASS drift (a left chevron
// means the heading is left of target, a right chevron means right of target); the RIGHT two
// columns show the MOTOR correction. A 100/60 wheel pair turns right, so the right column shows a
// right chevron; 60/100 shows a left chevron. Both clear inside the dead band. The middle column
// separates them. Redrawn only when a direction changes, with led.plot (immediate, not blocking),
// so the compass loop is unaffected.
//
// Not part of the extension: put it in pxt.json's testFiles (one program at a time) when you flash.

const FORWARD_SPEED = 100
const CORRECTION_SPEED = 100    // same as forward: slowing the drive stalls both wheels
const STRAIGHT_STEP_MS = 500    // 2 Hz correction; each step holds 100 ± rot for 500 ms
const HEADING_KP = 1.0          // rot percent per degree; was 2.0, which hunted across the dead band
const HEADING_MIN_ROT = 20      // corrections start at 100/80; the ramp grows it if 80 will not move
const HEADING_STEP_ROT = 10     // extra rot per 500 ms step while the error stays above the band
const HEADING_MAX_ROT = 50      // never steer harder than this; the outer wheel is already at 100
const HEADING_DEADBAND = 20     // degrees; ignore errors inside this (~36 cm of drift per metre)

let running = false
let compassHeading: number = -1
let shownDrift = 0              // compass: 0 = none, 1 = left arrow, 2 = right arrow
let shownMotor = 0              // correction: 0 = none, 1 = left arrow, 2 = right arrow
let correctionSteps = 0         // consecutive steps the error has stayed above the dead band
let lastErrSign = 0             // sign of that drift, so a reversal resets the ramp

input.onButtonPressed(Button.A, function () {
    if (running) return
    if (!awaitLink()) return
    running = true
    driveStraight()
    running = false
})

// Stops after the current segment, so at most ~STRAIGHT_STEP_MS of travel remains.
input.onButtonPressed(Button.B, function () {
    running = false
})

// The immediate stop. A segment is driven with a timed move, so stopNow is what cuts it mid-way.
input.onButtonPressed(Button.AB, function () {
    running = false
    r300_movement.stop()
    basic.clearScreen()
    shownDrift = 0
    shownMotor = 0
})

// Filtered heading of the robot's FORWARD axis. The 3:1 low-pass is deliberately heavy: the motors
// make the raw value jump, and a jumpy heading is worse than a slow one for this loop.
//
// ⚠️ MOUNTING. The board is vertical in the chassis: the LED matrix and buttons face BACKWARD and
// the micro-USB port faces UP. So board +Y (the axis input.compassHeading() reports) points at the
// ceiling, which makes that API useless here, while +Z points backward and +X points RIGHT — both
// horizontal. Reading a display that faces backward means standing behind the robot and looking
// forward, so +X is on the ROBOT'S right: the field's left component is -mx, not +mx.
//
// Headings are compass-style: 0 = pointing north, 90 = east, so they rise clockwise. Forward is -Z,
// hence atan2(-mx, -mz). ⚠️ A sign error here is invisible until the robot moves — the chevron
// points at the opposite side of the drift and the steer drives INTO the error instead of out of
// it (that is what the first bench run did with +mx). If the board is ever remounted, re-derive this
// from the mounting; do not copy the formula.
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

// Draw both indicators from the current states. Compass on the left two columns, motor correction
// on the right two; the middle column is the divider.
function drawIndicators() {
    basic.clearScreen()
    if (shownDrift == 1) {                           // compass: heading left of target
        led.plot(1, 1); led.plot(0, 2); led.plot(1, 3)
    } else if (shownDrift == 2) {                    // compass: heading right of target
        led.plot(0, 1); led.plot(1, 2); led.plot(0, 3)
    }
    if (shownMotor == 1) {                           // wheels correcting left
        led.plot(4, 1); led.plot(3, 2); led.plot(4, 3)
    } else if (shownMotor == 2) {                    // wheels correcting right
        led.plot(3, 1); led.plot(4, 2); led.plot(3, 3)
    }
}

// Update the two directions from the current compass error and motor correction. Redraw only when
// a direction changes, so the cost is a few led.plot calls over the whole run. showArrow() is
// avoided because its default 400 ms interval would block this loop.
function updateIndicators(err: number, rot: number) {
    let wantDrift = 0
    if (err > HEADING_DEADBAND) wantDrift = 1
    else if (err < -HEADING_DEADBAND) wantDrift = 2
    let wantMotor = 0
    if (rot > 0) wantMotor = 2                        // positive rot turns right
    else if (rot < 0) wantMotor = 1                   // negative rot turns left
    if (wantDrift == shownDrift && wantMotor == shownMotor) return
    shownDrift = wantDrift
    shownMotor = wantMotor
    drawIndicators()
}

function driveStraight() {
    compassHeading = -1
    shownDrift = 0
    shownMotor = 0
    correctionSteps = 0
    lastErrSign = 0
    basic.clearScreen()
    // Not "target": the Blocks editor matches names case-insensitively; keep it unmistakable.
    const headingTarget = readHeading()
    while (running) {
        let rot = 0
        let fwd = FORWARD_SPEED
        let err = 0
        const h = readHeading()
        if (headingTarget >= 0 && h >= 0) {
            err = headingTarget - h
            if (err > 180) err -= 360
            if (err < -180) err += 360
            if (Math.abs(err) > HEADING_DEADBAND) {
                const sign = err > 0 ? 1 : -1
                // A drift that survives a correction gets a bigger one next step; a drift that
                // reverses starts over, so an overshoot does not immediately hunt back hard.
                if (sign != lastErrSign) correctionSteps = 0
                correctionSteps++
                lastErrSign = sign
                const base = Math.max(HEADING_MIN_ROT, Math.round(Math.abs(err) * HEADING_KP))
                const boost = (correctionSteps - 1) * HEADING_STEP_ROT
                rot = sign * Math.min(HEADING_MAX_ROT, base + boost)
                fwd = CORRECTION_SPEED
            } else {
                correctionSteps = 0
                lastErrSign = 0
            }
        } else {
            correctionSteps = 0
            lastErrSign = 0
        }
        updateIndicators(err, rot)
        // The timed move outlasts the loop period, so the next segment replaces it before the
        // motor board's deadline and the wheels never pause between corrections.
        r300_movement.startDrive(rot, fwd, STRAIGHT_STEP_MS + 40)
        basic.pause(STRAIGHT_STEP_MS)
    }
    basic.clearScreen()
    shownDrift = 0
    shownMotor = 0
    r300_movement.stop()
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
