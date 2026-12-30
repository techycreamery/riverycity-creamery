import React, { useEffect, useState } from 'react';
import { prefersStill, useDisplay } from '../lib/displaySettings';
import conePatch from '../assets/banner_motion/cone_patch.webp';
import eggPatch from '../assets/banner_motion/egg_patch.webp';
import pailPatch from '../assets/banner_motion/pail_patch.webp';
import snowmanPatch from '../assets/banner_motion/snowman_patch.webp';
import sunPatch from '../assets/banner_motion/sun_patch.webp';
import sun from '../assets/banner_motion/sun_sun.webp';
import tieCollar from '../assets/banner_motion/tie_collar.webp';
import tiePatch from '../assets/banner_motion/tie_patch.webp';
import tie from '../assets/banner_motion/tie_tie.webp';
import turkeyHead from '../assets/banner_motion/turkey_head.webp';
import turkeyPatch from '../assets/banner_motion/turkey_patch.webp';

// The moving parts of each built-in banner picture, laid over it on the same
// 1400 × 1400 grid and cropped the same way. A patch hides a piece that's drawn in the
// picture so it can move (made by marketing/banners/layers.sh). The movements are in
// BannerMotion.css.

const NAVY = '#073a50';
const rad = (degrees) => (degrees * Math.PI) / 180;
const list = (count, make) => Array.from({ length: count }, (_, index) => make(index));
const At = ({ x = 0, y = 0, turn = 0, scale = 1, children }) => <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${scale})`}>{children}</g>;
const Piece = ({ src, box: [x, y, width, height] }) => <image href={src} x={x} y={y} width={width} height={height} />;
const wait = (seconds, every) => ({ animationDelay: `${seconds}s`, ...(every ? { animationDuration: `${every}s` } : {}) });
const HEART = 'M0 30C-6 24-34 6-34-14C-34-28-24-36-14-36C-6-36-2-31 0-26C2-31 6-36 14-36C24-36 34-28 34-14C34 6 6 24 0 30Z';
const SPARKLE = 'M0-34Q4-4 34 0Q4 4 0 34Q-4 4-34 0Q-4-4 0-34Z';

function Burst({ x, y, r, colors: [one, two], delay, every }) {
  return (
    <At x={x} y={y}>
      <g className="bm-burst" style={wait(delay, every)}>
        {list(20, (index) => {
          const angle = rad(index * 18);
          const length = index % 2 ? 1 : 0.72;
          const [dx, dy] = [Math.cos(angle) * r, Math.sin(angle) * r];
          return (
            <React.Fragment key={index}>
              <line x1={dx * 0.24} y1={dy * 0.24} x2={dx * length} y2={dy * length} stroke={index % 2 ? one : two} strokeWidth={r * 0.036} strokeLinecap="round" />
              <circle cx={dx * (length + 0.13)} cy={dy * (length + 0.13)} r={r * 0.04} fill={index % 2 ? two : one} />
            </React.Fragment>
          );
        })}
      </g>
    </At>
  );
}

// The year being rung in: next year until December ends, then this one.
export function newYearOf(date = new Date()) {
  return date.getFullYear() + (date.getMonth() >= 6 ? 1 : 0);
}

const DIGIT = 188;
const ROLL = 330;
function Year({ year }) {
  const before = String(year - 1);
  const digits = [...String(year)];
  const text = { textAnchor: 'middle', fontSize: 330, fontWeight: 800, fill: '#f7cf63', stroke: NAVY, strokeWidth: 30, strokeLinejoin: 'round', style: { fontFamily: "var(--sb-serif, 'Fraunces', Georgia, serif)", paintOrder: 'stroke', fontVariantNumeric: 'lining-nums' } };
  return (
    <At x={700} y={905}>
      <clipPath id="bm-year-row"><rect x={-500} y={-150} width={1000} height={ROLL - 30} /></clipPath>
      <g className="bm-year">
        <g clipPath="url(#bm-year-row)">
          {digits.map((digit, index) => {
            const x = (index - (digits.length - 1) / 2) * DIGIT;
            if (before[index] === digit) return <text key={index} x={x} y={115} {...text}>{digit}</text>;
            return (
              <g key={index} className="bm-roll" style={{ '--roll': `-${ROLL}px` }}>
                <text x={x} y={115} {...text}>{before[index]}</text>
                <text x={x} y={115 + ROLL} {...text}>{digit}</text>
              </g>
            );
          })}
        </g>
      </g>
    </At>
  );
}

function NewYear({ still }) {
  return (
    <>
      <clipPath id="bm-sky"><path clipRule="evenodd" d="M0 0H1400V1400H0ZM700 116A584 584 0 1 0 700 1284A584 584 0 1 0 700 116Z" /></clipPath>
      {still ? null : (
        <g clipPath="url(#bm-sky)">
          <Burst x={170} y={190} r={175} colors={['#f7cf63', '#fff']} delay={3.6} every={5.6} />
          <Burst x={1235} y={170} r={185} colors={['#ffb3c4', '#f7cf63']} delay={4.4} every={6.4} />
          <Burst x={150} y={1210} r={175} colors={['#b9e4f7', '#f7cf63']} delay={5.4} every={6} />
          <Burst x={1265} y={1180} r={175} colors={['#a6e6cd', '#fff']} delay={4} every={7} />
          <Burst x={697} y={55} r={105} colors={['#b9e4f7', '#fff']} delay={6} every={6.8} />
          <Burst x={45} y={690} r={100} colors={['#ffb3c4', '#fff']} delay={6.6} every={7.4} />
          <Burst x={1358} y={690} r={100} colors={['#f7cf63', '#ffb3c4']} delay={5} every={7.8} />
        </g>
      )}
      <At x={700} y={700}>
        <circle r={235} fill="#fbf7ef" />
        <g className="bm-hour"><path d="M-14 42L-11-134L0-164L11-134L14 42Z" fill={NAVY} /></g>
        <g className="bm-minute"><path d="M-11 42L-8-206L0-230L8-206L11 42Z" fill={NAVY} /></g>
        <circle r={27} fill="#f2c14e" stroke={NAVY} strokeWidth={8} />
      </At>
      <Year year={newYearOf()} />
    </>
  );
}

function Valentine() {
  const hearts = [[70, 1250, 1.1, 0], [190, 1390, 0.7, 4], [1325, 1290, 1.2, 2], [1215, 1400, 0.8, 7], [700, 1420, 0.6, 5.5], [60, 760, 0.8, 8], [1345, 700, 0.7, 9.4], [430, 1410, 0.9, 1.5], [985, 1400, 0.9, 3.2]];
  return hearts.map(([x, y, scale, delay], index) => (
    <At key={index} x={x} y={y}><g className="bm-rise" style={wait(-delay, 10 + (index % 4))}><path d={HEART} fill={['#f7b6c6', '#fff', '#ef7f9c'][index % 3]} transform={`scale(${scale})`} /></g></At>
  ));
}

const sparkles = (places, fill, size = 1) => places.map(([x, y], index) => (
  <At key={index} x={x} y={y} scale={size}><g className="bm-twinkle" style={wait((index * 1.7) % 6, 4.4 + (index % 3))}><path d={SPARKLE} fill={fill} /></g></At>
));

function Easter() {
  return (
    <>
      <Piece src={eggPatch} box={[60, 1195, 1300, 205]} />
      {[[150, 1290, 1.05, '#f7cfd9', '#d4577b', -14, 0.5], [330, 1315, 0.9, '#cfe9f4', '#3e8fb5', 10, 1.7], [1090, 1310, 0.95, '#fdeeb8', '#e8a93a', -8, 2.9], [1265, 1275, 1.1, '#ddd2f3', '#7f63b8', 14, 4]].map(([x, y, scale, shell, stripe, turn, delay]) => (
        <At key={x} x={x} y={y} turn={turn} scale={scale}>
          <ellipse cy={72} rx={46} ry={9} fill="#2f6b38" opacity={0.3} />
          <At y={70}>
            <g className="bm-wobble" style={wait(delay)}>
              <At y={-70}>
                <path d="M0-70C38-70 56-12 56 18A56 52 0 0 1-56 18C-56-12-38-70 0-70Z" fill={shell} />
                <path d="M-52-2L-35-18L-17-2L0-18L17-2L35-18L52-2L55 14L35-2L17 14L0-2L-17 14L-35-2L-55 14Z" fill={stripe} />
              </At>
            </g>
          </At>
        </At>
      ))}
    </>
  );
}

// Rain falls behind the umbrella and stays off what's under it.
function Spring() {
  return (
    <>
      <clipPath id="bm-rain"><path clipRule="evenodd" d="M-60-60H1460V1460H-60ZM180 655Q180 180 700 150Q1220 180 1220 655V1460H180Z" /></clipPath>
      <g clipPath="url(#bm-rain)">
        {list(44, (index) => (
          <At key={index} x={(index * 331) % 1400}>
            <g className="bm-rain" style={wait(-((index * 0.83) % 3), 2.1 + (index % 4) * 0.3)}>
              <path d="M0-22C9-6 11 0 11 6A11 11 0 0 1-11 6C-11 0-9-6 0-22Z" fill="#4f93bb" opacity={0.5 + (index % 3) * 0.12} transform={`scale(${0.7 + (index % 4) * 0.13})`} />
            </g>
          </At>
        ))}
      </g>
    </>
  );
}

// Leaves drift down, and a little spice is sprinkled on the top scoop.
const LEAF = 'M0 46C-34 34-44 2-30-14L-46-28L-20-32L0-62L20-32L46-28L30-14C44 2 34 34 0 46Z';
function PumpkinSpice() {
  return (
    <>
      {[60, 210, 330, 520, 890, 1090, 1190, 1290, 1370].map((x, index) => (
        <At key={x} x={x}>
          <g className="bm-leaf" style={wait(-((index * 3.7) % 13), 12 + (index % 4) * 1.5)}>
            <g transform={`scale(${0.65 + (index % 3) * 0.17})`}>
              <path d={LEAF} fill={['#d9772b', '#f2a53a', '#c8503a', '#e9b95a'][index % 4]} />
              <path d="M0 72V-40" stroke="#7a3b16" strokeWidth={4} />
            </g>
          </g>
        </At>
      ))}
      {list(22, (index) => (
        <At key={index} x={632 + ((index * 53) % 137)} y={40}>
          <g className="bm-spice" style={wait((index % 11) * 0.12 + 1)}><circle r={3 + (index % 3)} fill={['#c98a4b', '#a85a26', '#e0a566'][index % 3]} /></g>
        </At>
      ))}
    </>
  );
}

function Butterfly({ wing, spot, className }) {
  const half = (
    <g className="bm-wing">
      <path d="M4-4C20-66 84-74 84-32C84-6 40 4 4 2Z" fill={wing} />
      <path d="M4 2C40 4 66 22 54 48C42 70 12 44 4 8Z" fill={spot} />
      <circle cx={58} cy={-36} r={9} fill={spot} />
    </g>
  );
  return (
    <g className={className}>
      <g>{half}</g>
      <g transform="scale(-1 1)">{half}</g>
      <path d="M0-26Q6 6 0 40Q-6 6 0-26M0-24Q-6-44-18-50M0-24Q6-44 18-50" fill="#4a2b3a" stroke="#4a2b3a" strokeWidth={4} strokeLinecap="round" />
    </g>
  );
}

function FathersDay() {
  return (
    <>
      <Piece src={tiePatch} box={[440, 0, 520, 1370]} />
      <At x={700} y={250}><g className="bm-sway"><At x={-700} y={-250}><Piece src={tie} box={[440, 270, 520, 1070]} /></At></g></At>
      <Piece src={tieCollar} box={[440, 0, 520, 470]} />
    </>
  );
}

function July4() {
  return (
    <>
      <clipPath id="bm-around-flag"><path clipRule="evenodd" d="M0 0H1400V1400H0ZM150 310Q425 250 700 310T1250 310V1090Q975 1150 700 1090T150 1090Z" /></clipPath>
      <g clipPath="url(#bm-around-flag)">
        <Burst x={200} y={165} r={175} colors={['#ff8683', '#fff']} delay={0.6} every={5.6} />
        <Burst x={1210} y={150} r={180} colors={['#c4ebfa', '#fff']} delay={2} every={6.4} />
        <Burst x={700} y={110} r={140} colors={['#ffd96b', '#fff']} delay={3.2} every={6} />
        <Burst x={170} y={1255} r={165} colors={['#c4ebfa', '#ffd96b']} delay={4} every={7} />
        <Burst x={1235} y={1260} r={170} colors={['#ff8683', '#fff']} delay={1.2} every={6.8} />
        <Burst x={700} y={1310} r={125} colors={['#fff', '#ff8683']} delay={5} every={7.4} />
      </g>
    </>
  );
}

function Summer() {
  return (
    <>
      <Piece src={sunPatch} box={[0, 0, 1400, 1400]} />
      <At x={700} y={640}>
        <g className="bm-spin">
          {list(16, (index) => <path key={index} d={`M-62-400L0-${index % 2 ? 540 : 590}L62-400Z`} fill={index % 2 ? '#f7a64a' : '#f2c14e'} transform={`rotate(${index * 22.5})`} />)}
        </g>
      </At>
      <Piece src={sun} box={[220, 170, 960, 960]} />
      {[['#3e9cc4', 1165, 0, 9], ['#2a83ac', 1235, 60, 7], ['#17678f', 1310, 20, 5.5]].map(([color, y, from, every]) => (
        <path key={y} className="bm-wave" style={wait(0, every)} d={`M${-120 + from} ${y}${'q35-52 70 0t70 0'.repeat(12)}V1420H-120Z`} fill={color} />
      ))}
    </>
  );
}

function LaborDay() {
  return (
    <>
      <Piece src={conePatch} box={[140, 180, 1120, 180]} />
      {[[190, 260], [280, 210], [1130, 230], [1215, 290], [1060, 330]].map(([x, y], index) => (
        <At key={x} x={x} y={y}>
          <g className="bm-glide" style={wait(index * 0.5, 8 + index)}>
            <g className="bm-flap" style={wait(index * 0.37, 0.6 + (index % 3) * 0.12)}><path d="M-34-12Q-14-26 0 0Q14-26 34-12" fill="none" stroke="#3a2b57" strokeWidth={7} strokeLinecap="round" /></g>
          </g>
        </At>
      ))}
      {[[120, 1222, 150], [330, 1290, 110], [560, 1345, 170], [900, 1330, 150], [1010, 1240, 120], [1190, 1300, 140], [60, 1350, 120], [1230, 1215, 90]].map(([x, y, width], index) => (
        <rect key={x} className="bm-glint" style={wait((index * 1.1) % 4)} x={x} y={y} width={width} height={6} rx={3} fill="#ffe59a" />
      ))}
    </>
  );
}

const BAT = 'M0-12L-8-26L-13-12C-40-40-80-34-110-10C-84-12-74 0-70 14C-54 2-38 6-30 20C-20 10-8 14 0 30C8 14 20 10 30 20C38 6 54 2 70 14C74 0 84-12 110-10C80-34 40-40 13-12L8-26Z';
function Halloween() {
  const dark = '#2a1330';
  const eyes = [580, 820];
  return (
    <>
      <Piece src={pailPatch} box={[490, 815, 420, 140]} />
      <g className="bm-eyes-usual"><path d="M510 940L585 830L650 940ZM750 940L815 830L890 940Z" fill={dark} /></g>
      <g className="bm-eyes-round">
        {eyes.map((x) => <circle key={x} cx={x} cy={885} r={55} fill={dark} />)}
        <g className="bm-pupils">{eyes.map((x) => <circle key={x} cx={x} cy={885} r={24} fill="#ffd45e" />)}</g>
      </g>
      <g className="bm-eyes-happy"><path d="M520 915Q580 800 640 915M760 915Q820 800 880 915" fill="none" stroke={dark} strokeWidth={30} strokeLinecap="round" /></g>
      <g className="bm-eyes-wink">
        <path d="M510 940L585 830L650 940Z" fill={dark} />
        <path d="M762 895Q820 935 878 895" fill="none" stroke={dark} strokeWidth={26} strokeLinecap="round" />
      </g>
      <g className="bm-bat"><g className="bm-flap" style={wait(0, 0.4)}><path d={BAT} fill="#160b2a" /></g></g>
    </>
  );
}

function Thanksgiving() {
  return (
    <>
      <Piece src={turkeyPatch} box={[510, 510, 380, 400]} />
      <At x={700} y={840}>
        <g className="bm-gobble">
          <At x={-700} y={-840}>
            <Piece src={turkeyHead} box={[510, 510, 380, 400]} />
            {[[645, 652], [755, 748]].map(([x, pupil]) => (
              <At key={x} x={x} y={690}>
                <g className="bm-blink">
                  <circle r={40} fill="#fff" />
                  <circle cx={pupil - x} cy={6} r={20} fill="#1d1410" />
                  <circle cx={pupil - x + 6} cy={-1} r={7} fill="#fff" />
                </g>
              </At>
            ))}
            <At x={722} y={745}><g className="bm-wattle"><At x={-722} y={-745}><path d="M725 742C770 770 760 850 728 850C700 850 705 790 715 745Z" fill="#c8403f" /></At></g></At>
            <At x={700} y={735}><g className="bm-beak"><path d="M-30 0H30L0 56Z" fill="#c9771c" stroke="#c9771c" strokeWidth={8} strokeLinejoin="round" /></g></At>
            <path d="M662 730H738L700 795Z" fill="#f2a53a" stroke="#f2a53a" strokeWidth={8} strokeLinejoin="round" />
          </At>
        </g>
      </At>
      <At x={850} y={650}>
        <g className="bm-says">
          <path d="M0 40L42-34V-60Q42-96 78-96H372Q408-96 408-60V0Q408 36 372 36H92Z" fill="#fffaf2" stroke={NAVY} strokeWidth={7} strokeLinejoin="round" />
          <text x={226} y={-12} textAnchor="middle" fontSize={44} fontWeight={700} fill={NAVY} style={{ fontFamily: "var(--sb-serif, 'Fraunces', Georgia, serif)" }}>Gobble gobble!</text>
        </g>
      </At>
    </>
  );
}

const Snow = () => list(26, (index) => (
  <At key={index} x={(index * 379) % 1400}>
    <g className="bm-snow" style={wait(-((index * 2.9) % 15), 11 + (index % 5) * 1.6)}><circle r={4 + (index % 4) * 2.2} fill="#fff" opacity={0.85} /></g>
  </At>
));

// The big snowman blinks and waves while it snows.
function Winter() {
  return (
    <>
      <Piece src={snowmanPatch} box={[600, 420, 520, 300]} />
      {[648, 752].map((x) => (
        <At key={x} x={x} y={452}>
          <g className="bm-blink"><circle r={19} fill="#1d2a33" /><circle cx={6} cy={-7} r={6} fill="#fff" /></g>
        </At>
      ))}
      <At x={852} y={700}>
        <g className="bm-wave-hand">
          <path d="M0 0L160-140M100-88L148-78" fill="none" stroke="#7a4b2a" strokeWidth={19} strokeLinecap="round" />
          <At x={166} y={-146} turn={24}>
            <path d="M-34 0V-62A38 40 0 0 1 42-62V0ZM36-20Q72-34 70-62Q58-82 38-66Z" fill="#c8403f" stroke="#c8403f" strokeWidth={6} strokeLinejoin="round" />
            <rect x={-44} y={-8} width={94} height={34} rx={16} fill="#fff" />
          </At>
        </g>
      </At>
      <Snow />
    </>
  );
}

const COINS = [[962, 1241], [1308, 971], [258, 178], [872, 41], [1318, 765], [81, 854], [1251, 91], [1114, 162], [1198, 1095], [1187, 278]];
const STARS = [[1143, 328], [1291, 1122], [1276, 1260], [1172, 456], [1272, 66], [1269, 625], [165, 677], [263, 1343], [372, 302], [73, 1063], [183, 947], [278, 419]];

// What moves on each picture, and the pieces to load first.
const SCENES = {
  newYear: [NewYear],
  winter: [Winter, snowmanPatch],
  valentine: [Valentine],
  stPatricks: [() => sparkles(COINS, '#fffbe0', 1.3)],
  easter: [Easter, eggPatch],
  spring: [Spring],
  mothersDay: [() => <><Butterfly className="bm-flutter-a" wing="#f7a64a" spot="#fff3c4" /><Butterfly className="bm-flutter-b" wing="#8f7bd0" spot="#e3dbfb" /></>],
  memorialDay: [() => sparkles(STARS, '#fff', 0.95)],
  fathersDay: [FathersDay, tiePatch, tie, tieCollar],
  july4: [July4],
  summer: [Summer, sunPatch, sun],
  laborDay: [LaborDay, conePatch],
  pumpkinSpice: [PumpkinSpice],
  halloween: [Halloween, pailPatch],
  thanksgiving: [Thanksgiving, turkeyPatch, turkeyHead],
  holiday: [Snow]
};

function BannerMotion({ id }) {
  useDisplay();
  const still = prefersStill();
  const [Scene, ...pieces] = SCENES[id] || [];
  const [ready, setReady] = useState(!pieces.length);
  useEffect(() => {
    let current = true;
    // Every piece first, so the picture never shows with one missing.
    Promise.all((SCENES[id] || []).slice(1).map((src) => {
      const image = new Image();
      image.src = src;
      return image.decode();
    })).then(() => current && setReady(true), () => {});
    return () => {
      current = false;
    };
  }, [id]);
  if (!Scene || !ready || (still && id !== 'newYear')) return null;
  return (
    <svg className={`banner-motion is-ready${still ? ' is-still' : ''}`} viewBox="0 0 1400 1400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <Scene still={still} />
    </svg>
  );
}

export default BannerMotion;
