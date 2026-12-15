// bench_all.ts — 4 個 loop 模式掃 R300 主要功能：A 轉模式，B 急停。
//
//   A 按一下   下一個模式（1→2→3→4→1），LED 顯示號碼，跟住個模式一路 loop
//   B 按一下   急停：摩打即刻停 ＋ dance off，返去 idle；再按 A 由模式 1 開始
//
//   1  leg_set + arm_set   前行／後行／左轉／右轉，配雙手 Up／Down、單手 Up（4 拍一個循環）
//   2  emo_set             19 面標準表情輪流，每面 1 秒
//   3  cam_ask             "what is this?" ＋ 等 vision 答案（最多 20 秒）
//   4  dance_set           on → 等 32 秒（bduck 最後一拍 30.998 s）→ off → 隔 1 秒再開
//
// 結果：✓ ＝ R300 回 `ok`；✗ ＝ 唔係 ok（原因睇 R300 個 log，LED 唔顯示字慳 flash）。
// 模式 1 個 ✓/✗ 係 leg_set 同 arm_set 兩個都回 ok 先算 ✓。
//
// ⚠️ A 只係改 mode／gen，自己唔 send 嘢：而家個 loop 見到 gen 變就喺 50 ms 內退出，main loop
//    接住開新 mode。走嘅時候 main loop 會補手尾 —— 模式 1 補 stopNow()（車轆唔好帶落下一
//    模式）、模式 4 補 dance off。
// ⚠️ dance_set 冇「跳完」通知，R300 亦唔會 replace 跳緊嘅舞（on:1 會回 badarg），所以要等
//    32 秒先再開；A 或 B 一按就即刻 dance off。
// ⚠️ 得 B 一條 handler 會喺 loop 中途 send（stopNow 本身識打斷 in-flight 請求）。
// ⚠️ 呢個 program 都貼住 micro:bit 嘅 flash 上限 —— 加任何一步之前先減一步。

const kModes = 4
const kSettleMs = 40        // A+B 兩粒幾乎同時，等一等再判斷
const kStepMs = 700         // 模式 1 每拍 leg_set 嘅 ms
const kDanceMs = 32000      // 模式 4：bduck 最後一拍 30.998 s，加少少 cushion

const kFaces = [
    r300.Emoji.Happy,
    r300.Emoji.Sad,
    r300.Emoji.Angry,
    r300.Emoji.Surprised,
    r300.Emoji.Shocked,
    r300.Emoji.Confused,
    r300.Emoji.Funny,
    r300.Emoji.Laughing,
    r300.Emoji.Silly,
    r300.Emoji.Crying,
    r300.Emoji.Embarrassed,
    r300.Emoji.Loving,
    r300.Emoji.Kissy,
    r300.Emoji.Winking,
    r300.Emoji.Cool,
    r300.Emoji.Confident,
    r300.Emoji.Suspicious,
    r300.Emoji.Relaxed,
    r300.Emoji.Delicious,
]

let mode = 0
let gen = 0

function same(m: number, g: number): boolean {
    return mode == m && gen == g
}

// 等到 end（control.millis() 時間）為止，每 50 ms 睇一次 A／B 有冇改 gen。
function waitUntil(end: number, m: number, g: number): boolean {
    while (control.millis() < end) {
        if (!same(m, g)) return false
        basic.pause(50)
    }
    return same(m, g)
}

function showResult(ok: boolean): void {
    basic.showIcon(ok ? IconNames.Yes : IconNames.No)
}

function showMode(m: number): void {
    if (m == 1) basic.showString("1", 30)
    else if (m == 2) basic.showString("2", 30)
    else if (m == 3) basic.showString("3", 30)
    else basic.showString("4", 30)
}

// 1 — leg_set + arm_set
function step(m: number, g: number, ro: number, fd: number, a1: number, a2: number): boolean {
    if (!same(m, g)) return false
    const end = control.millis() + kStepMs
    const leg = r300.motor(ro, fd, kStepMs)
    if (!same(m, g)) return false
    const arm = r300.arm(a1, a2)
    showResult(leg == "ok" && arm == "ok")
    return waitUntil(end, m, g)
}

function loopLegArm(m: number, g: number): void {
    while (same(m, g)) {
        if (!step(m, g, 0, 80, 0, 0)) return        // 前行，兩手 Up
        if (!step(m, g, 0, -80, 90, 90)) return     // 後行，兩手 Down
        if (!step(m, g, -60, 0, -1, 0)) return      // 左轉，左手 Up（a2；a1 唔郁）
        if (!step(m, g, 60, 0, 0, -1)) return       // 右轉，右手 Up（a1；a2 唔郁）
    }
}

// 2 — emo_set，19 面輪流
function loopEmotion(m: number, g: number): void {
    let i = 0
    while (same(m, g)) {
        const end = control.millis() + 1000
        const r = r300.emoji(kFaces[i])
        i = (i + 1) % kFaces.length
        showResult(r == "ok")
        if (!waitUntil(end, m, g)) return
    }
}

// 3 — cam_ask ＋ 等答案：自己數 photoSeq，等嘅時候 A／B 可以即刻走
function loopPhoto(m: number, g: number): void {
    while (same(m, g)) {
        r300_camera.takePhoto("what is this?")
        let got = false
        if (r300_status.accepted()) {
            const before = r300.photoSeq
            const deadline = control.millis() + 20000
            while (control.millis() < deadline) {
                if (r300.photoSeq != before) { got = r300.lastPhotoAnswer.length > 0; break }
                if (!same(m, g)) return
                basic.pause(50)
            }
        }
        if (!same(m, g)) return
        showResult(got)
        if (!waitUntil(control.millis() + 1000, m, g)) return
    }
}

// 4 — dance_set on → 等佢跳完 → off
function loopDance(m: number, g: number): void {
    while (same(m, g)) {
        const end = control.millis() + kDanceMs
        const on = r300.send("dance_set", "{\"on\":1}")
        if (!same(m, g)) break
        showResult(on == "ok")
        if (!waitUntil(end, m, g)) break
        const off = r300.send("dance_set", "{\"on\":0}")
        if (!same(m, g)) break
        showResult(off == "ok")
        if (!waitUntil(control.millis() + 1000, m, g)) break
    }
    r300.send("dance_set", "{\"on\":0}")    // 中途走（A 轉模式／B 急停）都要確保舞停咗
}

input.onButtonPressed(Button.A, function () {
    basic.pause(kSettleMs)
    if (input.buttonIsPressed(Button.B)) return        // A+B：交俾 B 條 handler 急停
    mode = mode % kModes + 1
    gen++
    showMode(mode)
})

// 唯一嘅安全出口：先停摩打（stopNow 可以打斷進行中嘅請求），再叫 dance 停。
// 順序緊要：stop 一定要行先，唔好俾 showIcon（600 ms）拖住。
input.onButtonPressed(Button.B, function () {
    mode = 0
    gen++
    r300.stopNow()
    r300.send("dance_set", "{\"on\":0}")
    basic.showIcon(IconNames.Square)
})

r300.connect()
basic.showIcon(IconNames.SmallDiamond)

// main loop — 所有 request 由呢度送（B 除外）：每個 mode 嘅 function 一路跑到 gen 變。
while (true) {
    const m = mode
    const g = gen
    if (m == 1) {
        loopLegArm(m, g)
        if (mode != 0) r300.stopNow()     // 轉模式：車轆唔好帶落下一拍
    }
    else if (m == 2) loopEmotion(m, g)
    else if (m == 3) loopPhoto(m, g)
    else if (m == 4) loopDance(m, g)
    else basic.pause(50)
}
