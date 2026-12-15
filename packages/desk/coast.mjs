// 原创海岸插画。固定种子，重新生成的单文件保持一致。
export function coast(){
  let seed=13647
  function random(){seed=(seed*16807)%2147483647;return seed/2147483647}
  const n=x=>Math.round(x*10)/10
  const path=(d,fill,extra='')=>'<path d="'+d+'" fill="'+fill+'" '+extra+'/>'
  const repeat=(length,f)=>Array.from({length},(_,i)=>f(i)).join('')
  function ridge(points,color){
    let d='M0 300'
    for(let i=1;i<points.length;i++){
      const [x,y]=points[i-1], [a,b]=points[i]
      for(let j=x;j<a;j+=4){
        const v=y+(b-y)*(j-x)/(a-x)+Math.sin(j*.053)*2+random()*3
        d+='L'+j+' '+n(v)
      }
    }
    return path(d+'L1600 '+points.at(-1)[1]+'L1600 300Z',color)
  }
  function line(x,y,w,h,color,opacity){
    return path('M'+n(x)+' '+n(y)+'q'+n(w*.27)+' '+n(-h)+' '+n(w*.51)+' 0t'+n(w*.49)+' .2q'+n(-w*.22)+' '+n(h*.33)+' '+n(-w*.48)+' '+n(h*.32)+'T'+n(x)+' '+n(y),color,'opacity="'+n(opacity)+'"')
  }
  const birds=[[468,86,1.1],[518,76,.69],[536,102,.6],[1001,152,.58],[1029,133,.75]]
  return `<svg class="scene" viewBox="0 0 1600 540" preserveAspectRatio="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#f8f6ed" stop-opacity="0"/><stop offset=".94" stop-color="#f8dfba"/></linearGradient>
    <linearGradient id="sea" x2="0" y2="1"><stop stop-color="#8bbaae"/><stop offset=".36" stop-color="#509993"/><stop offset="1" stop-color="#124951"/></linearGradient>
    <linearGradient id="light" x2="0" y2="1"><stop stop-color="#eca554"/><stop offset="1" stop-color="#f5bc79"/></linearGradient>
    <linearGradient id="tail" x2=".35" y2="1"><stop stop-color="#17484f"/><stop offset=".6" stop-color="#123d47"/><stop offset="1" stop-color="#246368"/></linearGradient>
    <g id="pine"><path d="M0 0v-21M-1 -19L-6 -11L-3 -12L-8 -5L-1 -9L-1 0L1 0L1 -9L7 -6L3 -12L6 -11L0 -22Z"/></g>
  </defs>
  <path fill="url(#sky)" d="M0 0H1600V310H0Z"/>
  <g data-anchor="1180 232 1032"><circle cx="1180" cy="142" r="92" fill="url(#light)"/></g>
  ${repeat(48,()=>line(random()*1710-140,random()*200+42,random()*270+17,random()*4,'#fffaf0',random()*.7))}
  ${birds.map(([x,y,s])=>'<path d="M-18 -6Q-6 -6 0 1Q3 -8 17 -10Q5 -5 0 6Q-6 -2 -18 -6" fill="#396064" transform="translate('+x+' '+y+') scale('+s+') rotate('+(random()*30-14)+')"/>').join('')}
  ${ridge([[0,143],[110,153],[150,145],[300,191],[395,179],[476,201],[531,198],[560,209],[600,217],[674,231],[742,250],[820,252],[901,260],[972,247],[1052,243],[1130,219],[1191,228],[1237,212],[1330,195],[1421,157],[1509,174],[1600,154]],'#d2d7ba')}
  ${ridge([[0,140],[100,166],[244,200],[355,211],[461,232],[520,222],[563,225],[648,243],[733,269],[883,275],[1020,270],[1085,254],[1175,247],[1238,218],[1266,223],[1379,207],[1421,188],[1467,178],[1580,141],[1600,144]],'#a2bfb1')}
  ${ridge([[0,167],[87,170],[227,218],[307,230],[389,216],[460,242],[590,267],[611,278],[1020,282],[1211,266],[1295,250],[1386,241],[1421,220],[1472,225],[1560,194],[1600,196]],'#75a29b')}
  <path d="M0 273H1600V540H0Z" fill="url(#sea)"/>
  <path fill="#fff3cf" d="M0 273L1287 272L1600 273L1287 274Z"/>
  ${repeat(710,()=>{const t=random();return line(random()*1750-150,274+262*t,5+random()*(90+t*136),random()*(2+t*8),random()>.5?'#fff7d8':'#125362',random()*.45+.1)})}
  ${repeat(184,()=>{const t=random();return line(1140+(random()-.5)*(280*t+147),274+t*171,6+random()*73,2.5,'#ffe6ac',random()*.6+.2)})}
  ${path('M1600 211L1512 227L1483 241L1448 245L1411 258L1386 259L1333 274L1271 281L1302 287L1510 290L1600 297Z','#3d7775')}
  <g fill="#3d7775">${repeat(52,()=>{const x=random()*167;return '<use href="#pine" transform="translate('+n(1438+x)+' '+n(255-x*.25)+') scale('+n(.25+random()*.75)+')"/>'})}</g>
  <g data-anchor="246 232 275"><svg x="85" y="14" width="330" height="253" viewBox="0 0 330 253" preserveAspectRatio="xMidYMax meet">
    <path fill="#f7e8c9" d="M82 228L85 185H155V228Z"/><path fill="#ab5842" d="M76 188L91 171H151L162 188Z"/>
    <path fill="#244d52" d="M91 198H102V218H91ZM116 197H126V211H116Z"/>
    <path fill="#fff6d9" d="M131 232L144 75H179L194 232Z"/><path fill="#bdd0bc" d="M131 230L144 75H160L149 226Z"/>
    <path fill="#bc6445" d="M141 118Q162 114 183 118L185 141Q162 138 139 142Z"/>
    <path fill="#284d50" d="M136 76V70H187V76L179 81H144ZM149 100V90H154V100ZM146 166V154H152V166ZM171 213V191H180V213ZM142 64V42H181V64Z"/>
    <path fill="#ffd085" d="M147 62V45H155V62ZM158 62V45H166V62ZM169 62V45H176V62Z"/>
    <path fill="#994936" d="M136 43L161 27L187 43Z"/><path stroke="#263e41" stroke-width="2" d="M161 32V16M136 43H186M135 71V61H187V71M145 71V61M178 71V61"/>
  </svg></g>
  <path d="M0 180L104 202L152 199L192 216L280 222L316 234L347 236L402 270L451 281L489 297L529 298L566 308L515 313L302 312L225 328L0 329Z" fill="#275f60"/>
  <g fill="#275f60">${repeat(60,()=>{const x=random()*189;return '<use href="#pine" transform="translate('+n(x)+' '+n(191+x*.20)+') scale('+n((190-x)/160+random()*.8)+')"/>'})}</g>
  <path fill="#19494e" d="M0 215L33 225L68 219L112 233L168 234L212 247L280 246L336 272L323 272L380 296L424 312L326 320L243 317L200 328L0 338Z"/>
  ${repeat(40,()=>line(random()*512-46,304+random()*45,random()*94,3,'#fcf7d6',.67))}
  <g data-anchor="818 321 703"><svg x="760" y="164" width="116" height="158" viewBox="0 0 116 158" preserveAspectRatio="xMidYMax meet">
    <path d="M16 145Q53 148 98 142L88 152L32 153Z" fill="#143f45"/><path fill="#fffae4" d="M53 137L55 47L18 139ZM60 50L60 138L99 136Q75 119 60 50"/><path stroke="#3c5152" stroke-width="1.6" d="M57 147V39"/><path fill="#c56841" d="M56 39V46L37 42Z"/>
  </svg></g>
  <g data-anchor="1186 435 1005"><svg x="968" y="253" width="437" height="202" viewBox="0 0 420 202" preserveAspectRatio="xMidYMax meet">
    <path fill="url(#tail)" d="M178 180C184 155 187 132 160 117C104 85 57 109 10 32C54 55 109 31 150 45C179 52 199 85 207 74C264 0 316 56 404 4C380 54 344 78 303 92C273 103 237 105 237 133Q238 155 256 180Z"/>
    <path fill="#33706e" d="M17 38C86 69 118 28 183 75C142 53 98 92 17 38M224 64C275 14 332 53 395 12C351 60 294 32 224 64"/>
    <path fill="#79a89a" d="M14 35Q55 68 93 59Q53 70 14 35M223 66Q268 28 296 39Q270 33 223 66"/>
    ${repeat(54,i=>{const x=i<27?57+i*4:((i-27)*4+259);const y=i<27?80+(x-57)*.34:67+(365-x)*.35;return '<path d="M'+x+' '+n(y)+'q-1 7 2 '+n(8+random()*48)+'" fill="none" stroke="#fffbe3" stroke-width="'+n(random()*1.3)+'" opacity=".61"/>'})}
    ${repeat(130,()=>'<circle cx="'+n(13+random()*394)+'" cy="'+n(142+random()*40)+'" r="'+n(random()*1.8)+'" fill="#fffde9" opacity=".83"/>')}
    ${repeat(64,()=>line(30+random()*266,174+random()*20,30+random()*99,random()*7,'#fffbe6',.79))}
  </svg></g>
  ${repeat(80,()=>line(random()*1660-90,454+random()*87,27+random()*201,random()*10,'#072e3e',.42))}
  </svg>`
}
