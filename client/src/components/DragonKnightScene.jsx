import React from 'react';

// The Dragon Fruit label's scene, in color: the knight's scoop has flown off its cone and put
// out the dragon's fire. Line work matches marketing/labels; the fills are this version's.
const LINE = '#073a50';
const CREAM = '#FAF6EE';
const DRAGON = '#86CDB0';
const DRAGON_DARK = '#4FA68A';
const CORAL = '#FA6F6B';
const PINK = '#FF8FA3';
const STEEL = '#C3D3DD';
const STEEL_DARK = '#93AAB9';
const RIVER = '#0f6893';
const WAFFLE = '#E9B872';
const GOLD = '#FFD36E';

const STAR = 'M0 -9 L2 -2 L9 0 L2 2 L0 9 L-2 2 L-9 0 L-2 -2 Z';
const SCOOP = 'M384 238 C380 222 398 214 408 221 C420 214 436 226 428 240 C436 252 424 260 414 256 C412 268 400 272 398 260 C388 262 378 252 384 244 Z';

function DragonKnightScene({ className }) {
  return (
    <svg
      className={className}
      viewBox="-24 -6 690 566"
      role="img"
      aria-label="A knight holds an empty ice cream cone like a sword. The pink scoop has flown across and splatted on a green dragon's snout, putting out its fire."
    >
      <rect x="-24" y="-6" width="690" height="566" fill="#CFE9F5" />
      <circle cx="396" cy="66" r="34" fill={GOLD} />
      <path d="M-24 420 C60 350 150 372 236 412 C330 350 440 356 520 404 C580 372 630 376 666 392 L666 500 L-24 500 Z" fill="#B4DCD2" />

      <g fill="none" stroke={LINE} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M232 62 C222 62 222 46 236 46 C238 32 262 32 266 46 C280 46 280 62 268 62 Z" fill="#fff" />
        <path d="M500 40 C490 40 490 24 504 24 C506 10 530 10 534 24 C548 24 548 40 536 40 Z" fill="#fff" />

        {/* Castle in the clouds */}
        <path d="M16 206 L16 138 L24 138 L24 148 L32 148 L32 138 L40 138 L40 148 L48 148 L48 138 L56 138 L56 206 Z" fill="#E3D3F0" />
        <path d="M30 206 L30 184 C30 176 42 176 42 184 L42 206 Z" fill="#8E77AD" />
        <path d="M36 114 L52 120 L36 126 Z" fill={CORAL} />
        <path d="M36 138 L36 114" />
        <path d="M6 214 C-4 214 -4 196 12 196 C14 184 36 184 40 196 C44 190 62 190 64 202 C76 202 76 214 64 214 Z" fill="#fff" />

        {/* Ground */}
        <path d="M-30 484 L0 482 C120 474 240 490 360 480 C480 472 560 488 640 480 L672 478 L672 566 L-30 566 Z" fill="#9BD08F" />
        <path d="M14 500 L18 492 L22 500 M26 500 L30 492 L34 500 M560 502 L564 494 L568 502 M300 504 L304 496 L308 504" stroke="#3F8455" />
        <path d="M150 514 C170 510 190 516 210 512 M420 518 C450 514 480 520 510 516" stroke="#3F8455" />
        <circle cx="250" cy="508" r="4" fill={GOLD} />
        <circle cx="520" cy="534" r="4" fill={PINK} />
        <circle cx="90" cy="528" r="4" fill="#fff" />

        {/* Dragon */}
        <g transform="translate(190 85) scale(0.7)" strokeWidth="4.6">
          <path d="M478 218 C496 140 556 100 640 104 C618 124 614 148 608 172 C594 152 572 158 562 180 C550 160 530 168 520 198 C514 208 506 216 500 224 Z" fill={CORAL} />
          <path d="M486 214 L606 112 M490 216 L568 154" />
          <path d="M588 552 C620 560 634 542 628 522 C625 510 616 508 606 516 Z" fill={DRAGON} />
          <path d="M518 292 L540 284 L530 310 Z M534 332 L558 326 L542 354 Z M538 374 L562 370 L542 396 Z" fill={CORAL} />
          <path d="M436 297 C462 340 452 400 432 440 C394 470 402 540 446 556 L575 560 C615 558 625 480 590 445 C572 428 552 424 544 418 C550 360 540 300 498 252 Z" fill={DRAGON} />
          <path d="M438 442 C402 472 408 536 448 554 L488 555 C508 512 486 462 438 442 Z" fill="#F6E7B8" stroke="none" />
          <path d="M436 297 C462 340 452 400 432 440 C394 470 402 540 446 556" />
          <path d="M424 474 Q446 484 470 474 M416 502 Q448 514 484 502 M426 530 Q454 542 486 530" stroke="#C9AE62" />
          <path d="M520 462 Q538 474 556 462 M522 500 Q540 512 558 500 M548 480 Q566 492 584 480 M546 524 Q564 536 582 524" stroke={DRAGON_DARK} />
          <path d="M430 563 C430 548 472 548 474 563 Z" fill={DRAGON_DARK} />
          <path d="M552 563 C552 548 596 548 598 563 Z" fill={DRAGON_DARK} />
          <path d="M445 200 C452 160 475 148 495 145 C488 165 484 182 478 208 Z" fill={GOLD} />
          <path d="M466 212 C492 188 512 186 528 186 C516 200 506 214 496 234 Z" fill={GOLD} />
          <path d="M300 232 C300 205 340 190 395 190 C450 190 490 210 498 250 C500 280 470 296 430 298 C380 300 310 285 300 262 C296 252 296 242 300 232 Z" fill={DRAGON} />
          <path d="M322 264 L326 277 L332 266 Z M348 268 L352 281 L358 269 Z M376 270 L380 283 L386 270 Z M406 270 L410 282 L415 269 Z" fill="#fff" />
          <path d="M302 258 C340 270 400 272 452 262" />
          <circle cx="462" cy="244" r="10" fill={PINK} stroke="none" opacity="0.75" />
          <circle cx="410" cy="227" r="12" fill="#fff" stroke="none" />
          <path d="M392 212 L430 222" />
          <circle cx="408" cy="228" r="5.5" fill={LINE} stroke="none" />
        </g>

        {/* The scoop, splatted */}
        <g transform="translate(-141.4 -86.1) scale(1.35)" strokeWidth="2.4">
          <path d="M404 256 L404 282 C404 290 413 290 413 282 L413 254" fill={PINK} />
          <path d={SCOOP} fill={PINK} />
          <path d="M391 231 C392 227 396 225 400 226" stroke="#fff" />
          <path d="M409 254 L409 278" stroke={PINK} strokeWidth="5" />
          <path d="M398 244 l3 -2 M414 234 l2 3 M407 247 l3 1 M417 246 l3 -2 M405 233 l2 -2" stroke={LINE} strokeWidth="1.8" />
        </g>
        <path d="M440 212 L448 204 M372 214 L366 206" />
        <path d="M300 236 C330 220 356 222 376 234" strokeDasharray="2 9" />

        {/* What's left of the fire */}
        <circle cx="388" cy="190" r="8" fill="#fff" />
        <circle cx="372" cy="170" r="11" fill="#fff" />
        <circle cx="392" cy="143" r="14" fill="#fff" />
        <path d="M330 150 C320 138 340 132 330 118 M346 130 C336 118 356 112 346 98" stroke="#fff" />
        <text x="262" y="188" fontFamily="'DM Mono', monospace" fontSize="22" fontWeight="500" fill={LINE} stroke="none" transform="rotate(-10 262 188)">PFFT!</text>

        {/* Knight */}
        <path d="M84 360 L86 472 L106 472 L108 372 L112 372 L114 472 L134 472 L136 360 Z" fill={STEEL_DARK} />
        <path d="M82 470 L106 470 L106 482 L74 482 C74 476 80 472 82 470 Z" fill={STEEL} />
        <path d="M114 470 L138 470 C142 474 146 478 146 482 L114 482 Z" fill={STEEL} />
        <path d="M110 250 C104 230 128 222 142 232 C132 236 130 244 124 252 Z" fill={CORAL} />
        <path d="M86 272 C86 244 134 244 134 272 L134 290 L86 290 Z" fill={STEEL} />
        <path d="M92 270 L128 270 M110 270 L110 290" />
        <path d="M134 302 L188 284 L194 302 L138 324 Z" fill={STEEL_DARK} />
        <path d="M84 294 L136 294 L142 360 L78 360 Z" fill={STEEL} />
        <path d="M80 346 L141 346 L142 360 L78 360 Z" fill={CORAL} />
        <path d="M46 306 L82 306 L82 350 C82 368 64 376 64 376 C64 376 46 368 46 350 Z" fill={RIVER} />
        <path d="M64 312 L64 366 M52 330 L76 330" stroke={CREAM} strokeWidth="5" />

        {/* The cone, held like a sword */}
        <path d="M196 292 L259.5 225.3 L284.5 268.7 Z" fill={WAFFLE} />
        <ellipse cx="272" cy="247" rx="8" ry="25" transform="rotate(-30 272 247)" fill="#B9803F" />
        <path d="M196 292 L261 234 M196 292 L271 262 M227.75 258.65 L240.25 280.35 M243.6 242 L262.4 274.5" stroke="#8A5A24" strokeWidth="2.4" />
        <circle cx="196" cy="293" r="9" fill={STEEL} />

        {[[560, 90], [150, 110], [306, 336]].map(([x, y]) => (
          <path key={x} d={STAR} transform={`translate(${x} ${y})`} fill={GOLD} />
        ))}
      </g>
    </svg>
  );
}

export default DragonKnightScene;
