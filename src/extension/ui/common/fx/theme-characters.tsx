/**
 * The two character scenes. Both heroes are original designs. Animated groups carry an `art-` class and no
 * `transform` attribute (CSS would override it), so the still frame is the pose as drawn.
 */
const sequence = (n: number) => Array.from({length: n}, (_, i) => i);

/** A rounded limb with a dark comic outline. */
function Limb({d, color, width = 15, ink = '#0b0d1a'}: {d: string; color: string; width?: number; ink?: string}) {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke={ink} strokeWidth={width + 6} />
      <path d={d} stroke={color} strokeWidth={width} />
    </g>
  );
}

function Towers({
  y,
  step,
  width,
  fill,
  edge,
  lit,
}: {
  y: number;
  step: number;
  width: number;
  fill: string;
  edge?: string;
  lit?: string;
}) {
  return (
    <g>
      {sequence(Math.ceil(640 / step)).map(i => {
        const x = i * step;
        const top = y + ((i * 47) % 85);
        return (
          <g key={i}>
            <path
              d={`M${x} 400V${top}h${width * 0.3}v-12h${width * 0.4}v12h${width * 0.3}V400Z`}
              fill={fill}
              stroke={edge}
              strokeOpacity=".35"
            />
            {lit &&
              sequence(12)
                .filter(j => (i * 5 + j * 3) % 4 === 0)
                .map(j => (
                  <path
                    key={j}
                    d={`M${x + 7 + ((j % 3) * (width - 18)) / 2} ${top + 14 + Math.floor(j / 3) * 20}h6v8h-6Z`}
                    fill={lit}
                    opacity=".55"
                  />
                ))}
          </g>
        );
      })}
    </g>
  );
}

export function WebSwinger() {
  return (
    <>
      <path d="M28 28H300L236 372H28Z" fill="#2a1c4a" />
      <path d="M318 28H612V372H254Z" fill="#43183a" />
      <g fill="#ff6f91" opacity=".3">
        {sequence(63).map(i => (
          <circle key={i} cx={46 + (i % 9) * 15} cy={46 + Math.floor(i / 9) * 15} r={3.6 - Math.floor(i / 9) * 0.45} />
        ))}
      </g>
      <g className="art-burst" fill="#ffd166" opacity=".13">
        {sequence(14).map(i => {
          const a = (i * Math.PI) / 7;
          return (
            <path
              key={i}
              d={`M320 195L${320 + Math.cos(a) * 175} ${195 + Math.sin(a) * 175}L${320 + Math.cos(a + 0.2) * 175} ${195 + Math.sin(a + 0.2) * 175}Z`}
            />
          );
        })}
      </g>
      <Towers y={208} step={46} width={36} fill="#3a2358" />
      <Towers y={268} step={78} width={66} fill="#121024" edge="#ff6f91" lit="#ffd166" />
      <g stroke="#121024" strokeWidth="5" fill="#2b1d45">
        <path d="M96 268V238H140V268" />
        <path d="M90 238L118 220L146 238Z" />
      </g>
      <g fill="none" stroke="#f4ecff" strokeWidth="1.5" opacity=".55">
        <path d="M612 28L452 46M612 28L478 108M612 28L524 158M612 28L572 188M612 28L606 196" />
        {[52, 92, 132].map(r => (
          <path
            key={r}
            d={`M${612 - r} ${28 + r * 0.11}Q${612 - r * 0.72} ${28 + r * 0.24} ${612 - r * 0.84} ${28 + r * 0.52}Q${612 - r * 0.52} ${28 + r * 0.5} ${612 - r * 0.55} ${28 + r * 0.81}Q${612 - r * 0.24} ${28 + r * 0.7} ${612 - r * 0.25} ${28 + r * 0.97}Q${612 - r * 0.08} ${28 + r * 0.8} 611 ${28 + r}`}
          />
        ))}
      </g>
      <g className="art-pop">
        <path
          d="M58 92L84 86L82 62L108 76L126 54L140 76L172 64L168 88L198 96L170 108L182 132L148 122L134 146L118 124L88 138L94 114L60 114L80 102Z"
          fill="#ffd166"
          stroke="#0b0d1a"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <text x="127" y="107" textAnchor="middle" fontSize="19" fontWeight="900" fontStyle="italic" fill="#0b0d1a">
          WHOOSH!
        </text>
      </g>
      <g className="art-web-swing">
        {/* The line is outside the subject group: it is meant to run off the top of the frame. */}
        <path d="M320 0L361 108" stroke="#fff" strokeWidth="2.5" />
        <g data-art-subject="swinger">
          <g className="art-speed" stroke="#8ff0ff" strokeWidth="4" strokeLinecap="round">
            <path d="M196 164H244M180 192H232M206 262H240" />
          </g>
          <path
            className="art-scarf"
            d="M320 160Q282 146 256 158Q232 170 204 152Q222 186 258 179Q288 170 318 178Z"
            fill="#ffd166"
            stroke="#0b0d1a"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <Limb d="M304 224L270 244L238 222" color="#27356b" width={17} />
          <Limb d="M320 173L292 190L266 171" color="#168f92" />
          <circle cx="265" cy="170" r="9" fill="#ffc9a3" stroke="#0b0d1a" strokeWidth="3" />
          <path
            d="M314 160Q343 157 351 176L326 230Q309 238 293 224Z"
            fill="#1fc3bd"
            stroke="#0b0d1a"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <path d="M341 171L318 226M305 208L329 216" fill="none" stroke="#0e6f78" strokeWidth="4" />
          <Limb d="M311 227L352 238L338 277" color="#34488c" width={18} />
          <g fill="#fff" stroke="#0b0d1a" strokeWidth="3" strokeLinejoin="round">
            <path d="M329 271L348 275L352 287Q351 294 342 293L318 288Q317 280 327 280Z" />
            <path d="M243 212L230 228L217 221Q212 215 218 209L232 194Q239 197 236 206Z" />
          </g>
          <Limb d="M340 172L361 148L360 113" color="#1fc3bd" />
          <circle cx="361" cy="109" r="10" fill="#ffc9a3" stroke="#0b0d1a" strokeWidth="3" />
          <circle cx="326" cy="141" r="23" fill="#ff5d8f" stroke="#0b0d1a" strokeWidth="4" />
          <path d="M322 134Q346 126 349 147Q347 164 329 163Q314 154 322 134Z" fill="#ffc9a3" />
          <path
            d="M317 141L351 137L350 150L338 152L334 147L329 153L318 154Z"
            fill="#8ff0ff"
            stroke="#0b0d1a"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path d="M337 157Q342 159 346 155" fill="none" stroke="#0b0d1a" strokeWidth="2" />
        </g>
      </g>
    </>
  );
}

export function NeonRunner() {
  return (
    <>
      <circle cx="468" cy="116" r="78" fill="#ff4fa3" opacity=".2" />
      <circle cx="468" cy="116" r="60" fill="#ff9ac8" opacity=".55" />
      <path d="M404 128H532M410 142H526M420 156H516" stroke="#1a1030" strokeWidth="5" />
      <Towers y={150} step={44} width={34} fill="#241647" />
      <Towers y={220} step={74} width={60} fill="#110d24" edge="#4ef0ff" lit="#4ef0ff" />
      <g className="art-hologram" fill="none" strokeWidth="3">
        <rect x="66" y="78" width="54" height="150" rx="6" fill="#1b0f2e" stroke="#ff4fa3" />
        <text x="93" y="138" textAnchor="middle" fontSize="36" fontWeight="800" fill="#ffd1e8" stroke="none">
          夜
        </text>
        <text x="93" y="192" textAnchor="middle" fontSize="36" fontWeight="800" fill="#ffd1e8" stroke="none">
          走
        </text>
        <path d="M516 196H598V244H516ZM528 212H586M528 228H566" stroke="#f9f871" />
      </g>
      <g stroke="#9fdcff" strokeWidth="1.5" opacity=".4">
        {sequence(26).map(i => (
          <path
            key={i}
            className="art-window-rain"
            style={{animationDelay: `${-i * 0.27}s`, animationDuration: '1.4s'}}
            d={`M${30 + ((i * 89) % 600)} ${30 + ((i * 53) % 270)}l-8 24`}
          />
        ))}
      </g>
      <path d="M0 338H640V400H0Z" fill="#0b0918" />
      <path d="M0 338H640" stroke="#4ef0ff" strokeWidth="4" />
      <path
        className="art-road"
        d="M0 356H640M20 378H640"
        stroke="#ff4fa3"
        strokeWidth="3"
        strokeDasharray="52 32"
        opacity=".55"
      />
      <g className="art-dash" strokeWidth="4" strokeLinecap="round">
        <path d="M132 232H212M110 270H176M152 304H206" stroke="#4ef0ff" />
        <path d="M160 251H232M128 290H152" stroke="#ff4fa3" />
      </g>
      <g data-art-subject="runner">
        <g className="art-bob">
          <g className="art-echo" fill="none" strokeLinecap="round" strokeWidth="11">
            <path d="M307 222L277 261L241 289L202 282M306 214L320 232" stroke="#ff4fa3" opacity=".34" />
            <path d="M281 224L253 262L218 288L182 283" stroke="#4ef0ff" opacity=".22" />
          </g>
          <g className="art-arm-back">
            <Limb d="M336 219L303 231L290 204" color="#3b2a66" width={13} />
          </g>
          <path
            className="art-coat"
            d="M335 207Q298 208 268 228Q240 244 204 229Q224 252 252 254Q236 264 218 263Q260 282 296 265L320 250Z"
            fill="#f4e04d"
            stroke="#0b0d1a"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <g className="art-leg-back">
            <Limb d="M306 264L270 291L231 283" color="#2c2456" width={18} />
            <path
              d="M236 273L226 297L212 292L220 269Z"
              fill="#f9f871"
              stroke="#0b0d1a"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </g>
          <path
            d="M329 205Q358 205 362 224L323 273Q306 279 294 262Z"
            fill="#2a2150"
            stroke="#0b0d1a"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <path d="M352 217L315 265" stroke="#f4e04d" strokeWidth="6" />
          <path d="M300 256L324 272" stroke="#4ef0ff" strokeWidth="6" />
          <g className="art-leg-front">
            <Limb d="M311 266L350 284L343 324" color="#3b2f6e" width={19} />
            <path
              d="M334 317L352 319L368 328Q371 336 362 337H335Z"
              fill="#f9f871"
              stroke="#0b0d1a"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </g>
          <g className="art-arm-front">
            <Limb d="M348 221L370 250L399 232" color="#8fa3c7" width={14} />
            <path d="M352 227L368 247M377 246L394 236" stroke="#4ef0ff" strokeWidth="4" strokeLinecap="round" />
            <circle cx="370" cy="250" r="5" fill="#4ef0ff" />
            <circle cx="403" cy="230" r="9" fill="#dbeafe" stroke="#0b0d1a" strokeWidth="3" />
          </g>
          <circle cx="361" cy="188" r="20" fill="#f2b99b" stroke="#0b0d1a" strokeWidth="4" />
          <path
            d="M379 180Q374 159 351 164Q334 165 313 154Q325 170 334 173Q314 177 300 171Q318 192 342 188L346 200Q354 195 353 181Q366 185 379 180Z"
            fill="#ff4fa3"
            stroke="#0b0d1a"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path d="M358 187L382 185L380 193L360 195Z" fill="#4ef0ff" stroke="#0b0d1a" strokeWidth="2" />
        </g>
      </g>
    </>
  );
}
