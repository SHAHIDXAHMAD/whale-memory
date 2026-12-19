// Snowball English（Porter2）的零依赖实现。
// 按公开算法说明编写；后缀表在模块级共享。输入必须是已经折叠的小写 ASCII 词。
// 不规则动词是本项目另外整理的等价词表，不属于 Porter2 的参考输出。

const SPECIAL_R1 = [['gener', 5], ['commun', 6], ['arsen', 5]]
// Snowball 现行算法的特殊 R2 起点，避免把词根本身当作后缀削掉。
const SPECIAL_R2 = [['emerg', 6], ['inter', 7], ['later', 6], ['organ', 6], ['univers', 8]]
const EXCEPTIONAL_STEMS = new Map(Object.entries({
  skis: 'ski', skies: 'sky', dying: 'die', lying: 'lie', tying: 'tie', hying: 'hie', vying: 'vie',
  paste: 'paste', pasted: 'paste', pasting: 'paste',
  idly: 'idl', gently: 'gentl', ugly: 'ugli', early: 'earli', only: 'onli',
  singly: 'singl', sky: 'sky', news: 'news', howe: 'howe', atlas: 'atlas',
  cosmos: 'cosmos', bias: 'bias', andes: 'andes'
}))
const INVARIANT_AFTER_1A = new Set(['inning', 'outing', 'canning', 'herring', 'earring', 'proceed', 'exceed', 'succeed', 'evening'])

const STEP_1B = ['ingly', 'edly', 'ing', 'ed']
const STEP_2 = [
  ['ization', 'ize'], ['ational', 'ate'], ['fulness', 'ful'], ['ousness', 'ous'],
  ['iveness', 'ive'], ['tional', 'tion'], ['biliti', 'ble'], ['lessli', 'less'],
  ['entli', 'ent'], ['ation', 'ate'], ['alism', 'al'], ['aliti', 'al'],
  ['ousli', 'ous'], ['iviti', 'ive'], ['fulli', 'ful'], ['enci', 'ence'],
  ['anci', 'ance'], ['abli', 'able'], ['izer', 'ize'], ['ator', 'ate'],
  ['alli', 'al'], ['bli', 'ble'], ['ogist', 'og'], ['ogi', 'og'], ['li', '']
]
const STEP_3 = [
  ['ational', 'ate'], ['tional', 'tion'], ['alize', 'al'], ['icate', 'ic'],
  ['iciti', 'ic'], ['ical', 'ic'], ['ful', ''], ['ness', ''], ['ative', '']
]
const STEP_4 = ['ement', 'ance', 'ence', 'able', 'ible', 'ment', 'ant', 'ent', 'ism', 'ate', 'iti', 'ous', 'ive', 'ize', 'al', 'er', 'ic', 'ion']

function isVowelCode(code) {
  return code === 97 || code === 101 || code === 105 || code === 111 || code === 117 || code === 121
}

function isVowel(word, index) {
  return isVowelCode(word.charCodeAt(index))
}

function regionAfter(word, offset) {
  for (let i = Math.max(0, offset); i + 1 < word.length; i++) {
    if (isVowel(word, i) && !isVowel(word, i + 1)) return i + 2
  }
  return word.length
}

function hasVowel(word, start = 0, end = word.length) {
  for (let i = start; i < end; i++) if (isVowel(word, i)) return true
  return false
}

function shortSyllable(word) {
  if (word.length === 2) return isVowel(word, 0) && !isVowel(word, 1)
  if (word.length < 3) return false
  const end = word.length - 1
  const last = word.charCodeAt(end)
  return !isVowel(word, end - 2) && isVowel(word, end - 1) && !isVowelCode(last) && last !== 119 && last !== 120 && last !== 89
}

function doubleEnding(word) {
  const last = word.charCodeAt(word.length - 1)
  return last === word.charCodeAt(word.length - 2) && (last === 98 || last === 100 || last === 102 || last === 103 || last === 109 || last === 110 || last === 112 || last === 114 || last === 116)
}

function markY(word) {
  let chars = null
  for (let i = 0; i < word.length; i++) {
    if (word.charCodeAt(i) !== 121) continue
    const previous = word.charCodeAt(i - 1)
    if (i !== 0 && previous !== 97 && previous !== 101 && previous !== 105 && previous !== 111 && previous !== 117) continue
    if (!chars) chars = word.split('')
    chars[i] = 'Y'
  }
  return chars ? chars.join('') : word
}

function restoreY(word) {
  return word.includes('Y') ? word.replaceAll('Y', 'y') : word
}

function applyStep2(word, r1) {
  for (const [suffix, replacement] of STEP_2) {
    if (!word.endsWith(suffix)) continue
    const start = word.length - suffix.length
    if (start < r1) return word
    if ((suffix === 'ogi' || suffix === 'ogist') && word[start - 1] !== 'l') return word
    if (suffix === 'li' && !'cdeghkmnrt'.includes(word[start - 1] || '')) return word
    return word.slice(0, start) + replacement
  }
  return word
}

function applyStep3(word, r1, r2) {
  for (const [suffix, replacement] of STEP_3) {
    if (!word.endsWith(suffix)) continue
    const start = word.length - suffix.length
    if (start < (suffix === 'ative' ? r2 : r1)) return word
    return word.slice(0, start) + replacement
  }
  return word
}

/** 返回 Porter2 词干，不套用下面的不规则动词表。 */
export function porter2(input) {
  let word = String(input ?? '')
  if (word.length < 3) return word
  if (word.charCodeAt(0) === 39) word = word.slice(1)
  if (EXCEPTIONAL_STEMS.has(word)) return EXCEPTIONAL_STEMS.get(word)

  word = markY(word)
  let r1
  const special = SPECIAL_R1.find(([prefix]) => word.startsWith(prefix))
  r1 = special ? special[1] : regionAfter(word, 0)
  const specialR2 = SPECIAL_R2.find(([prefix]) => word.startsWith(prefix))
  const r2 = specialR2 ? specialR2[1] : regionAfter(word, r1)

  if (word.endsWith("'s'")) word = word.slice(0, -3)
  else if (word.endsWith("'s")) word = word.slice(0, -2)
  else if (word.endsWith("'")) word = word.slice(0, -1)
  if (INVARIANT_AFTER_1A.has(word)) return restoreY(word)

  if (word.endsWith('sses')) word = word.slice(0, -2)
  else if (word.endsWith('ied') || word.endsWith('ies')) {
    word = word.slice(0, -3) + (word.length > 4 ? 'i' : 'ie')
  } else if (word.endsWith('s') && !word.endsWith('us') && !word.endsWith('ss')) {
    if (hasVowel(word, 0, word.length - 2)) word = word.slice(0, -1)
  }
  if (INVARIANT_AFTER_1A.has(word)) return restoreY(word)

  if (word.endsWith('eedly')) {
    if (word.length - 5 >= r1) word = word.slice(0, -3)
  } else if (word.endsWith('eed')) {
    if (word.length - 3 >= r1) word = word.slice(0, -1)
  } else {
    let suffix = ''
    for (const candidate of STEP_1B) {
      if (word.endsWith(candidate) && hasVowel(word, 0, word.length - candidate.length)) {
        suffix = candidate
        break
      }
    }
    if (suffix) {
      word = word.slice(0, -suffix.length)
      if (word.endsWith('at') || word.endsWith('bl') || word.endsWith('iz')) word += 'e'
      else if (word.length > 3 && doubleEnding(word)) word = word.slice(0, -1)
      // R1 的位置在删除后缀之后判断。filing/file、hoping/hope 都靠这一条。
      else if (word.length === r1 && shortSyllable(word)) word += 'e'
    }
  }

  const last = word.charCodeAt(word.length - 1)
  if (word.length > 2 && (last === 121 || last === 89) && !isVowel(word, word.length - 2)) {
    word = word.slice(0, -1) + 'i'
  }
  word = applyStep3(applyStep2(word, r1), r1, r2)

  let suffix4 = ''
  for (const candidate of STEP_4) {
    if (word.endsWith(candidate)) {
      suffix4 = candidate
      break
    }
  }
  if (suffix4) {
    const start = word.length - suffix4.length
    const before = word.charCodeAt(start - 1)
    if (start >= r2 && (suffix4 !== 'ion' || before === 115 || before === 116)) word = word.slice(0, start)
  }

  if (word.endsWith('e')) {
    const start = word.length - 1
    if (start >= r2 || (start >= r1 && !shortSyllable(word.slice(0, -1)))) word = word.slice(0, -1)
  } else if (word.endsWith('ll') && word.length - 1 >= r2) word = word.slice(0, -1)
  return restoreY(word)
}

// base / past / past participle。斜杠表示多个同义形态。
const IRREGULAR_ROWS = `
arise arose arisen
awake awoke awoken
be was/were been
bear bore borne
beat beat beaten
become became become
befall befell befallen
beget begot begotten
begin began begun
behold beheld beheld
bend bent bent
bereave bereft bereft
beseech besought besought
bet bet bet
bid bade/bid bidden/bid
bind bound bound
bite bit bitten
bleed bled bled
bless blessed/blest blessed/blest
blow blew blown
break broke broken
breed bred bred
bring brought brought
broadcast broadcast broadcast
build built built
burn burned/burnt burned/burnt
burst burst burst
bust busted/bust busted/bust
buy bought bought
cast cast cast
catch caught caught
choose chose chosen
cling clung clung
clothe clothed/clad clothed/clad
come came come
cost cost cost
creep crept crept
cut cut cut
deal dealt dealt
dig dug dug
dive dived/dove dived
do did done
draw drew drawn
dream dreamed/dreamt dreamed/dreamt
drink drank drunk
drive drove driven
dwell dwelt dwelt
eat ate eaten
fall fell fallen
feed fed fed
feel felt felt
fight fought fought
find found found
fit fit fit
flee fled fled
fling flung flung
fly flew flown
forbid forbade forbidden
forecast forecast forecast
foresee foresaw foreseen
forget forgot forgotten
forgive forgave forgiven
forsake forsook forsaken
freeze froze frozen
get got gotten
give gave given
go went gone
grind ground ground
grow grew grown
hang hung hung
have had had
hear heard heard
hide hid hidden
hit hit hit
hold held held
hurt hurt hurt
keep kept kept
kneel knelt knelt
knit knit knit
know knew known
lay laid laid
lead led led
lean leaned/leant leaned/leant
leap leapt leapt
learn learned/learnt learned/learnt
leave left left
lend lent lent
let let let
lie lay lain
light lit lit
lose lost lost
make made made
mean meant meant
meet met met
mislead misled misled
mistake mistook mistaken
misunderstand misunderstood misunderstood
mow mowed mown
overcome overcame overcome
overdo overdid overdone
overtake overtook overtaken
overthrow overthrew overthrown
pay paid paid
prove proved proven
put put put
quit quit quit
read read read
rid rid rid
ride rode ridden
ring rang rung
rise rose risen
run ran run
saw sawed sawn
say said said
see saw seen
seek sought sought
sell sold sold
send sent sent
set set set
sew sewed sewn
shake shook shaken
shave shaved shaven
shear sheared shorn
shed shed shed
shine shone shone
shoe shod shod
shoot shot shot
show showed shown
shrink shrank shrunk
shut shut shut
sing sang sung
sink sank sunk
sit sat sat
sleep slept slept
slide slid slid
sling slung slung
slit slit slit
smell smelt smelt
sow sowed sown
speak spoke spoken
speed sped sped
spell spelt spelt
spend spent spent
spill spilt spilt
spin spun spun
spit spat spat
split split split
spoil spoilt spoilt
spread spread spread
spring sprang sprung
stand stood stood
steal stole stolen
stick stuck stuck
sting stung stung
stink stank stunk
stride strode stridden
strike struck struck
string strung strung
strive strove striven
swear swore sworn
sweep swept swept
swell swelled swollen
swim swam swum
swing swung swung
take took taken
teach taught taught
tear tore torn
tell told told
think thought thought
throw threw thrown
thrust thrust thrust
tread trod trodden
understand understood understood
undertake undertook undertaken
undo undid undone
upset upset upset
wake woke woken
wear wore worn
weave wove woven
wed wed wed
weep wept wept
win won won
wind wound wound
withdraw withdrew withdrawn
withhold withheld withheld
withstand withstood withstood
wring wrung wrung
write wrote written
`.trim().split('\n').map(line => line.split(' '))

const IRREGULAR_KEYS = new Map()
for (const [base, past, participle] of IRREGULAR_ROWS) {
  for (const form of [base, ...past.split('/'), ...participle.split('/')]) {
    if (!IRREGULAR_KEYS.has(form)) IRREGULAR_KEYS.set(form, new Set())
    IRREGULAR_KEYS.get(form).add(base)
  }
}

/** 原词、Porter2 词干和全部不规则词基取并集，不让后写条目覆盖先写条目。 */
export function equivalentKeys(word, cache) {
  const cached = cache?.get(word)
  if (cached) return cached
  const keys = new Set([word, porter2(word)])
  for (const base of IRREGULAR_KEYS.get(word) || []) {
    keys.add(base)
    keys.add(porter2(base))
  }
  cache?.set(word, keys)
  return keys
}

export const IRREGULAR_VERB_COUNT = IRREGULAR_ROWS.length
