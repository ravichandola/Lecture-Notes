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
  'wizarding-hall': {subject: 'A lesson by floating candlelight', motion: 'Enchanted pages · wand-written spells'},
  'galactic-saber': {subject: 'Light the way through deep space', motion: 'Blade ignition · orbital flight'},
  'winterfell-frost': {subject: 'Hold the northern watch', motion: 'Wind-torn banner · falling snow'},
  'neon-edgerunner': {subject: 'After hours in the neon city', motion: 'Runner afterimages · holographic signs'},
  'nichirin-ember': {subject: 'The rhythm of the blade', motion: 'Breathing arc · flowing flame'},
  'cursed-indigo': {subject: 'Within the infinite domain', motion: 'Converging energy · expanding rings'},
  'matcha-sanctuary': {subject: 'A little home in the forest', motion: 'Swaying trees · curious forest spirits'},
  'dualsense-pulse': {subject: 'Ready for the next chapter', motion: 'Controller light · orbiting symbols'},
  'erdtree-gold': {subject: 'Rest beneath the golden boughs', motion: 'Light through branches · drifting grace'},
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
  return <g stroke="var(--art-gold)" strokeWidth="2" strokeLinejoin="round">
    <path d="M195 250 Q255 221 320 246 Q385 221 445 250 L437 310 Q377 286 320 312 Q263 286 203 310Z" fill="#211c24" />
    <path d="M320 246V312 M203 257Q262 238 310 253 M330 253Q385 238 437 257 M210 270Q260 252 303 265 M337 265Q386 252 430 270 M214 281Q260 268 300 279 M340 279Q380 268 427 281" fill="none" opacity=".65" />
    <path className="art-page" d="M320 247Q280 202 222 223L210 272Q268 261 320 309Z" fill="#d3be8b" fillOpacity=".32" />
  </g>;
}
function Stars() {
  return <g fill="var(--art-ink)">{sequence(28).map(i => <circle key={i} className="art-twinkle" style={delay(-i * .7)} cx={25 + (i * 137) % 590} cy={20 + (i * 71) % 300} r={i % 4 === 0 ? 1.8 : .8} />)}</g>;
}
function Mountains() {
  return <g><path d="M0 305L100 155L170 230L260 90L355 247L450 140L640 304V400H0Z" fill="#182c36" /><path d="M208 177L260 90L310 174L270 153L250 169L240 149Z M60 215L100 155L141 209L107 192L92 207Z M415 183L450 140L494 179L453 166Z" fill="#98bdc8" opacity=".3" /></g>;
}
function Skyline() {
  return <g>{sequence(13).map(i => {
    const y = 150 + (i * 43) % 130;
    return <g key={i}><path d={`M${i * 52} 400V${y}h38V400`} fill={i % 2 ? '#121522' : '#1b2131'} stroke="#687180" strokeOpacity=".28" />{sequence(5).map(j => <path key={j} d={`M${i * 52 + 9} ${y + 18 + j * 23}h5m9 0h5`} stroke="var(--art-gold)" strokeWidth="3" opacity=".45" />)}</g>;
  })}</g>;
}
function Palm({x, scale = 1}: {x: number; scale?: number}) {
  return <g transform={`translate(${x} 350) scale(${scale})`} fill="#110f20" stroke="#110f20" strokeWidth="5"><path d="M0 0Q14-80 0-162" fill="none" /><g className="art-foliage"><path d="M0-162Q-50-200-83-145Q-36-169 0-162Q-30-217 16-220Q2-189 0-162Q46-209 83-165Q37-182 0-162Q54-173 70-123Q32-153 0-162Q-39-169-54-119Q-26-151 0-162" /></g></g>;
}
function Car({rear = false}: {rear?: boolean}) {
  return rear ? <g stroke="var(--art-accent)" strokeWidth="2"><path d="M240 315L258 267Q320 252 382 267L400 315L393 353H247Z" fill="#19152c" /><path d="M265 271H375L387 305H253Z" fill="#77608b" /><path d="M255 325H385" stroke="#ff657f" strokeWidth="6" /><path d="M258 354V365M382 354V365" stroke="#060912" strokeWidth="18" /></g> : <g stroke="var(--art-accent)" strokeWidth="2"><path d="M167 315L210 304L255 267H339L377 300L450 315L457 343H164Z" fill="#221a35" /><path d="M228 302L265 276H331L361 302Z" fill="#91bed0" fillOpacity=".45" /><path d="M174 320H445" stroke="#fa9fc4" /><path d="M424 326H451" stroke="#fff0ba" strokeWidth="5" />{[222, 394].map(x => <g key={x}><circle cx={x} cy="341" r="23" fill="#080c18" /><circle className="art-wheel" cx={x} cy="341" r="13" fill="none" strokeDasharray="8 5" stroke="#bfc5d3" /></g>)}</g>;
}
function Runes() {
  const glyphs = ['M-5 9V-9L5-2L-5 3', 'M-5-9L5 0L-5 9M5-9V9', 'M0 10V-10M-6-4L0-10L6-4', 'M-6-9V9L6-3V9'];
  return <g fill="none" stroke="var(--art-accent)" strokeWidth="2">{sequence(9).map(i => <path key={i} className="art-rune" style={delay(-i * .65)} d={glyphs[i % glyphs.length]} transform={`translate(${115 + i * 51} 349)`} />)}</g>;
}
function Subject({skin}: {skin: SkinId}) {
  switch (skin) {
    case 'leviathan-frost': return <>
      <Mountains /><circle cx="367" cy="175" r="108" fill="none" stroke="var(--art-accent)" strokeOpacity=".18" strokeWidth="2" strokeDasharray="3 15" />
      <path className="art-frost-trail" d="M58 296Q550 385 457 141Q417 59 327 127" fill="none" stroke="var(--art-accent)" strokeWidth="5" strokeLinecap="round" />
      <path d="M233 325L283 310L339 319L362 348L346 371H237L219 350Z" fill="#35434a" stroke="#6c858b" strokeWidth="2" />
      <path d="M233 325L273 337L339 319M273 337L267 371M273 337L296 350L346 371" fill="none" stroke="#192d36" strokeWidth="3" />
      <g className="art-axe">
        <path d="M280 317Q297 240 340 99L355 102Q317 251 300 324Z" fill="var(--art-wood-paint)" stroke="#c69a68" strokeWidth="3" />
        {sequence(7).map(i => <path key={i} d={`M${286 + i * 3} ${301 - i * 12}l17 5`} stroke="#302b2b" strokeWidth="5" />)}
        <path d="M331 108Q393 120 428 74Q455 127 424 186Q394 151 323 151Z" fill="var(--art-steel-paint)" stroke="#b5dbe5" strokeWidth="3" />
        <path d="M340 115Q389 134 420 100M333 144Q389 136 422 170" fill="none" stroke="#d7e9df" strokeOpacity=".5" strokeWidth="1" />
        <path d="M311 249Q323 191 344 116M305 246Q318 190 337 124" fill="none" stroke="#d6a477" strokeWidth="1" opacity=".6" />
        <path d="M428 74Q455 127 424 186L415 167Q437 126 421 96Z" fill="#ddf5f8" />
        <path d="M331 111L299 95L286 131L324 148Z" fill="#6a828a" stroke="#c4e1dd" strokeWidth="2" />
        <path className="art-engraving" d="M348 124L361 135L349 142M371 119V146M368 129L383 120M389 119L400 137L390 148M405 112L413 127L407 143" fill="none" stroke="#b9f5ff" strokeWidth="2.5" />
        <path d="M284 316L297 323L293 337L278 332Z" fill="#b3c8c8" />
      </g>
      <path className="art-ice-crack" d="M294 326L253 338L244 360M253 338L212 329M294 326L337 343L359 374M337 343L392 334M294 326L299 380" fill="none" stroke="var(--art-accent)" strokeWidth="2" /><Runes />
    </>;
    case 'gotham-noir': return <><Skyline /><g className="art-signal"><ellipse cx="442" cy="109" rx="94" ry="56" fill="#f9e7aa" opacity=".16" /><path d="M380 102Q401 113 413 93L427 112L434 91L441 103L448 91L456 112L470 93Q481 113 503 102L488 126L465 124L441 141L418 124L394 126Z" fill="#10151d" /></g><path d="M79 400V269H182V400" fill="#080d15" /><g className="art-cape"><path d="M131 208L136 190L145 201L153 190L158 213L170 246L193 310L163 294L151 308L137 291L110 305L117 243Z" fill="#050912" stroke="#748392" strokeOpacity=".6" /></g><path d="M115 247L91 270L113 269" fill="#050912" /></>;
    case 'web-verse': return <WebSwinger />;
    case 'wizarding-hall': return <><g fill="none" stroke="#94734f" strokeWidth="9" opacity=".5">{[65, 235, 405].map(x => <path key={x} d={`M${x} 350V150Q${x + 85} 0 ${x + 170} 150V350`} />)}</g>{sequence(7).map(i => <g key={i} className="art-candle" style={delay(-i * 1.1)}><path d={`M${94 + i * 74} ${99 + (i % 3) * 28}v30`} stroke="#ebd3a1" strokeWidth="7" /><ellipse className="art-flame" cx={94 + i * 74} cy={92 + (i % 3) * 28} rx="4" ry="9" fill="#ffe5a0" /></g>)}<Book /><path className="art-spell" d="M190 224C130 135 443 133 431 207C422 261 267 220 304 177C339 137 401 179 356 198" fill="none" stroke="#ffe1a0" strokeWidth="2" /><path d="M451 307L510 226" stroke="#a1784e" strokeWidth="5" /></>;
    case 'galactic-saber': return <><Stars /><path d="M50 370V95L157 30H483L590 95V370M65 108L166 45H474L575 108" fill="none" stroke="#627582" strokeWidth="8" /><g data-art-subject="saber" transform="rotate(35 320 230)"><g className="art-saber-blade"><path d="M320 255V66" stroke="#42e6fa" strokeWidth="18" opacity=".25" strokeLinecap="round" /><path d="M320 255V66" stroke="#b8ffff" strokeWidth="7" strokeLinecap="round" /></g><path d="M310 256H330V332H310Z" fill="#9facb6" stroke="#e3eef4" strokeWidth="2" />{sequence(6).map(i => <path key={i} d={`M310 ${275 + i * 8}h20`} stroke="#253340" strokeWidth="4" />)}<circle cx="320" cy="266" r="3" fill="#f57c86" /></g></>;
    case 'winterfell-frost': return <><Mountains /><g fill="#26323e" stroke="#687c86" strokeWidth="2"><path d="M70 350V194H90V173H108V194H127V173H145V194H165V350M475 350V194H495V173H513V194H532V173H550V194H570V350M165 244H475V350H165Z" /><path d="M300 350V285Q320 250 340 285V350" fill="#0b1420" /></g><path d="M435 116V338" stroke="#a6b8bb" strokeWidth="4" /><g className="art-banner"><path d="M439 117H532L521 220L482 239L439 220Z" fill="#778a93" /><path d="M457 167L468 143L483 154L503 143L497 170L510 181L489 184L480 204L473 182L459 177L474 167Z" fill="#192935" /></g><g stroke="#d7e6e9" strokeWidth="3"><path d="M251 316L261 203L271 316L261 338Z" fill="#7e9da9" /><path d="M239 205H282M261 205V177" /><circle cx="261" cy="173" r="6" fill="#a2b6bd" /></g></>;
    case 'neon-edgerunner': return <NeonRunner />;
    case 'nichirin-ember': return <><circle cx="320" cy="188" r="116" fill="#e65a31" opacity=".13" /><g className="art-breathing-arc" fill="none" strokeLinecap="round"><path d="M181 278C47 112 403 14 466 196C518 351 273 369 222 263" stroke="#ed5e34" strokeWidth="18" /><path d="M181 278C69 116 395 37 457 199C494 304 340 353 249 283" stroke="#ffce7e" strokeWidth="6" /><path d="M191 266C143 149 400 98 424 204" stroke="#fff0ba" strokeWidth="2" /></g><g data-art-subject="katana" transform="rotate(38 320 220)"><path d="M315 267L317 73Q337 161 325 267Z" fill="#e3e3dc" /><path d="M298 267H343" stroke="#b87944" strokeWidth="7" /><path d="M319 274V337" stroke="#3e2c2a" strokeWidth="12" /><path d="M319 278V332" stroke="#f3a47a" strokeWidth="7" strokeDasharray="4 7" /></g></>;
    case 'cursed-indigo': return <><Stars /><g className="art-domain" fill="none" stroke="var(--art-accent)">{[65, 95, 130, 168].map((r, i) => <ellipse key={r} cx="320" cy="196" rx={r} ry={r * .65} strokeWidth={i === 0 ? 3 : 1} strokeDasharray={i % 2 ? '2 11' : undefined} transform={`rotate(${i * 37} 320 196)`} />)}</g><g className="art-converge"><circle cx="276" cy="194" r="23" fill="#5a92ff" /><circle cx="364" cy="194" r="23" fill="#ef6caa" /></g><circle className="art-domain-core" cx="320" cy="194" r="31" fill="#d3baff" fillOpacity=".4" stroke="#efe2ff" /></>;
    case 'matcha-sanctuary': return <><path d="M0 317Q150 193 327 288Q470 203 640 297V400H0Z" fill="#294b36" /><g className="art-foliage" fill="#527947">{[55, 132, 510, 583].map((x, i) => <g key={x}><path d={`M${x} 348V${150 + i * 8}`} stroke="#775e40" strokeWidth="9" /><ellipse cx={x} cy={159 + i * 8} rx="53" ry="86" /></g>)}</g><path d="M224 230H415V341H224Z" fill="#9b9b65" /><path d="M203 238L320 130L435 238Z" fill="#4e6950" stroke="#9fb076" strokeWidth="4" /><path d="M286 341V277Q320 249 349 277V341" fill="#3d4b39" /><rect x="366" y="256" width="29" height="33" rx="5" fill="#f1d184" /><path d="M364 174V135H385V194" fill="#8b7860" /><path className="art-steam" d="M375 128Q352 111 377 94T376 52" fill="none" stroke="#e7edcf" opacity=".5" strokeWidth="7" /><g className="art-spirit" fill="#e7efd0"><ellipse cx="188" cy="330" rx="15" ry="22" /><circle cx="188" cy="303" r="17" /><circle cx="182" cy="302" r="3" fill="#244334" /><circle cx="194" cy="302" r="3" fill="#244334" /></g></>;
    case 'dualsense-pulse': return <><g className="art-controller"><path d="M218 157Q196 146 181 178L151 276Q149 317 179 306L231 258H409L461 306Q491 317 489 276L459 178Q444 146 422 157Z" fill="#e0e8ee" stroke="#8eabd3" strokeWidth="3" /><path d="M253 158H387L376 232H264Z" fill="#1e2c44" stroke="#73bfff" strokeWidth="3" /><path d="M251 248Q320 276 389 248L403 267H237Z" fill="#152338" /><path d="M209 183V225M188 204H230" stroke="#34445f" strokeWidth="12" /><circle cx="273" cy="241" r="18" fill="#243149" stroke="#6ba8e6" /><circle cx="368" cy="241" r="18" fill="#243149" stroke="#6ba8e6" /><g fill="none" stroke="#596d9e" strokeWidth="2"><path d="M420 178L428 191H412Z M412 218L426 232M426 218L412 232" /><circle cx="442" cy="204" r="7" /><rect x="390" y="197" width="13" height="13" /></g></g><g className="art-symbols" fill="none" stroke="#aacfff" strokeWidth="2"><circle cx="150" cy="110" r="15" /><path d="M460 91L479 120H441Z M512 255L534 277M534 255L512 277" /><rect x="91" y="249" width="24" height="24" /></g></>;
    case 'erdtree-gold': return <><g fill="none" stroke="#8c834e" strokeWidth="12" opacity=".35"><path d="M66 350V174Q105 100 144 174V350M496 350V174Q535 100 574 174V350" /></g><g className="art-tree" fill="none" strokeLinecap="round"><path d="M320 349Q298 250 321 180Q344 126 321 65M318 216Q259 166 213 158L171 99M321 179L379 136L421 78M315 268L251 232L208 232M331 137L282 103L272 65M379 136L435 147L475 118M263 185L250 121L219 93" stroke="#b6a451" strokeWidth="15" /><path className="art-branch-light" d="M320 349Q298 250 321 180Q344 126 321 65M318 216Q259 166 213 158L171 99M321 179L379 136L421 78M315 268L251 232L208 232M331 137L282 103L272 65M379 136L435 147L475 118" stroke="#ffe9a1" strokeWidth="3" />{sequence(35).map(i => <ellipse key={i} cx={180 + (i * 67) % 284} cy={68 + (i * 31) % 135} rx="7" ry="3" fill="#eddb81" stroke="none" transform={`rotate(${i * 29} ${180 + (i * 67) % 284} ${68 + (i * 31) % 135})`} />)}</g><ellipse className="art-grace" cx="320" cy="355" rx="55" ry="7" fill="none" stroke="#ffe9a1" strokeWidth="2" /></>;
    case 'vice-horizon':
    case 'sunset-heist': return <><circle cx="320" cy="162" r="82" fill="#f6a689" opacity=".65" /><path d="M0 257H640V400H0Z" fill="#24213a" /><path d="M270 257L97 400M370 257L543 400" stroke="#e38cae" strokeWidth="2" /><path className="art-road" d="M320 273V296M320 318V359M320 385V423" stroke="#edd8bd" strokeWidth="3" strokeDasharray="20 22" /><Palm x={90} /><Palm x={553} scale={.85} />{skin === 'vice-horizon' ? <g className="art-cruise"><Car /></g> : <><Car rear /><g className="art-chase" strokeWidth="4"><path d="M152 291H191" stroke="#ff6e98" /><path d="M452 291H491" stroke="#7acbff" /></g></>}</>;
    case 'dark-prism': return <><Stars /><path d="M286 103L194 288H419Z" fill="#a9b9dc" fillOpacity=".06" stroke="#e5e2f1" strokeWidth="2" /><path d="M286 103L309 269L419 288M194 288L309 269" fill="none" stroke="#94a7c2" opacity=".6" /><path className="art-prism-input" d="M20 201L247 183L322 204" fill="none" stroke="#fff7e5" strokeWidth="3" /><g className="art-spectrum">{['#f58b94', '#f8b16e', '#f0de85', '#8cddaa', '#82cee7', '#a7a2ef', '#d4a6f1'].map((c, i) => <path key={c} d={`M337 ${206 + i * 2}L628 ${205 + i * 20}`} stroke={c} strokeWidth="6" opacity=".85" />)}</g></>;
    case 'heavy-chrome': return <><g fill="#282b31" stroke="#727984" strokeWidth="2"><rect x="71" y="141" width="137" height="205" rx="5" /><rect x="432" y="141" width="137" height="205" rx="5" />{[140, 500].map(x => <g key={x}>{[205, 288].map(y => <g key={y}><circle cx={x} cy={y} r="40" fill="#12161f" /><circle cx={x} cy={y} r="27" fill="none" /><circle cx={x} cy={y} r="10" fill="#58616f" /></g>)}</g>)}</g><g data-art-subject="guitar" transform="rotate(24 320 220)"><path d="M310 225L280 208L245 301L305 279L341 332L366 250L333 222V81H311Z" fill="#343d4c" stroke="#c9d3dd" strokeWidth="3" /><path d="M311 83L305 46L336 39L333 83Z" fill="#9cabb8" /><path className="art-strings" d="M316 65V278M321 65V282M326 65V286" stroke="#e6e9ee" strokeWidth="1" /><path d="M303 252H337M306 267H339" stroke="#a5adb6" strokeWidth="6" /></g></>;
    case 'midnight-lofi': return <><rect x="69" y="44" width="314" height="222" rx="75" fill="#212942" stroke="#7a7291" strokeWidth="6" /><path d="M224 46V266M69 172H383" stroke="#7a7291" strokeWidth="5" /><g stroke="#b5bddf" opacity=".4">{sequence(14).map(i => <path key={i} className="art-window-rain" style={delay(-i * .4)} d={`M${95 + i * 20} ${76 + (i * 37) % 140}l-3 24`} />)}</g><path d="M45 317H597V339H45Z" fill="#795751" /><path d="M476 316V173L435 129" fill="none" stroke="#c2aa91" strokeWidth="6" /><path d="M397 120Q422 95 444 118L464 158H381Z" fill="#d9ba82" /><path d="M385 162L316 316H495L461 162Z" fill="#f4d3a1" opacity=".08" /><g transform="translate(139 251)"><rect x="-57" y="-46" width="171" height="103" rx="9" fill="#494158" stroke="#9b86a0" /><g className="art-vinyl"><circle r="41" fill="#101626" stroke="#71677e" />{[20, 28, 35].map(r => <circle key={r} r={r} fill="none" stroke="#494457" />)}<circle r="12" fill="#c39baf" /><path d="M0-10V-3" stroke="#eee0d5" strokeWidth="3" /></g><path d="M88-29V9L47 29" fill="none" stroke="#b9abb8" strokeWidth="4" /></g><path d="M335 277H379V307Q357 327 335 307Z M380 280Q412 283 382 300" fill="#bba1b4" stroke="#e2cad3" strokeWidth="2" /><path className="art-steam" d="M355 267Q339 251 356 239T353 208" fill="none" stroke="#e4cfdf" strokeWidth="3" opacity=".6" /></>;
    case 'scholar-ascent': return <><g fill="none" stroke="#7e976f" strokeWidth="4" opacity=".4"><path d="M75 337V70H220V337M420 337V70H565V337M75 150H220M420 150H565M75 229H220M420 229H565" />{sequence(16).map(i => <path key={i} d={`M${90 + (i % 8) * 16 + (i > 7 ? 345 : 0)} 144V${84 + i % 4 * 9}`} strokeWidth="9" />)}</g><path d="M160 348H480M186 365H454M214 382H426" stroke="#a69658" strokeWidth="8" /><Book /><g className="art-ascending" stroke="#f1db8b" strokeWidth="2">{sequence(7).map(i => <path key={i} d={`M${260 + i * 20} ${190 - i % 3 * 23}v-14`} />)}</g></>;
    case 'sunrise-sprint': return <><g className="art-sun"><circle cx="320" cy="198" r="74" fill="#f6b56f" /><g stroke="#ffd79b" strokeWidth="3">{sequence(12).map(i => <path key={i} d="M320 106V87" transform={`rotate(${i * 30} 320 198)`} />)}</g></g><path d="M0 295Q165 221 320 294Q479 233 640 295V400H0Z" fill="#6e4739" /><path d="M0 343Q195 278 344 330Q478 280 640 322V400H0Z" fill="#342b32" /><circle cx="320" cy="198" r="110" fill="none" stroke="#ffddb0" opacity=".5" strokeDasharray="2 12" strokeWidth="5" /><path className="art-dial" d="M320 198L320 105" stroke="#fff3cc" strokeWidth="3" /><circle cx="320" cy="198" r="7" fill="#fff3cc" /></>;
    case 'cosmic-desk': return <><Stars /><circle cx="320" cy="183" r="130" fill="none" stroke="#596891" strokeWidth="8" /><ellipse cx="320" cy="183" rx="110" ry="42" fill="none" stroke="#8599bf" transform="rotate(-25 320 183)" /><circle cx="320" cy="183" r="46" fill="#7373ae" /><path d="M279 176Q319 160 361 183M283 195Q321 182 356 202" fill="none" stroke="#a9a4d2" strokeWidth="5" /><g className="art-orbit"><circle cx="423" cy="144" r="13" fill="#ded0ac" /></g><path d="M144 334H496M175 334V390M465 334V390" stroke="#65718f" strokeWidth="8" /><path d="M256 290H361L376 327H246Z" fill="#323e5b" stroke="#9da9d0" strokeWidth="2" /><path d="M267 298H350" stroke="#c3b5ef" /></>;
  }
}

/** Original vector scenes. No fetched assets or per-frame React rendering. */
export function ThemeArtwork({skin, animated = false, className = ''}: {skin: SkinId; animated?: boolean; className?: string}) {
  const id = useId().replace(/:/g, '');
  const svg = useRef<SVGSVGElement>(null);
  const [suspended, setSuspended] = useState(true);
  useEffect(() => {
    if (!animated || !svg.current) return;
    let visible = false;
    const sync = () => setSuspended(!visible || document.hidden);
    const observer = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? false; sync(); });
    observer.observe(svg.current);
    document.addEventListener('visibilitychange', sync);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', sync); };
  }, [animated]);
  return <svg ref={svg} data-suspended={suspended} className={`theme-artwork ${className}`} data-art-skin={skin} data-animated={animated ? 'true' : 'false'} viewBox="0 0 640 400" style={{'--art-steel-paint': `url(#${id}-steel)`, '--art-wood-paint': `url(#${id}-wood)`} as CSSProperties} fill="none" aria-hidden="true" focusable="false">
    <defs><radialGradient id={`${id}-halo`}><stop stopColor="var(--art-accent)" stopOpacity=".22" /><stop offset="1" stopColor="var(--art-accent)" stopOpacity="0" /></radialGradient>
      <linearGradient id={`${id}-steel`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#b4cbd0" /><stop offset=".3" stopColor="#46616e" /><stop offset=".55" stopColor="#829da6" /><stop offset="1" stopColor="#293c4b" /></linearGradient>
      <linearGradient id={`${id}-wood`}><stop stopColor="#493227" /><stop offset=".4" stopColor="#ae7950" /><stop offset=".7" stopColor="#80553c" /><stop offset="1" stopColor="#3e2923" /></linearGradient>
    </defs>
    <ellipse cx="320" cy="210" rx="305" ry="190" fill={`url(#${id}-halo)`} />
    <Subject skin={skin} />
  </svg>;
}
