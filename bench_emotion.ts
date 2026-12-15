// bench_emotion.ts — 按一下掣換下一個 R300 眼睛標準表情。
//
// 用 array + `%` 做 loop：每按一下下一個，Delicious 之後返去 Happy。
// 唔用 custom1/2/3（bonus slot 要有 GIF Replacer 寫入先有圖）。
//
// 用佢：
//   將呢個 file 放落 pxt.json 嘅 testFiles（一次一個 program），再行
//   `python3 scripts/custom_release.py --name bench_emotion`。
// 開機後等 R300 handshake 完（約 10–15 秒）先開始；A 或 B 都係下一個。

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

let faceIndex = 0
let ready = false

function nextFace(): void {
    r300.emoji(kFaces[faceIndex])
    faceIndex = (faceIndex + 1) % kFaces.length
}

input.onButtonPressed(Button.A, function () {
    if (!(ready && r300_status.isConnected())) return
    nextFace()
})

input.onButtonPressed(Button.B, function () {
    if (!(ready && r300_status.isConnected())) return
    nextFace()
})

basic.showIcon(IconNames.Heart)
while (!r300_status.isConnected()) {
    basic.showIcon(IconNames.Asleep)
    basic.pause(200)
}
basic.clearScreen()
ready = true
