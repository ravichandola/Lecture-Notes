import {useEffect, useId, useRef, useState} from 'react';
import type {CSSProperties} from 'react';
import type {SkinId} from '../theme-skins.ts';
import {NeonRunner, WebSwinger} from './theme-characters.tsx';

/** The subject and movement of each world, shared by the picker and applied scenes. */
export const THEME_IDENTITIES: Record<SkinId, {subject: string; motion: string}> = {
  'scholar-ascent': {subject: 'The illuminated library', motion: 'Turning pages · ascending light'},
  'sunrise-sprint': {subject: 'A new day in motion', motion: 'Rising sun · sweeping focus dial'},
  'cosmic-desk': {subject: 'Your orbital observatory', motion: 'Planetary orbits · distant starlight'},
  'gotham-noir': {subject: 'Watch over the sleeping city', motion: 'Cloud signal · rooftop vigil'},
  'web-verse': {subject: 'Between the comic panels', motion: 'Web swing · offset ink trails'},
  'wizarding-hall': {subject: 'A study by floating candlelight', motion: 'Turning pages · glowing script'},
  'galactic-saber': {subject: 'Chart a course through deep space', motion: 'Gliding starship · steady light trails'},
  'winterfell-frost': {subject: 'Hold the winter watch', motion: 'Banner in the wind · falling snow'},
  'neon-edgerunner': {subject: 'After hours in the neon city', motion: 'Runner afterimages · holographic signs'},
  'nichirin-ember': {subject: 'A flame that keeps its rhythm', motion: 'Breathing glow · rising embers'},
  'cursed-indigo': {subject: 'Energy in quiet motion', motion: 'Turning spiral · pulsing core'},
  'matcha-sanctuary': {subject: 'A little home in the forest', motion: 'Swaying trees · a curious fox'},
  'dualsense-pulse': {subject: 'Ready for the next chapter', motion: 'Controller light · drifting sparks'},
  'erdtree-gold': {subject: 'Rest beneath the golden boughs', motion: 'Swaying canopy · drifting leaves'},
  'leviathan-frost': {subject: 'The axe remembers its path', motion: 'Frost recall · awakened engravings'},
  'vice-horizon': {subject: 'Take the long way along the coast', motion: 'Sunset cruising · passing palms'},
  'sunset-heist': {subject: 'One last drive before nightfall', motion: 'Coastal getaway · chase-light sweep'},
  'dark-prism': {subject: 'Find the full spectrum', motion: 'White light · unfolding colour'},
  'heavy-chrome': {subject: 'Focus with a little distortion', motion: 'Vibrating strings · steel reflections'},
  'midnight-lofi': {subject: 'Let the world slow down', motion: 'Spinning vinyl · rain at the window'},
};

const sequence = (n: number) => Array.from({length: n}, (_, i) => i);
const delay = (n: number): CSSProperties => ({animationDelay: `${n}s`});

function Book() {
  return (
    <g stroke="var(--art-gold)" strokeWidth="2" strokeLinejoin="round">
      <path d="M195 250 Q255 221 320 246 Q385 221 445 250 L437 310 Q377 286 320 312 Q263 286 203 310Z" fill="#211c24" />
      <path
        d="M320 246V312 M203 257Q262 238 310 253 M330 253Q385 238 437 257 M210 270Q260 252 303 265 M337 265Q386 252 430 270 M214 281Q260 268 300 279 M340 279Q380 268 427 281"
        fill="none"
        opacity=".65"
      />
      <path
        className="art-page"
        d="M320 247Q280 202 222 223L210 272Q268 261 320 309Z"
        fill="#d3be8b"
        fillOpacity=".32"
      />
    </g>
  );
}
function Stars() {
  return (
    <g fill="var(--art-ink)">
      {sequence(28).map(i => (
        <circle
          key={i}
          className="art-twinkle"
          style={delay(-i * 0.7)}
          cx={25 + ((i * 137) % 590)}
          cy={20 + ((i * 71) % 300)}
          r={i % 4 === 0 ? 1.8 : 0.8}
        />
      ))}
    </g>
  );
}
function Mountains() {
  return (
    <g>
      <path d="M0 305L100 155L170 230L260 90L355 247L450 140L640 304V400H0Z" fill="#182c36" />
      <path
        d="M208 177L260 90L310 174L270 153L250 169L240 149Z M60 215L100 155L141 209L107 192L92 207Z M415 183L450 140L494 179L453 166Z"
        fill="#98bdc8"
        opacity=".3"
      />
    </g>
  );
}
function Skyline() {
  return (
    <g>
      {sequence(13).map(i => {
        const y = 150 + ((i * 43) % 130);
        return (
          <g key={i}>
            <path
              d={`M${i * 52} 400V${y}h38V400`}
              fill={i % 2 ? '#121522' : '#1b2131'}
              stroke="#687180"
              strokeOpacity=".28"
            />
            {sequence(5).map(j => (
              <path
                key={j}
                d={`M${i * 52 + 9} ${y + 18 + j * 23}h5m9 0h5`}
                stroke="var(--art-gold)"
                strokeWidth="3"
                opacity=".45"
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}
function Palm({x, scale = 1}: {x: number; scale?: number}) {
  return (
    <g transform={`translate(${x} 350) scale(${scale})`} fill="#110f20" stroke="#110f20" strokeWidth="5">
      <path d="M0 0Q14-80 0-162" fill="none" />
      <g className="art-foliage">
        <path d="M0-162Q-50-200-83-145Q-36-169 0-162Q-30-217 16-220Q2-189 0-162Q46-209 83-165Q37-182 0-162Q54-173 70-123Q32-153 0-162Q-39-169-54-119Q-26-151 0-162" />
      </g>
    </g>
  );
}
function Car({rear = false}: {rear?: boolean}) {
  return rear ? (
    <g stroke="var(--art-accent)" strokeWidth="2">
      <path d="M240 315L258 267Q320 252 382 267L400 315L393 353H247Z" fill="#19152c" />
      <path d="M265 271H375L387 305H253Z" fill="#77608b" />
      <path d="M255 325H385" stroke="#ff657f" strokeWidth="6" />
      <path d="M258 354V365M382 354V365" stroke="#060912" strokeWidth="18" />
    </g>
  ) : (
    <g stroke="var(--art-accent)" strokeWidth="2">
      <path d="M167 315L210 304L255 267H339L377 300L450 315L457 343H164Z" fill="#221a35" />
      <path d="M228 302L265 276H331L361 302Z" fill="#91bed0" fillOpacity=".45" />
      <path d="M174 320H445" stroke="#fa9fc4" />
      <path d="M424 326H451" stroke="#fff0ba" strokeWidth="5" />
      {[222, 394].map(x => (
        <g key={x}>
          <circle cx={x} cy="341" r="23" fill="#080c18" />
          <circle className="art-wheel" cx={x} cy="341" r="13" fill="none" strokeDasharray="8 5" stroke="#bfc5d3" />
        </g>
      ))}
    </g>
  );
}
function Runes() {
  const glyphs = ['M-5 9V-9L5-2L-5 3', 'M-5-9L5 0L-5 9M5-9V9', 'M0 10V-10M-6-4L0-10L6-4', 'M-6-9V9L6-3V9'];
  return (
    <g fill="none" stroke="var(--art-accent)" strokeWidth="2">
      {sequence(9).map(i => (
        <path
          key={i}
          className="art-rune"
          style={delay(-i * 0.65)}
          d={glyphs[i % glyphs.length]}
          transform={`translate(${115 + i * 51} 349)`}
        />
      ))}
    </g>
  );
}
/** A flat, wind-shaped pad of leaves. */
function LeafPad({x, y, w, fill}: {x: number; y: number; w: number; fill: string}) {
  return (
    <g>
      <path
        d={`M${x - w} ${y}Q${x - w} ${y - 24} ${x - w * 0.55} ${y - 23}Q${x - w * 0.38} ${y - 50} ${x} ${y - 40}Q${x + w * 0.42} ${y - 54} ${x + w * 0.6} ${y - 24}Q${x + w} ${y - 22} ${x + w} ${y}Q${x} ${y + 14} ${x - w} ${y}Z`}
        fill={fill}
      />
      <path
        d={`M${x - w * 0.7} ${y - 8}Q${x - w * 0.2} ${y - 30} ${x + w * 0.25} ${y - 30}`}
        fill="none"
        stroke="#fff0ae"
        strokeWidth="3"
        strokeLinecap="round"
        opacity=".7"
      />
    </g>
  );
}
function CandlelitHall() {
  return (
    <>
      <g fill="none" stroke="#94734f" strokeWidth="9" opacity=".5">
        {[65, 235, 405].map(x => (
          <path key={x} d={`M${x} 350V150Q${x + 85} 0 ${x + 170} 150V350`} />
        ))}
      </g>
      <path d="M70 346H570" stroke="#6b4a33" strokeWidth="8" />
      {sequence(7).map(i => (
        <g key={i} className="art-candle" style={delay(-i * 1.1)}>
          <path d={`M${94 + i * 74} ${99 + (i % 3) * 28}v30`} stroke="#ebd3a1" strokeWidth="7" />
          <ellipse className="art-flame" cx={94 + i * 74} cy={92 + (i % 3) * 28} rx="4" ry="9" fill="#ffe5a0" />
        </g>
      ))}
      <Book />
      <path
        className="art-script"
        d="M190 224C130 135 443 133 431 207C422 261 267 220 304 177C339 137 401 179 356 198"
        fill="none"
        stroke="#ffe1a0"
        strokeWidth="2"
      />
      <g stroke="#e2bd78" strokeWidth="2">
        <rect x="462" y="319" width="96" height="23" rx="3" fill="#6d2f2c" />
        <rect x="470" y="297" width="80" height="22" rx="3" fill="#2f4a3c" />
        <rect x="466" y="276" width="70" height="21" rx="3" fill="#3b3560" />
        <path d="M478 319V342M542 319V342M486 297V319M534 297V319M480 276V297M522 276V297" opacity=".7" />
      </g>
      <g stroke="#e2bd78" strokeWidth="2" strokeLinejoin="round">
        <path d="M126 318H154L163 342H117Z" fill="#1f1b33" />
        <path d="M140 316Q128 268 96 240Q142 244 150 282Q151 300 140 316Z" fill="#e9dcc0" fillOpacity=".85" />
        <path d="M140 316Q132 276 106 249" fill="none" stroke="#8a7254" />
      </g>
    </>
  );
}
function Starship() {
  return (
    <>
      <Stars />
      <circle cx="505" cy="305" r="46" fill="#2f5a70" />
      <path
        d="M468 279Q505 295 546 285M462 312Q500 326 547 320"
        fill="none"
        stroke="#67e8f9"
        strokeOpacity=".45"
        strokeWidth="5"
      />
      <ellipse
        cx="505"
        cy="305"
        rx="78"
        ry="17"
        fill="none"
        stroke="#86efac"
        strokeOpacity=".6"
        strokeWidth="3"
        transform="rotate(-16 505 305)"
      />
      <circle cx="118" cy="82" r="20" fill="#bcd3e4" opacity=".55" />
      <g transform="translate(352 186) rotate(-18)">
        <g fill="none" strokeLinecap="round" strokeDasharray="52 32">
          <path className="art-road" d="M-176 -46H-330" stroke="#67e8f9" strokeWidth="4" opacity=".6" />
          <path className="art-road" d="M-196 0H-360" stroke="#d9fbff" strokeWidth="6" opacity=".75" />
          <path className="art-road" d="M-160 50H-310" stroke="#86efac" strokeWidth="4" opacity=".6" />
        </g>
        <g data-art-subject="starship">
          <g className="art-glide" strokeLinejoin="round">
            <path className="art-thrust" d="M-110 -15Q-200 0 -110 15Z" fill="#67e8f9" />
            <path className="art-thrust" d="M-110 -7Q-163 0 -110 7Z" fill="#f0feff" />
            <path
              d="M-12 -30Q-52 -84 -112 -88Q-84 -58 -82 -24Z M-12 30Q-52 78 -106 80Q-84 56 -82 24Z"
              fill="#4f7290"
              stroke="#9ee7f5"
              strokeWidth="3"
            />
            <path
              d="M140 0Q90 -40 4 -38Q-58 -36 -96 -22V22Q-58 36 4 38Q90 40 140 0Z"
              fill="#dbe7f1"
              stroke="#f4fbff"
              strokeWidth="3"
            />
            <path d="M140 0Q90 40 4 38Q-58 36 -96 22V9Q20 24 140 0Z" fill="#8ca0b8" />
            <path
              d="M34 -30Q78 -32 104 -12Q70 -2 34 -8Q24 -20 34 -30Z"
              fill="#1d5f7a"
              stroke="#9ff5ff"
              strokeWidth="3"
            />
            <path d="M-92 4Q10 12 116 3" fill="none" stroke="#3fbf8f" strokeWidth="6" />
            {[-52, -28, -4].map(x => (
              <circle key={x} cx={x} cy="-13" r="6" fill="#ffe9a8" stroke="#5b7088" strokeWidth="2" />
            ))}
            <rect x="-112" y="-19" width="18" height="38" rx="5" fill="#64788f" stroke="#cfe3f2" strokeWidth="2" />
          </g>
        </g>
      </g>
    </>
  );
}
function FrostKeep() {
  return (
    <>
      <Mountains />
      <g data-art-subject="keep">
        <g fill="#26323e" stroke="#8ea6b2" strokeWidth="2" strokeLinejoin="round">
          <path d="M262 244V150H378V244Z" />
          <path d="M250 152L320 82L390 152Z" fill="#3b5468" />
          <path d="M70 350V194H90V173H108V194H127V173H145V194H165V350M475 350V194H495V173H513V194H532V173H550V194H570V350M165 244H475V350H165Z" />
          <path d="M295 350V290Q320 248 345 290V350" fill="#0b1420" />
        </g>
        <path
          d="M250 152L320 82L390 152L358 138L338 147L320 130L298 148L282 139Z M70 194H90V188H70Z M127 194H145V188H127Z M475 194H495V188H475Z"
          fill="#e3f1f7"
          opacity=".85"
        />
        <g fill="#ffd98a">
          {[
            [296, 176],
            [334, 176],
            [112, 224],
            [112, 276],
            [212, 278],
            [412, 278],
            [516, 276],
          ].map(([x, y]) => (
            <path key={`${x}-${y}`} d={`M${x} ${y + 20}V${y + 6}Q${x + 5} ${y - 4} ${x + 10} ${y + 6}V${y + 20}Z`} />
          ))}
        </g>
        {[277, 363].map(x => (
          <g key={x}>
            <circle cx={x} cy="306" r="17" fill="#ffd98a" opacity=".18" />
            <path d={`M${x - 6} 298H${x + 6}L${x + 4} 314H${x - 4}Z`} fill="#3a2f24" stroke="#c9a86a" strokeWidth="2" />
            <ellipse className="art-flame" cx={x} cy="306" rx="3" ry="6" fill="#ffe5a0" />
          </g>
        ))}
      </g>
      <path d="M435 108V338" stroke="#c3d3d8" strokeWidth="5" />
      <circle cx="435" cy="106" r="6" fill="#dbe9ee" />
      <g className="art-banner">
        <path d="M438 116H538L530 222L488 246L438 222Z" fill="#8fb0c2" stroke="#e3f1f7" strokeWidth="3" />
        <g transform="translate(486 172)" stroke="#f8fdff" strokeWidth="5" strokeLinecap="round" fill="none">
          {sequence(6).map(i => (
            <path key={i} d="M0 0V-34M-9 -30L0 -21L9 -30" transform={`rotate(${i * 60})`} />
          ))}
        </g>
      </g>
      <path d="M0 347Q150 326 320 347T640 340V400H0Z" fill="#cfe2ec" opacity=".75" />
      <g fill="#f2fbff">
        {sequence(34).map(i => (
          <circle
            key={i}
            className="art-snow"
            style={delay(-i * 0.53)}
            cx={18 + ((i * 113) % 606)}
            cy={24 + ((i * 67) % 300)}
            r={i % 5 === 0 ? 3 : 1.7}
          />
        ))}
      </g>
    </>
  );
}
function EmberOrb() {
  return (
    <>
      <circle cx="320" cy="196" r="140" fill="#e65a31" opacity=".12" />
      <circle
        className="art-breathe"
        cx="320"
        cy="196"
        r="126"
        fill="none"
        stroke="#ffce7e"
        strokeWidth="6"
        strokeDasharray="2 18"
        strokeLinecap="round"
      />
      <circle
        className="art-breathe"
        style={delay(-1.2)}
        cx="320"
        cy="196"
        r="104"
        fill="none"
        stroke="#ed5e34"
        strokeWidth="3"
      />
      <g className="art-sigil" fill="#ff8a4c">
        {sequence(8).map(i => (
          <path key={i} d="M320 66Q336 86 320 104Q304 86 320 66Z" transform={`rotate(${i * 45} 320 196)`} />
        ))}
      </g>
      <g data-art-subject="ember-orb">
        <circle cx="320" cy="216" r="68" fill="#7c2718" stroke="#ffce7e" strokeWidth="4" />
        <circle className="art-breathe" cx="320" cy="232" r="42" fill="#ff8a4c" opacity=".5" />
        <g className="art-flicker">
          <path
            d="M320 272C272 272 250 238 262 204C268 186 284 180 280 156C298 168 304 182 301 197C316 176 298 138 332 102C330 138 358 150 362 184C368 176 367 166 364 156C390 180 394 214 384 238C374 262 350 272 320 272Z"
            fill="#ed5e34"
          />
          <path
            d="M320 268C290 268 277 244 288 222C298 205 317 197 312 168C338 186 342 205 337 220C346 214 348 207 347 199C365 219 366 244 354 256C345 265 334 268 320 268Z"
            fill="#fdba74"
          />
          <path
            d="M320 264C304 264 297 250 306 237C314 227 323 220 320 204C338 220 347 237 340 250C336 260 329 264 320 264Z"
            fill="#fff0ba"
          />
        </g>
      </g>
      <g fill="#ffd79b">
        {sequence(12).map(i => (
          <circle
            key={i}
            className="art-ascending"
            style={delay(-i * 0.42)}
            cx={204 + ((i * 83) % 236)}
            cy={150 + ((i * 47) % 160)}
            r={i % 3 === 0 ? 4 : 2.5}
          />
        ))}
      </g>
    </>
  );
}
/** One arm of the vortex: a spiral from the core outwards. */
const spiral = (start: number, from: number, to: number) =>
  sequence(33)
    .map(i => {
      const t = i / 32,
        r = from + t * (to - from),
        a = start + t * 4.4;
      return `${i ? 'L' : 'M'}${(320 + Math.cos(a) * r).toFixed(1)} ${(196 + Math.sin(a) * r).toFixed(1)}`;
    })
    .join('');
function Vortex() {
  return (
    <>
      <Stars />
      <circle cx="320" cy="196" r="150" fill="#6d5bd0" opacity=".14" />
      <g data-art-subject="vortex" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g className="art-swirl">
          {sequence(5).map(i => (
            <g key={i}>
              <path d={spiral(i * Math.PI * 0.4, 26, 158)} stroke="#6366f1" strokeWidth="17" opacity=".38" />
              <path d={spiral(i * Math.PI * 0.4, 26, 158)} stroke="var(--art-accent)" strokeWidth="5" />
            </g>
          ))}
        </g>
        <g className="art-swirl-back">
          {sequence(3).map(i => (
            <path key={i} d={spiral((i * Math.PI * 2) / 3 + 0.5, 20, 112)} stroke="#e9d5ff" strokeWidth="2.5" />
          ))}
          {sequence(9).map(i => (
            <path
              key={i}
              d="M0 -9L5 0L0 9L-5 0Z"
              fill="#e9d5ff"
              transform={`translate(${320 + Math.cos(i * 0.7) * (132 + (i % 3) * 12)} ${196 + Math.sin(i * 0.7) * (132 + (i % 3) * 12)}) rotate(${i * 40})`}
            />
          ))}
        </g>
        <circle
          className="art-core"
          cx="320"
          cy="196"
          r="34"
          fill="#a78bfa"
          fillOpacity=".55"
          stroke="#efe2ff"
          strokeWidth="3"
        />
        <circle cx="320" cy="196" r="14" fill="#f5efff" />
      </g>
    </>
  );
}
function ForestCottage() {
  return (
    <>
      <path d="M0 317Q150 193 327 288Q470 203 640 297V400H0Z" fill="#294b36" />
      <g className="art-foliage" fill="#527947">
        {[55, 132, 510, 583].map((x, i) => (
          <g key={x}>
            <path d={`M${x} 348V${150 + i * 8}`} stroke="#775e40" strokeWidth="9" />
            <ellipse cx={x} cy={159 + i * 8} rx="53" ry="86" />
          </g>
        ))}
      </g>
      <path d="M224 230H415V341H224Z" fill="#9b9b65" />
      <path d="M203 238L320 130L435 238Z" fill="#4e6950" stroke="#9fb076" strokeWidth="4" />
      <path d="M286 341V277Q320 249 349 277V341" fill="#3d4b39" />
      <rect x="366" y="256" width="29" height="33" rx="5" fill="#f1d184" />
      <path d="M364 174V135H385V194" fill="#8b7860" />
      <path
        className="art-steam"
        d="M375 128Q352 111 377 94T376 52"
        fill="none"
        stroke="#e7edcf"
        opacity=".5"
        strokeWidth="7"
      />
      <g data-art-subject="fox" transform="translate(-30 0)" stroke="#3d2417" strokeWidth="3" strokeLinejoin="round">
        <g className="art-tail">
          <path d="M182 345C124 356 92 314 116 264C132 294 150 308 186 314Z" fill="#e8833a" />
          <path d="M116 264C101 281 99 301 108 316C122 309 130 298 133 289C125 282 120 274 116 264Z" fill="#fff4e2" />
        </g>
        <path d="M166 346C160 310 172 276 200 270C228 276 238 310 234 346Z" fill="#e8833a" />
        <path d="M200 284C218 292 222 320 214 345H186C178 320 182 292 200 284Z" fill="#fff4e2" stroke="none" />
        <path d="M181 345V322M219 345V322" fill="none" />
        <path
          d="M166 232L166 188L190 215Q200 212 210 215L234 188L234 232Q236 250 222 260L200 278L178 260Q164 250 166 232Z"
          fill="#ee8f45"
        />
        <path
          d="M167 236Q186 240 200 278L178 260Q168 252 167 236Z M233 236Q214 240 200 278L222 260Q232 252 233 236Z"
          fill="#fff4e2"
          stroke="none"
        />
        <path d="M181 236Q187 231 193 236M207 236Q213 231 219 236" fill="none" strokeLinecap="round" />
        <path d="M193 270H207L200 279Z" fill="#3d2417" />
      </g>
      <g fill="#fde68a">
        {sequence(8).map(i => (
          <circle
            key={i}
            className="art-twinkle"
            style={delay(-i * 0.8)}
            cx={60 + ((i * 149) % 520)}
            cy={200 + ((i * 37) % 90)}
            r="2.5"
          />
        ))}
      </g>
    </>
  );
}
function Gamepad() {
  return (
    <>
      <path
        d="M320 148C320 100 386 112 378 62C373 32 392 16 414 0"
        fill="none"
        stroke="#51678c"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        className="art-road"
        d="M320 148C320 100 386 112 378 62C373 32 392 16 414 0"
        fill="none"
        stroke="#bfe0ff"
        strokeWidth="3"
        strokeDasharray="10 74"
      />
      <g data-art-subject="gamepad">
        <g className="art-controller">
          <path
            d="M208 148H432L492 204Q506 230 486 260L450 298Q432 312 410 296L378 270H262L230 296Q208 312 190 298L154 260Q134 230 148 204Z"
            fill="#273b63"
            stroke="#93c5fd"
            strokeWidth="6"
            strokeLinejoin="round"
          />
          <path className="art-lightbar" d="M236 167H404" stroke="#bfe6ff" strokeWidth="9" strokeLinecap="round" />
          <path
            d="M198 196H220V214H238V236H220V254H198V236H180V214H198Z"
            fill="#e2e8f0"
            stroke="#0e1930"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <g stroke="#0e1930" strokeWidth="3">
            {[
              [400, 242, '#93c5fd'],
              [432, 225, '#e2e8f0'],
              [455, 197, '#a7f3d0'],
            ].map(([x, y, c]) => (
              <circle key={c} cx={x} cy={y} r="15" fill={c as string} />
            ))}
          </g>
          <circle cx="320" cy="215" r="31" fill="#111d36" stroke="#6ba8e6" strokeWidth="3" />
          <circle cx="320" cy="215" r="17" fill="#7fb6f5" />
          <path d="M286 257H306M334 257H354" stroke="#cbd5e1" strokeWidth="7" strokeLinecap="round" />
        </g>
      </g>
      <g className="art-sparks" fill="#aacfff">
        {[
          [128, 120, 1.3],
          [506, 112, 1],
          [532, 300, 1.4],
          [106, 300, 0.9],
          [228, 92, 0.7],
          [462, 348, 0.8],
          [178, 354, 0.7],
        ].map(([x, y, s]) => (
          <path
            key={`${x}-${y}`}
            d="M0 -16Q3 -3 16 0Q3 3 0 16Q-3 3 -16 0Q-3 -3 0 -16Z"
            transform={`translate(${x} ${y}) scale(${s})`}
          />
        ))}
      </g>
    </>
  );
}
function GoldenBoughs() {
  return (
    <>
      <circle cx="330" cy="170" r="140" fill="#fde68a" opacity=".1" />
      <path d="M0 330Q190 280 330 303Q480 324 640 288V400H0Z" fill="#46451f" />
      <path d="M0 366Q220 330 420 356Q540 368 640 346V400H0Z" fill="#2b2c17" />
      <g data-art-subject="tree">
        <path
          d="M262 312Q298 300 300 278C300 250 262 238 280 205C296 178 340 180 384 146L400 158C368 192 326 194 316 218C304 248 362 262 350 292Q352 305 388 314Z"
          fill="#8a6637"
          stroke="#d3b266"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M292 208C268 186 236 196 205 172M340 181C350 146 326 122 296 106M386 150C416 134 438 146 462 134"
          fill="none"
          stroke="#8a6637"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <g className="art-canopy">
          <LeafPad x={196} y={176} w={78} fill="#b89632" />
          <LeafPad x={468} y={138} w={74} fill="#b89632" />
          <LeafPad x={300} y={108} w={96} fill="#d8b94a" />
          <LeafPad x={392} y={150} w={52} fill="#e6cb62" />
        </g>
      </g>
      <g fill="#f4dc79">
        {sequence(14).map(i => (
          <path
            key={i}
            className="art-leaf-fall"
            style={delay(-i * 0.65)}
            d={`M${150 + ((i * 97) % 380)} ${160 + ((i * 53) % 130)}q7 -7 14 0q-7 7 -14 0Z`}
          />
        ))}
      </g>
      <g stroke="#fde68a" strokeWidth="2" strokeLinejoin="round">
        <path d="M392 336Q420 322 446 336Q472 322 500 336L496 356Q470 346 446 358Q422 346 396 356Z" fill="#e9ddb0" />
        <path d="M446 336V358M402 340Q420 332 438 340M454 340Q472 332 490 340" fill="none" stroke="#8a6637" />
      </g>
    </>
  );
}
function Subject({skin}: {skin: SkinId}) {
  switch (skin) {
    case 'leviathan-frost':
      return (
        <>
          <Mountains />
          <circle
            cx="367"
            cy="175"
            r="108"
            fill="none"
            stroke="var(--art-accent)"
            strokeOpacity=".18"
            strokeWidth="2"
            strokeDasharray="3 15"
          />
          <path
            className="art-frost-trail"
            d="M58 296Q550 385 457 141Q417 59 327 127"
            fill="none"
            stroke="var(--art-accent)"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M233 325L283 310L339 319L362 348L346 371H237L219 350Z"
            fill="#35434a"
            stroke="#6c858b"
            strokeWidth="2"
          />
          <path
            d="M233 325L273 337L339 319M273 337L267 371M273 337L296 350L346 371"
            fill="none"
            stroke="#192d36"
            strokeWidth="3"
          />
          <g className="art-axe">
            <path
              d="M280 317Q297 240 340 99L355 102Q317 251 300 324Z"
              fill="var(--art-wood-paint)"
              stroke="#c69a68"
              strokeWidth="3"
            />
            {sequence(7).map(i => (
              <path key={i} d={`M${286 + i * 3} ${301 - i * 12}l17 5`} stroke="#302b2b" strokeWidth="5" />
            ))}
            <path
              d="M331 108Q393 120 428 74Q455 127 424 186Q394 151 323 151Z"
              fill="var(--art-steel-paint)"
              stroke="#b5dbe5"
              strokeWidth="3"
            />
            <path
              d="M340 115Q389 134 420 100M333 144Q389 136 422 170"
              fill="none"
              stroke="#d7e9df"
              strokeOpacity=".5"
              strokeWidth="1"
            />
            <path
              d="M311 249Q323 191 344 116M305 246Q318 190 337 124"
              fill="none"
              stroke="#d6a477"
              strokeWidth="1"
              opacity=".6"
            />
            <path d="M428 74Q455 127 424 186L415 167Q437 126 421 96Z" fill="#ddf5f8" />
            <path d="M331 111L299 95L286 131L324 148Z" fill="#6a828a" stroke="#c4e1dd" strokeWidth="2" />
            <path
              className="art-engraving"
              d="M348 124L361 135L349 142M371 119V146M368 129L383 120M389 119L400 137L390 148M405 112L413 127L407 143"
              fill="none"
              stroke="#b9f5ff"
              strokeWidth="2.5"
            />
            <path d="M284 316L297 323L293 337L278 332Z" fill="#b3c8c8" />
          </g>
          <path
            className="art-ice-crack"
            d="M294 326L253 338L244 360M253 338L212 329M294 326L337 343L359 374M337 343L392 334M294 326L299 380"
            fill="none"
            stroke="var(--art-accent)"
            strokeWidth="2"
          />
          <Runes />
        </>
      );
    case 'gotham-noir':
      return (
        <>
          <Skyline />
          <g className="art-signal">
            <ellipse cx="442" cy="109" rx="94" ry="56" fill="#f9e7aa" opacity=".16" />
            <path
              d="M380 102Q401 113 413 93L427 112L434 91L441 103L448 91L456 112L470 93Q481 113 503 102L488 126L465 124L441 141L418 124L394 126Z"
              fill="#10151d"
            />
          </g>
          <path d="M79 400V269H182V400" fill="#080d15" />
          <g className="art-cape">
            <path
              d="M131 208L136 190L145 201L153 190L158 213L170 246L193 310L163 294L151 308L137 291L110 305L117 243Z"
              fill="#050912"
              stroke="#748392"
              strokeOpacity=".6"
            />
          </g>
          <path d="M115 247L91 270L113 269" fill="#050912" />
        </>
      );
    case 'web-verse':
      return <WebSwinger />;
    case 'wizarding-hall':
      return <CandlelitHall />;
    case 'galactic-saber':
      return <Starship />;
    case 'winterfell-frost':
      return <FrostKeep />;
    case 'neon-edgerunner':
      return <NeonRunner />;
    case 'nichirin-ember':
      return <EmberOrb />;
    case 'cursed-indigo':
      return <Vortex />;
    case 'matcha-sanctuary':
      return <ForestCottage />;
    case 'dualsense-pulse':
      return <Gamepad />;
    case 'erdtree-gold':
      return <GoldenBoughs />;
    case 'vice-horizon':
    case 'sunset-heist':
      return (
        <>
          <circle cx="320" cy="162" r="82" fill="#f6a689" opacity=".65" />
          <path d="M0 257H640V400H0Z" fill="#24213a" />
          <path d="M270 257L97 400M370 257L543 400" stroke="#e38cae" strokeWidth="2" />
          <path
            className="art-road"
            d="M320 273V296M320 318V359M320 385V423"
            stroke="#edd8bd"
            strokeWidth="3"
            strokeDasharray="20 22"
          />
          <Palm x={90} />
          <Palm x={553} scale={0.85} />
          {skin === 'vice-horizon' ? (
            <g className="art-cruise">
              <Car />
            </g>
          ) : (
            <>
              <Car rear />
              <g className="art-chase" strokeWidth="4">
                <path d="M152 291H191" stroke="#ff6e98" />
                <path d="M452 291H491" stroke="#7acbff" />
              </g>
            </>
          )}
        </>
      );
    case 'dark-prism':
      return (
        <>
          <Stars />
          <path d="M286 103L194 288H419Z" fill="#a9b9dc" fillOpacity=".06" stroke="#e5e2f1" strokeWidth="2" />
          <path d="M286 103L309 269L419 288M194 288L309 269" fill="none" stroke="#94a7c2" opacity=".6" />
          <path className="art-prism-input" d="M20 201L247 183L322 204" fill="none" stroke="#fff7e5" strokeWidth="3" />
          <g className="art-spectrum">
            {['#f58b94', '#f8b16e', '#f0de85', '#8cddaa', '#82cee7', '#a7a2ef', '#d4a6f1'].map((c, i) => (
              <path key={c} d={`M337 ${206 + i * 2}L628 ${205 + i * 20}`} stroke={c} strokeWidth="6" opacity=".85" />
            ))}
          </g>
        </>
      );
    case 'heavy-chrome':
      return (
        <>
          <g fill="#282b31" stroke="#727984" strokeWidth="2">
            <rect x="71" y="141" width="137" height="205" rx="5" />
            <rect x="432" y="141" width="137" height="205" rx="5" />
            {[140, 500].map(x => (
              <g key={x}>
                {[205, 288].map(y => (
                  <g key={y}>
                    <circle cx={x} cy={y} r="40" fill="#12161f" />
                    <circle cx={x} cy={y} r="27" fill="none" />
                    <circle cx={x} cy={y} r="10" fill="#58616f" />
                  </g>
                ))}
              </g>
            ))}
          </g>
          <g data-art-subject="guitar" transform="rotate(24 320 220)">
            <path
              d="M310 225L280 208L245 301L305 279L341 332L366 250L333 222V81H311Z"
              fill="#343d4c"
              stroke="#c9d3dd"
              strokeWidth="3"
            />
            <path d="M311 83L305 46L336 39L333 83Z" fill="#9cabb8" />
            <path className="art-strings" d="M316 65V278M321 65V282M326 65V286" stroke="#e6e9ee" strokeWidth="1" />
            <path d="M303 252H337M306 267H339" stroke="#a5adb6" strokeWidth="6" />
          </g>
        </>
      );
    case 'midnight-lofi':
      return (
        <>
          <rect x="69" y="44" width="314" height="222" rx="75" fill="#212942" stroke="#7a7291" strokeWidth="6" />
          <path d="M224 46V266M69 172H383" stroke="#7a7291" strokeWidth="5" />
          <g stroke="#b5bddf" opacity=".4">
            {sequence(14).map(i => (
              <path
                key={i}
                className="art-window-rain"
                style={delay(-i * 0.4)}
                d={`M${95 + i * 20} ${76 + ((i * 37) % 140)}l-3 24`}
              />
            ))}
          </g>
          <path d="M45 317H597V339H45Z" fill="#795751" />
          <path d="M476 316V173L435 129" fill="none" stroke="#c2aa91" strokeWidth="6" />
          <path d="M397 120Q422 95 444 118L464 158H381Z" fill="#d9ba82" />
          <path d="M385 162L316 316H495L461 162Z" fill="#f4d3a1" opacity=".08" />
          <g transform="translate(139 251)">
            <rect x="-57" y="-46" width="171" height="103" rx="9" fill="#494158" stroke="#9b86a0" />
            <g className="art-vinyl">
              <circle r="41" fill="#101626" stroke="#71677e" />
              {[20, 28, 35].map(r => (
                <circle key={r} r={r} fill="none" stroke="#494457" />
              ))}
              <circle r="12" fill="#c39baf" />
              <path d="M0-10V-3" stroke="#eee0d5" strokeWidth="3" />
            </g>
            <path d="M88-29V9L47 29" fill="none" stroke="#b9abb8" strokeWidth="4" />
          </g>
          <path
            d="M335 277H379V307Q357 327 335 307Z M380 280Q412 283 382 300"
            fill="#bba1b4"
            stroke="#e2cad3"
            strokeWidth="2"
          />
          <path
            className="art-steam"
            d="M355 267Q339 251 356 239T353 208"
            fill="none"
            stroke="#e4cfdf"
            strokeWidth="3"
            opacity=".6"
          />
        </>
      );
    case 'scholar-ascent':
      return (
        <>
          <g fill="none" stroke="#7e976f" strokeWidth="4" opacity=".4">
            <path d="M75 337V70H220V337M420 337V70H565V337M75 150H220M420 150H565M75 229H220M420 229H565" />
            {sequence(16).map(i => (
              <path key={i} d={`M${90 + (i % 8) * 16 + (i > 7 ? 345 : 0)} 144V${84 + (i % 4) * 9}`} strokeWidth="9" />
            ))}
          </g>
          <path d="M160 348H480M186 365H454M214 382H426" stroke="#a69658" strokeWidth="8" />
          <Book />
          <g className="art-ascending" stroke="#f1db8b" strokeWidth="2">
            {sequence(7).map(i => (
              <path key={i} d={`M${260 + i * 20} ${190 - (i % 3) * 23}v-14`} />
            ))}
          </g>
        </>
      );
    case 'sunrise-sprint':
      return (
        <>
          <g className="art-sun">
            <circle cx="320" cy="198" r="74" fill="#f6b56f" />
            <g stroke="#ffd79b" strokeWidth="3">
              {sequence(12).map(i => (
                <path key={i} d="M320 106V87" transform={`rotate(${i * 30} 320 198)`} />
              ))}
            </g>
          </g>
          <path d="M0 295Q165 221 320 294Q479 233 640 295V400H0Z" fill="#6e4739" />
          <path d="M0 343Q195 278 344 330Q478 280 640 322V400H0Z" fill="#342b32" />
          <circle
            cx="320"
            cy="198"
            r="110"
            fill="none"
            stroke="#ffddb0"
            opacity=".5"
            strokeDasharray="2 12"
            strokeWidth="5"
          />
          <path className="art-dial" d="M320 198L320 105" stroke="#fff3cc" strokeWidth="3" />
          <circle cx="320" cy="198" r="7" fill="#fff3cc" />
        </>
      );
    case 'cosmic-desk':
      return (
        <>
          <Stars />
          <circle cx="320" cy="183" r="130" fill="none" stroke="#596891" strokeWidth="8" />
          <ellipse cx="320" cy="183" rx="110" ry="42" fill="none" stroke="#8599bf" transform="rotate(-25 320 183)" />
          <circle cx="320" cy="183" r="46" fill="#7373ae" />
          <path d="M279 176Q319 160 361 183M283 195Q321 182 356 202" fill="none" stroke="#a9a4d2" strokeWidth="5" />
          <g className="art-orbit">
            <circle cx="423" cy="144" r="13" fill="#ded0ac" />
          </g>
          <path d="M144 334H496M175 334V390M465 334V390" stroke="#65718f" strokeWidth="8" />
          <path d="M256 290H361L376 327H246Z" fill="#323e5b" stroke="#9da9d0" strokeWidth="2" />
          <path d="M267 298H350" stroke="#c3b5ef" />
        </>
      );
  }
}

/** Original vector scenes. No fetched assets or per-frame React rendering. */
export function ThemeArtwork({
  skin,
  animated = false,
  className = '',
}: {
  skin: SkinId;
  animated?: boolean;
  className?: string;
}) {
  const id = useId().replace(/:/g, '');
  const svg = useRef<SVGSVGElement>(null);
  const [suspended, setSuspended] = useState(true);
  useEffect(() => {
    if (!animated || !svg.current) return;
    let visible = false;
    const sync = () => setSuspended(!visible || document.hidden);
    const observer = new IntersectionObserver(entries => {
      visible = entries[0]?.isIntersecting ?? false;
      sync();
    });
    observer.observe(svg.current);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [animated]);
  return (
    <svg
      ref={svg}
      data-suspended={suspended}
      className={`theme-artwork ${className}`}
      data-art-skin={skin}
      data-animated={animated ? 'true' : 'false'}
      viewBox="0 0 640 400"
      style={{'--art-steel-paint': `url(#${id}-steel)`, '--art-wood-paint': `url(#${id}-wood)`} as CSSProperties}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={`${id}-halo`}>
          <stop stopColor="var(--art-accent)" stopOpacity=".22" />
          <stop offset="1" stopColor="var(--art-accent)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-steel`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#b4cbd0" />
          <stop offset=".3" stopColor="#46616e" />
          <stop offset=".55" stopColor="#829da6" />
          <stop offset="1" stopColor="#293c4b" />
        </linearGradient>
        <linearGradient id={`${id}-wood`}>
          <stop stopColor="#493227" />
          <stop offset=".4" stopColor="#ae7950" />
          <stop offset=".7" stopColor="#80553c" />
          <stop offset="1" stopColor="#3e2923" />
        </linearGradient>
      </defs>
      <ellipse cx="320" cy="210" rx="305" ry="190" fill={`url(#${id}-halo)`} />
      <Subject skin={skin} />
    </svg>
  );
}
