// tof_walk_stop.ts — drive forward and stop the wheels when the VL53L0X sees something closer than
// STOP_MM. The matrix shows the live distance as a bar while it does.
//
// To run it:
//   1. Add the "Rangefinder" extension in MakeCode (Extensions → search "Rangefinder"). It is NOT a
//      dependency of this R300 extension, so a project without it will not compile this file.
//   2. Put tof_walk_stop.ts in pxt.json's `testFiles` — ALONE. A second program there compiles into
//      the same hex, and that alone can be over the flash limit.
// It is a bench file: never in `files`.
//
// ⚠️ FLASH — why there are no digits here. basic.showNumber drags in the font, the scroll engine
// and number->string; showString adds string literals on top. The extension's own showNumber calls
// (r300.ts:953, 980, 1251, the ask/detect refusals) sit in functions this program never calls, so
// pxt drops them and none of that machinery was in the hex until this file used it — which is the
// ~1 KB that pushed the build over ("too large by 1084 bytes"). led.plot is core and tiny, so the
// readout is drawn as LEDs instead: a bar for the distance, an X for the no-target sentinel, a
// centre dot for a dead sensor. No strings, no icons, no background fiber.
//
// Wiring on the micro:bit edge connector: SDA = pin 20, SCL = pin 19, plus 3V and GND. If the
// reading stays 0 with the sensor connected, suspect the bus before the program: the VL53L0X
// answers at address 0x29, and its ID register 0xC0 reads 0xEE on a live part.
//
// LED: one full column per BAR_MM, filled left to right, capped at a full matrix (1000 mm+). At
// STOP_MM the bar is showing 2-3 columns. Over TOF_ERR_MM the matrix is an X: 8190/8191 is the
// VL53L0X's "nothing in range" sentinel, not a distance. A single centre dot means the sensor
// answered nothing at all (the extension's I2C timeout).
//
// ⚠️ The wheels: A starts the robot at 100/100. It stops the instant a reading under STOP_MM
// arrives and stays stopped until A is pressed again. A+B stops at any time. A reading of 0 counts
// as "too close" on purpose: a dead sensor must stop the robot, not blind it.
//
// R300's 1 Hz `tof_get` poll is NOT answered here (it gets `noop`); copy the handler from
// tof_sensor.ts if the robot side needs to see the same reading.

const STOP_MM = 500             // anything closer than this stops the wheels
const TOF_ERR_MM = 8100         // above this the reading is the no-target sentinel, not a distance
const BAR_MM = 200              // one full LED column per this many mm; a full matrix is 1000 mm
const DRIVE_SPEED = 100         // full speed; these motors do not move below ~85
const DRIVE_REFRESH_MS = 500    // re-send the timed move this often, so it never runs out
const TOF_POLL_MS = 25          // extra wait after each read; the sensor's own ranging is ~30 ms

Rangefinder.init()

let driving = false
let drawn = -1                  // last value drawn, so the matrix is only redrawn when it changes

// Draw the reading in LEDs. Cheap enough (and fast enough) to call straight from the loop, which is
// what removes the display fiber and everything showNumber would have linked.
function drawDistance(mm: number) {
    if (mm == drawn) return
    drawn = mm
    basic.clearScreen()
    if (mm == 0) {                          // I2C timeout: nothing was read at all
        led.plot(2, 2)
        return
    }
    if (mm > TOF_ERR_MM) {                  // no-target sentinel: not a distance
        for (let i = 0; i < 5; i++) {
            led.plot(i, i)
            led.plot(4 - i, i)
        }
        return
    }
    // At least one column for any real reading, so a near object never looks like a blank screen.
    const cols = Math.max(1, Math.min(5, Math.floor(mm / BAR_MM)))
    for (let c = 0; c < cols; c++) {
        for (let r = 0; r < 5; r++) {
            led.plot(c, r)
        }
    }
}

input.onButtonPressed(Button.A, function () {
    driving = true
})

input.onButtonPressed(Button.AB, function () {
    driving = false
    r300_movement.stop()
})

// Bounded wait for the R300 link: the handshake takes a few seconds after R300 powers up. If it
// never lands, the sends below fail and are retried — no icon, see the flash note above.
awaitLink()

let nextSend = 0
// One loop owns sensor, display and wheels. Rangefinder.distance() blocks ~30 ms and drawDistance
// costs about a millisecond, so the stop decision stays within ~60 ms of the reading it acts on.
while (true) {
    const d = Rangefinder.distance()
    // 0 is the extension's I2C timeout. The part loses its configuration when its power is removed,
    // so a replugged sensor needs the init again; init() is safe to repeat.
    if (d == 0) Rangefinder.init()
    drawDistance(d)
    if (driving) {
        // < STOP_MM covers 0 as well: a sensor that cannot read must stop the robot rather than let
        // it drive on a reading that is not there. A no-target sentinel (over TOF_ERR_MM) is far
        // away, so it never stops it.
        if (d < STOP_MM) {
            driving = false
            r300_movement.stop()
        } else if (control.millis() >= nextSend) {
            r300_movement.startDrive(0, DRIVE_SPEED, DRIVE_REFRESH_MS * 2)
            nextSend = control.millis() + DRIVE_REFRESH_MS
        }
    }
    basic.pause(TOF_POLL_MS)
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
