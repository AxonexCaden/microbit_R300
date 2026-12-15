// bench_all.ts — 一個檔掃完 R300 重要功能：A 逐個試，B 急停。
//
//   A 按一下   跑下一個（1→9 循環），LED 先顯示號碼，再顯示結果
//   B 按一下   急停：摩打停 ＋ dance off，cycle 歸零
//
//   1  leg_set     前行 100% 2 s       timed：摩打板要行足 2 秒，唔係 0.5 秒
//   2  arm_set     兩隻手 Up（0/0）
//   3  arm_set     只送 a2 ＝ 左手     兩隻一齊郁睇唔出邊隻冇接，所以單邊分開試
//   4  arm_set     只送 a1 ＝ 右手
//   5  dance_set   on                  2026-12-08 之後嘅新名
//   6  bduck_dance_set on              舊 hex 嘅名，R300 要當前名接受（回 ok，唔係 noop）
//   7  dance_set   off
//   8  cam_ask     "what is this?" ＋ 等答案
//   9  detect_set  "bottle" ＋ 等判決
//  10  song_set    ix=0（ActiveSummer，摩打唔郁）
//  11  vol_set     50（音量）
//  12  emo_set     funny（表情）
//
// 結果：✓ ＝ R300 回 `ok`；✗ ＝ 唔係 ok（原因睇 R300 個 log，LED 唔顯示字慳 flash）。
// ⚠️ 5／6 開舞之後要按 7 停咗先再開，`on:1` 有人跳緊會回 badarg（唔 replace）。
// ⚠️ 8／9 要等 vision（R300 上限 ~20 s），其間唔好按。
// ⚠️ 呢個 program 已經頂住 micro:bit 嘅 flash 上限 —— 加任何一步之前先減一步。

const kSteps = 12
const kSettleMs = 40      // A+B 兩粒幾乎同時，等一等再判斷

let step = 0

function ok(r: string, label: string) {
    basic.showString(label, 30)
    basic.showIcon(r == "ok" ? IconNames.Yes : IconNames.No)
}

function runStep(n: number) {
    if (n == 1) {
        ok(r300.motor(0, 100, 2000), "1")
        basic.pause(1800)          // 動作仲有 200 ms 剩時再報一次：嗰刻車轆應該仲轉緊
        basic.showIcon(IconNames.Yes)
    }
    else if (n == 2) ok(r300.arm(0, 0), "2")
    else if (n == 3) ok(r300.arm(-1, 0), "3")     // 左手：只送 a2
    else if (n == 4) ok(r300.arm(0, -1), "4")     // 右手：只送 a1
    else if (n == 5) ok(r300.send("dance_set", "{\"on\":1}"), "5")
    else if (n == 6) ok(r300.send("bduck_dance_set", "{\"on\":1}"), "6")
    else if (n == 7) ok(r300.send("dance_set", "{\"on\":0}"), "7")
    else if (n == 8) {
        r300_camera.takePhoto("what is this?")
        basic.showString("8", 30)
        basic.showIcon(r300_camera.waitPhotoAnswer(20).length > 0 ? IconNames.Yes : IconNames.No)
    } else if (n == 9) {
        r300_camera.startLooking("bottle")
        basic.showString("9", 30)
        basic.showIcon(r300_camera.sawResult() ? IconNames.Yes : IconNames.No)
    }
    else if (n == 10) ok(r300.song(0), "10")
    else if (n == 11) ok(r300.volume(50), "11")
    else ok(r300.emoji(r300.Emoji.Funny), "12")
}

input.onButtonPressed(Button.A, function () {
    basic.pause(kSettleMs)
    if (input.buttonIsPressed(Button.B)) return        // A+B：交俾 B 條 handler 急停
    step = step % kSteps + 1
    runStep(step)
})

// 唯一嘅安全出口：先停摩打（stopNow 可以打斷進行中嘅請求），再叫 dance 停。
input.onButtonPressed(Button.B, function () {
    basic.showIcon(IconNames.Square)
    r300.stopNow()
    r300.send("dance_set", "{\"on\":0}")
    step = 0
})

r300.connect()
basic.showIcon(IconNames.SmallDiamond)
