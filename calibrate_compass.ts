// calibrate_compass.ts — force a fresh compass calibration on the micro:bit.
//
// The board stores ONE compass calibration and does not ask again on its own, so once it has been
// calibrated, input.compassHeading() / magneticForce() never show the tilt prompt again. This
// program runs the routine explicitly.
//
// Use it:
//   1. Put this file in pxt.json's testFiles (one program at a time) — or paste it into a blank
//      MakeCode project; it does not need the R300 extension.
//   2. Flash it. The board shows "A" and waits.
//   3. Press A when the board is in hand and ready to be tilted. It then shows "TILT TO FILL
//      SCREEN", then "DRAW A CIRCLE".
//   4. Tilt the board until every LED is lit, then rotate it through a circle until the screen
//      clears and the tick shows.
//   5. Flash the real program again. The calibration is stored on the board and survives the
//      reflash. (Pressing A again re-runs the routine, so no reflash is needed to recalibrate.)
//
// The board does not have to be in the robot: calibrate it loose, then put it back. Calibrating
// while mounted includes the chassis magnets in the fit, which is better if the robot is easy to
// tilt, but harder to do.

// Do not calibrate on power-up: the operator needs both hands free to hold and tilt the board, and
// the tilt prompt would run out while the board is still on the desk. Wait for A instead.
basic.showString("A")

input.onButtonPressed(Button.A, function () {
    basic.clearScreen()
    input.calibrateCompass()          // blocks until the operator finishes the routine
    basic.showIcon(IconNames.Yes)     // routine returned — the new fit is stored
})
