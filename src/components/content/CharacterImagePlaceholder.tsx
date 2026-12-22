import { memo, useId } from "react"

// A deterministic landscape keeps the card and the large placeholder identical.
// IDs stay local to each instance, even when several character tabs are mounted.
function landscapeNoise() {
  let seed = 242
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
}

export const PortraitPlaceholder = memo(function PortraitPlaceholder() {
  const id = useId()
  const rand = landscapeNoise()
  const num = (v: number) => +v.toFixed(2)
  const ref = (name: string) => 'url(#' + id + name + ')'

  function peaks(anchors: number[][], roughness: number, opacity: number, paint='land', base=390) {
    const points = [anchors[0]]
    function split([x,y]: number[], [xx,yy]: number[], a: number) {
      if (xx-x < 1.9) { points.push([xx,yy]); return }
      const mid = [(x+xx)/2, (y+yy)/2+(rand()-.5)*a]
      split([x,y],mid,a*.61)
      split(mid,[xx,yy],a*.61)
    }
    for (let i=1; i<anchors.length; i++) split(anchors[i-1], anchors[i], roughness)
    return <path opacity={opacity} fill={ref(paint)} d={`M${points.map(p=>p.map(num).join(' ')).join('L')}V${base}H-12Z`}/>
  }
  const pine = (x: number, y: number, h: number, k: number) => {
    let d=`M${x} ${y}l${-h*.031} 0L${x} ${y-h}l${h*.026} ${h}Z`
    for (let i=0; i<13; i++) {
      const m=1-i/15, py=y-m*h, v=(.12+.88*(1-m))*h*.28
      for (const s of [-1,1]) {
        const end=x+v*s*(.55+rand()*.56)
        d+=`M${x} ${num(py)}Q${num((end+x)*.5)} ${num(py+.07*h)} ${num(end)} ${num(py+.09*h)}l${num(-(end-x)*.2)} 0l${num(.021*h*s)} ${num(.018*h)}L${x} ${num(py+.083*h)}Z`
      }
    }
    return <path d={d} key={x} fill="var(--near)" opacity={k}/>
  }
  const birds=[[79,101,.72,8],[94,83,.43,-8],[66,77,.36,2],[242,158,.38,8],[252,151,.24,-9]]
    .map(([x,y,s,r])=><path key={x} transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} d="M-13 -5Q-6 -6 0 -1Q5 -8 15 -9Q5 -6 1 2L0 3Q-6 -4 -13 -5" fill="var(--swift)"/>)
  const water=Array.from({length:100},(_,i)=><path key={i} d={`M${num(35+rand()*252)} ${num(247+rand()*39)}h${num(rand()*26+1)}`} stroke="var(--near)" opacity={num(.04+rand()*.19)} strokeWidth={num(.15+rand()*.58)}/>)
  const reflection=Array.from({length:22},(_,i)=><path key={i} d={`M${num(171-rand()*13+i*.15)} ${num(247+i*1.3)}h${num(4+rand()*18)}`} stroke="var(--sun)" opacity={num(.16+rand()*.42)} strokeWidth=".8"/>)
  return <svg aria-hidden="true" viewBox="0 0 330 350" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id={`${id}moon`} x2="0" y2="1">
        <stop stopColor="var(--moon)" stopOpacity=".64"/><stop offset="1" stopColor="var(--moon)" stopOpacity=".06"/>
      </linearGradient>
      <linearGradient id={`${id}bust`} x2=".13" y2=".92">
        <stop stopColor="var(--hair)"/><stop offset=".53" stopColor="var(--face)"/><stop offset=".82" stopColor="var(--haze)"/><stop offset="1" stopColor="var(--lake)"/>
      </linearGradient>
      <linearGradient id={`${id}land`} x2="0" y2="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(0 190) scale(1 64)">
        <stop stopColor="var(--hill)"/><stop offset="1" stopColor="var(--lake)"/>
      </linearGradient>
      <linearGradient id={`${id}shore`} x2="0" y2="1">
        <stop stopColor="var(--near)"/><stop offset="1" stopColor="var(--near)" stopOpacity=".12"/>
      </linearGradient>
      <linearGradient id={`${id}fade`} x2="0" y2="1">
        <stop offset=".58" stopColor="white"/><stop offset=".99" stopColor="black"/>
      </linearGradient>
      <mask id={`${id}soft`}><rect width="330" height="350" fill={ref('fade')}/></mask>
      <clipPath id={`${id}figure`}>
        <path d="M20 361Q33 283 63 256C80 240 108 230 132 217Q150 208 149 183L148 170C140 171 131 176 126 172C122 169 125 163 122 160Q118 158 122 155Q117 153 120 149L121 144Q111 143 113 139L123 124Q125 121 123 116Q121 109 124 100L128 88Q135 68 151 64Q160 57 179 61C198 60 219 74 225 94Q233 118 219 144Q206 164 209 190Q209 205 225 217C247 232 273 239 288 258Q312 290 317 361Z"/>
      </clipPath>
      <filter id={`${id}noise`}><feTurbulence type="fractalNoise" baseFrequency=".69" numOctaves="3" stitchTiles="stitch"/></filter>
    </defs>
    <g mask={ref('soft')}>
      <circle cx="170" cy="141" r="102" fill={ref('moon')}/>
      <circle cx="170" cy="141" r="108" stroke="var(--rim)" strokeWidth=".7" opacity=".55" fill="none"/>
      <path d="M278 141A108 108 0 0 0 181 33.6" stroke="var(--rim)" strokeWidth=".8" fill="none"/>
      <path d="M170 27l2 5-2 5-2-5z" fill="var(--rim)"/>
      {peaks([[-10,173],[22,192],[41,181],[62,164],[87,194],[110,183],[171,237],[215,204],[251,171],[263,175],[291,135],[301,141],[344,114]],16,.26)}
      {peaks([[-9,220],[46,194],[97,224],[110,217],[150,242],[214,220],[245,208],[276,178],[302,190],[345,156]],14,.45)}
      {birds}
      <g clipPath={ref('figure')}>
        <rect x="0" y="32" width="330" height="264" fill={ref('bust')}/>
        <path d="M149 183L148 170C140 171 131 176 126 172C122 169 125 163 122 160Q118 158 122 155Q117 153 120 149L121 144Q111 143 113 139L123 124Q125 121 123 116Q121 109 124 100" fill="none" stroke="var(--rim)" strokeWidth="1.6" opacity=".39"/>
        <circle cx="177" cy="204" r="15" fill="var(--sun)" opacity=".88"/>
        {peaks([[-10,131],[30,139],[70,165],[91,174],[103,169],[149,201],[172,218],[192,224],[224,191],[246,185],[281,163],[350,165]],10,.49)}
        {peaks([[-10,180],[66,202],[93,211],[122,196],[142,213],[164,215],[181,224],[202,214],[234,189],[278,215],[346,188]],10,.71)}
        {peaks([[-11,207],[46,194],[86,204],[118,216],[140,218],[167,234],[185,231],[210,216],[224,211],[245,206],[260,192],[341,198]],8,.84)}
        <rect y="245" width="330" height="100" fill="var(--lake)"/>
        {water}{reflection}
        {peaks([[-12,204],[67,217],[96,226],[123,227],[141,240],[170,245],[180,245],[211,236],[237,219],[289,205],[358,210]],6,.75,'shore',250)}
        {peaks([[-10,196],[62,233],[92,238],[121,242],[138,254],[154,256],[165,262],[174,265],[194,262],[227,249],[246,245],[261,238],[340,215]],6,.93,'shore',277)}
        <path d="M154 251q16 3 28 -1l-5 4h-17z M164 251l3-4h6l3 4" fill="var(--near)"/>
        <path d="M166 249L157 245" stroke="var(--near)" strokeWidth=".7"/>
      </g>
      {peaks([[-10,249],[43,228],[74,241],[92,252],[112,254],[133,267],[157,271],[189,282],[231,266],[266,248],[283,229],[304,223],[333,200]],9,.83,'shore')}
      {Array.from({length:34},()=>{const x=231+rand()*105;return pine(num(x),num(269-(x-231)*.51),num((7+rand()*26)*(x-200)/110),num(.47+rand()*.47))})}
      {peaks([[-10,268],[44,251],[96,268],[146,276],[185,291],[247,272],[273,266],[295,246],[340,225]],9,.99,'shore')}
      {pine(293,259,62,.88)}{pine(310,246,47,.92)}{pine(280,264,36,.82)}
    </g>
    <rect x="0" width="330" height="350" filter={ref('noise')} opacity=".11" style={{ mixBlendMode: "soft-light" }}/>
  </svg>
})

// Keep the name initial as the focal point at 32/40 px and in the large preview.
export function AvatarPlaceholder({ name }: { name: string }) {
  const id = useId()
  return <svg aria-hidden="true" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id={`${id}Sky`} x1=".25" y1="0" x2=".66" y2="1">
        <stop stopColor="var(--seal-sky)"/><stop offset=".55" stopColor="var(--seal-mid)"/><stop offset="1" stopColor="var(--seal-sun)"/>
      </linearGradient>
      <linearGradient id={`${id}Peak`} x2="0" y2="1">
        <stop stopColor="var(--hill)"/><stop offset="1" stopColor="var(--near)"/>
      </linearGradient>
      <clipPath id={`${id}Disc`}><circle cx="50" cy="50" r="49"/></clipPath>
    </defs>
    <g clipPath={`url(#${id}Disc)`}>
      <rect width="100" height="100" fill={`url(#${id}Sky)`}/>
      <circle cx="78" cy="67" r="6.5" fill="var(--seal-sun)"/>
      <g fill={`url(#${id}Peak)`}>
        <path d="M0 53L6 56L11 55L18 62L23 60L30 67L36 68L44 74L48 73L54 77L60 73L64 74L70 70L75 71L83 60L86 61L93 50L100 48V100H0Z" opacity=".48"/>
        <path d="M0 65L13 60L25 70L30 69L44 78L50 78L55 81L63 76L70 78L78 72L81 73L93 64L100 58V100H0Z" opacity=".65"/>
        <path d="M0 72L13 67L20 74L27 73L40 80L50 86L62 82L66 83L79 77L89 69L100 65V100H0Z"/>
      </g>
      <path d="M30 17q5-1 7 2q1-4 7-5q-5 2-7 7q-2-3-7-4M23 23q3-1 5 1q1-2 4-2q-3 1-4 4q-2-2-5-3" fill="var(--seal-type)" opacity=".75"/>
      <text x="49" y="62" textAnchor="middle" fill="var(--seal-type)" fontWeight="700" fontSize="47" style={{ fontFamily: "var(--font-serif, serif)" }}>{Array.from(name.trim())[0] || "人"}</text>
    </g>
    <circle cx="50" cy="50" r="48.5" fill="none" stroke="var(--rim)" strokeWidth="2"/>
    <circle cx="50" cy="50" r="44.6" fill="none" stroke="var(--rim)" strokeWidth=".7" opacity=".57"/>
  </svg>
}
