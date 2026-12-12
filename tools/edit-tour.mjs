// Edit decision list for the December 12 browser recording.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const clips = [
  [3, 4, 'PROJECT ARROW     /     12.12.26'],
  [11, 4, '01     INVENTORY     /     258.36 tCO2e'],
  [16, 4, '02     PREDICT     /     2027'],
  [39, 4, '03     RETRAIN     /     MODEL HISTORY'],
  ['owner-savings-scenario', 4, '04     SAVINGS     /     FIVE-YEAR PAYBACK'],
  [50, 4, '05     BUDGET     /     PATH TO 2030'],
  [64, 4, '06     EXPORT     /     GUEST QR'],
  [69, 3, '07     SIGN-OFF     /     AUDIT TRAIL'],
  ['hotel-reporting', 3, 'HOTEL REPORTING     /     OFFLINE MODE'],
  ['verifier', 3, 'VERIFIER     /     EVIDENCE REVIEW'],
  ['policy-research', 3, 'POLICY     /     NATIONAL OVERVIEW'],
  ['administration', 3, 'ADMIN     /     PROPERTY REGISTER'],
  [4, 3, 'PROJECT ARROW     /     SRI LANKA'],
]
const run = (args) =>
  execFileSync(
    'ffmpeg',
    ['-loglevel', 'error', '-y', '-threads', '2', ...args],
    { stdio: 'inherit' },
  )
const files = []
for (const [i, [src, len, title]] of clips.entries()) {
  if (process.argv.includes('--preview') && i === 11) process.exit(0)
  const file = 'scene' + i + '.mp4'
  if (process.argv.includes('--resume') && i < 11) {
    files.push("file '" + file + "'")
    continue
  }
  const live = typeof src === 'number'
  const input = live
    ? ['-ss', String(src), '-i', 'runtime/tour.webm']
    : ['-loop', '1', '-i', 'screenshots/local/' + src + '.png']
  const filter =
    (live
      ? 'scale=1280:800'
      : 'scale=1280:-2,crop=1280:800:0:(ih-800)*min(t/' + len + '\\,1)') +
    ",setsar=1,drawbox=y=728:w=iw:h=72:color=0x161123@0.96:t=fill,drawtext=fontfile='C\\:/Windows/Fonts/segoeuib.ttf':text='" +
    title +
    "':x=38+55*exp(-7*t):y=748:fontsize=24:fontcolor=0xffdeca,drawtext=fontfile='C\\:/Windows/Fonts/segoeui.ttf':text='SYNTHETIC DATA':x=w-tw-38:y=753:fontsize=15:fontcolor=white,drawbox=y=726:h=3:w=" +
    Math.round((1280 * (i + 1)) / clips.length) +
    ':color=0xffac80:t=fill,fade=in:0:5,fade=out:' +
    (len * 25 - 6) +
    ':6'
  run([
    ...input,
    '-t',
    String(len),
    '-vf',
    filter,
    '-r',
    '25',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-preset',
    'veryfast',
    '-crf',
    '17',
    '-pix_fmt',
    'yuv420p',
    'runtime/' + file,
  ])
  files.push("file '" + file + "'")
}
writeFileSync('runtime/list.txt', files.join('\n'))
const duration = clips.reduce((n, c) => n + c[1], 0)
const audio = Buffer.alloc(48000 * duration * 2)
for (let i = 0; i < audio.length / 2; i++) {
  const t = i / 48000,
    u = t % 0.5,
    v = t % 2
  const root = [146.83, 110, 130.81, 98][Math.floor(t / 2) % 4]
  const phase = Math.PI * 2 * root
  const note = [2, 3, 4, 6, 4, 3, 2, 3][Math.floor(t * 2) % 8]
  const sound =
    0.18 * Math.sin(phase * v) * Math.sin((v * Math.PI) / 2) +
    0.17 * Math.sin(phase * note * u) * Math.exp(-7 * u) * Math.min(1, u * 90) +
    0.18 * Math.sin(320 * u + 5 * (1 - Math.exp(-50 * u))) * Math.exp(-22 * u)
  audio.writeInt16LE(
    Math.round(22000 * sound * Math.min(1, t, duration - t)),
    i * 2,
  )
}
writeFileSync('runtime/score.pcm', audio)
run([
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  'runtime/list.txt',
  '-f',
  's16le',
  '-ar',
  '48000',
  '-ac',
  '1',
  '-i',
  'runtime/score.pcm',
  '-c:v',
  'copy',
  '-c:a',
  'aac',
  '-movflags',
  '+faststart',
  'Arrow-12-12-26.mp4',
])
