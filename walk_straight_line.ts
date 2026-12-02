// walk_straight_line.ts — compass straight-line bench: drive forward and steer against the
// micro:bit's compass heading. No camera, no AI, no turns. Press A and the robot should hold a
// heading; B stops after the current segment; A+B stops the wheels now.
//
// ⚠️ Calibrate the compass first: the micro:bit shows "TILT TO FILL SCREEN", then "DRAW A CIRCLE".
// The result is stored on the board, so it is a one-time job. Do it before mounting the board in
// the robot if the robot is hard to tilt.
//
// ⚠️ There is no gyro on the micro:bit; the magnetometer is the only heading source. It sits near
// the R300's motors and speaker, so the reading is filtered, small errors are ignored, and the
// steer is capped. If the robot weaves, raise HEADING_DEADBAND or lower HEADING_KP. If it still
// curves, the compass is too disturbed and the R300's gyro is the right sensor.
//
// Tuning:
//   FORWARD_SPEED     85% — the test speed
//   STRAIGHT_STEP_MS  correction period. 100 ms = 10 Hz, 50 ms = 20 Hz, 120 ms = ~8 Hz.
//                     The practical floor is ~50 ms: each correction is a UART round trip, and
//                     the motor board parses one command per ~20 ms read window. Above ~20 Hz a
//                     correction can be coalesced or lost, so 10 Hz is the safe starting point.
//   HEADING_KP        rot percent per degree of heading error
//   HEADING_MAX_ROT   cap on the steer
//   HEADING_DEADBAND  ignore smaller errors (degrees)
//
// Not part of the extension: put it in pxt.json's testFiles (one program at a time) when you flash.

const FORWARD_SPEED = 85
const STRAIGHT_STEP_MS = 100    // ~10 Hz correction
const HEADING_KP = 1.0          // rot percent per degree of heading error
const HEADING_MAX_ROT = 30      // never steer harder than this
const HEADING_DEADBAND = 3      // degrees; smaller errors are not worth chasing

let running = false
let compassHeading: number = -1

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
})

// Filtered compass heading. Returns -1 when no usable reading is available. The 3:1 low-pass is
// deliberately heavy: the motors make the raw value jump, and a jumpy heading is worse than a
// slow one for this loop.
function readHeading(): number {
    const raw = input.compassHeading()
    if (raw < 0) return -1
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

function driveStraight() {
    compassHeading = -1
    // Not "target": the Blocks editor matches names case-insensitively; keep it unmistakable.
    const headingTarget = readHeading()
    while (running) {
        let rot = 0
        const h = readHeading()
        if (headingTarget >= 0 && h >= 0) {
            let err = headingTarget - h
            if (err > 180) err -= 360
            if (err < -180) err += 360
            if (Math.abs(err) > HEADING_DEADBAND) {
                rot = r300.clamp(Math.round(err * HEADING_KP), -HEADING_MAX_ROT, HEADING_MAX_ROT)
            }
        }
        // The timed move outlasts the loop period, so the next segment replaces it before the
        // motor board's deadline and the wheels never pause between corrections.
        r300_movement.startDrive(rot, FORWARD_SPEED, STRAIGHT_STEP_MS + 40)
        basic.pause(STRAIGHT_STEP_MS)
    }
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
