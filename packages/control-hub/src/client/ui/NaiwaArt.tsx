import type { ReactElement } from 'react'
import glance from '../../../assets/naiwa/glance.jpg'
import reach from '../../../assets/naiwa/reach.jpg'
import tilt from '../../../assets/naiwa/tilt.jpg'
import laugh from '../../../assets/naiwa/laugh.webp'
import thinking from '../../../assets/naiwa/thinking.webp'
import gestures from '../../../assets/naiwa/gestures.webp'

// Clip in source pixels as well as setting the viewport. A wider SVG can
// otherwise reveal a neighbouring gesture in its unused space.
function gesture(x: number, y: number, w: number, h: number) {
  return {
    src: gestures, width: 1254, height: 1254,
    viewBox: [x, y, w, h].join(' '),
    clip: `M${x} ${y}h${w}v${h}h-${w}Z`,
  }
}

// Viewports and clipping paths use the original sticker coordinates. Keep the
// source pixels intact, including the eyes and hands, and omit meme captions.
const artwork = {
  peek: gesture(62, 257, 510, 228),
  lean: gesture(820, 110, 380, 476),
  point: gesture(32, 680, 578, 514),
  approve: gesture(684, 670, 516, 524),
  iris: { src: tilt, width: 647, height: 633, viewBox: '326 64 40 39' },
  tilt: {
    src: tilt, width: 647, height: 633, viewBox: '127 39 385 430',
    clip: 'M129 470 L134 438 Q119 346 165 248 C180 220 206 211 292 77 Q330 20 400 55 Q416 64 426 86 Q445 94 431 123 C408 165 401 174 448 220 C487 261 520 352 505 433 L506 470 Z',
  },
  reach: {
    src: reach, width: 581, height: 581, viewBox: '65 16 453 472',
    clip: 'M91 319 C120 278 119 236 161 166 C206 92 201 35 278 21 Q342 11 379 73 Q402 83 383 116 L374 146 Q430 166 464 207 C527 197 527 301 467 283 L425 254 Q463 328 451 397 Q470 425 425 455 Q488 487 438 501 L396 489 Q330 549 137 531 L129 493 Q107 484 105 470 Q52 424 75 359 Q62 337 91 319 Z',
  },
  glance: {
    src: glance, width: 432, height: 437, viewBox: '107 75 322 247',
    clip: 'M155 323 C158 263 105 240 111 213 L120 192 Q102 158 136 133 C198 56 312 68 358 124 Q389 166 429 252 V323 Z',
  },
  laugh: { src: laugh, width: 283, height: 420, viewBox: '0 0 283 420' },
  thinking: { src: thinking, width: 369, height: 340, viewBox: '0 0 369 340' },
}

export type NaiwaPose = keyof typeof artwork

/** Decorative sticker with a scalable viewport and no external asset requests. */
export function NaiwaArt({ pose, className }: { pose: NaiwaPose, className: string }): ReactElement {
  const art = artwork[pose]
  return (
    <svg className={className} viewBox={art.viewBox} preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
      <image
        href={art.src}
        width={art.width}
        height={art.height}
        clipPath={'clip' in art ? `path("${art.clip}")` : undefined}
      />
    </svg>
  )
}
