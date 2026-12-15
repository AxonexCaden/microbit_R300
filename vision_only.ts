// vision_only.ts — VLM-only bench: the camera blocks with NO AI conversation.
//
// What this proves: "take a photo and ask" and "object detection for" both work on a robot
// straight from power-up — no conversation, no wake word, no mic — and the robot never leaves
// idle. Photo → vision model → the answer comes back HERE: text on the LED for A, a tick or a
// cross for B.
//
// To run it: put it in pxt.json's `testFiles` (replacing r300_demo.ts) and `pxt build`, then copy
// built/binary.hex onto the MICROBIT drive. It is a bench file: never in `files`.
//
//   A — one photo + one question; the answer scrolls on the LED.
//   B — R300 looks for the bottle; Yes/No from the verdict.
//
// The R300 decides whether a request can be served and answers st:"ok" or st:"err" e:"busy"; the
// library records that (`r300_status.accepted()`), so this program keeps no busy flag of its own.
// Its only job is to stay non-blocking: the wait and the scroll run in the background, so every
// press reaches the robot — to be served or refused — instead of queueing behind an LED animation.
//
// Both handlers wait for the link themselves (up to 20 s), so pressing early is fine.

let showGen = 0

// basic.showString() cannot be interrupted, and it spends one scroll step (interval ms) per LED
// column — five per character — so a 20-character answer owns the LED for about six seconds.
// Drawing one character at a time and re-checking the generation between them makes a newer
// answer take over in well under a second, and the time budget caps a long answer.
const kMaxShowMs = 2500

function showAnswer(text: string) {
    showGen += 1
    const gen = showGen
    if (text.length == 0) { basic.showIcon(IconNames.No); return }
    basic.clearScreen()
    const started = control.millis()
    for (let i = 0; i < text.length; i++) {
        if (gen != showGen) return                       // a newer answer is already drawing
        if (control.millis() - started > kMaxShowMs) return
        basic.showString(text.charAt(i), 30)
    }
    if (gen == showGen) basic.showIcon(IconNames.Yes)
}

// The robot said busy: nothing was taken, nothing will arrive, so no wait is started. Shown as
// an icon rather than scrolled text — "busy" costs five scroll steps per letter, and a refusal
// should be instant.
function refusedByR300() {
    basic.showIcon(IconNames.No)
}

input.onButtonPressed(Button.A, function () {
    if (!awaitLink()) return
    basic.clearScreen()                       // drop the previous answer at once
    showGen += 1                              // and tell its scroll to stop
    r300_camera.takePhoto("Is this a bottle? Answer with only one word: yes or no.")
    if (!r300_status.accepted()) { refusedByR300(); return }
    control.inBackground(function () {
        showAnswer(r300_camera.waitPhotoAnswer(20))
    })
})

input.onButtonPressed(Button.B, function () {
    if (!awaitLink()) return
    basic.clearScreen()
    showGen += 1
    r300_camera.startLooking("bottle")
    if (!r300_status.accepted()) { refusedByR300(); return }
    control.inBackground(function () {
        const saw = r300_camera.sawResult()
        showGen += 1
        if (saw) basic.showIcon(IconNames.Yes)
        else basic.showIcon(IconNames.No)
    })
})

// Bounded wait for the R300 link: the handshake takes a few seconds after R300 powers up.
function awaitLink(): boolean {
    let waited = 0
    while (!r300_status.isConnected() && waited < 20000) {
        basic.pause(100)
        waited += 100
    }
    return r300_status.isConnected()
}
