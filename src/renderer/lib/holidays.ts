// 한국 달력의 공휴일·기념일·절기. 인터넷 없이 계산한다.
// 근거는 「관공서의 공휴일에 관한 규정」. 노동절·제헌절은 2026년부터 공휴일이다.
// 임시공휴일과 선거일은 규칙으로 구할 수 없어서 ONE_OFF 에 직접 적는다. 새로 정해지면 여기에 더한다.
import type { Lang } from '../../shared/locales';
import { addDays, toMin, weekdayOf } from '../../shared/plan';

type Name = readonly [ko: string, en: string];

export interface DayInfo {
  /** 공휴일이면 날짜를 빨갛게 표시한다. */
  holidays: Name[];
  /** 쉬지 않는 기념일, 명절, 절기 */
  observances: Name[];
}

/** 대체공휴일 규칙이 지금과 같아진 뒤의 해만 다룬다. 그 전은 빈칸이 틀린 표시보다 낫다. */
const FIRST_YEAR = 2024;

const ONE_OFF: Readonly<Record<string, Name>> = {
  '2024-04-10': ['국회의원 선거일', 'Election Day'],
  '2024-10-01': ['임시공휴일', 'Temporary holiday'],
  '2025-01-27': ['임시공휴일', 'Temporary holiday'],
  '2025-06-03': ['대통령 선거일', 'Election Day'],
  '2026-06-03': ['지방선거일', 'Election Day'],
  '2028-04-12': ['국회의원 선거일', 'Election Day'],
};

/** 겹치면 대체공휴일이 생기는 조건. weekend: 토·일, sunday: 일요일만, none: 없음. */
type Substitute = 'weekend' | 'sunday' | 'none';

interface Fixed {
  date: string;
  name: Name;
  sub: Substitute;
  /** 이 해부터 공휴일. 그 전에는 기념일로 보여 준다. */
  since?: number;
}

const FIXED: readonly Fixed[] = [
  { date: '01-01', name: ['신정', "New Year's Day"], sub: 'none' },
  {
    date: '03-01',
    name: ['삼일절', 'Independence Movement Day'],
    sub: 'weekend',
  },
  { date: '05-01', name: ['노동절', 'Labor Day'], sub: 'weekend', since: 2026 },
  { date: '05-05', name: ['어린이날', "Children's Day"], sub: 'weekend' },
  { date: '06-06', name: ['현충일', 'Memorial Day'], sub: 'none' },
  {
    date: '07-17',
    name: ['제헌절', 'Constitution Day'],
    sub: 'weekend',
    since: 2026,
  },
  { date: '08-15', name: ['광복절', 'Liberation Day'], sub: 'weekend' },
  {
    date: '10-03',
    name: ['개천절', 'National Foundation Day'],
    sub: 'weekend',
  },
  { date: '10-09', name: ['한글날', 'Hangeul Day'], sub: 'weekend' },
  { date: '12-25', name: ['성탄절', 'Christmas Day'], sub: 'weekend' },
];

const SEOLLAL: Name = ['설날', 'Seollal'];
const CHUSEOK: Name = ['추석', 'Chuseok'];
const SEOLLAL_BREAK: Name = ['설날 연휴', 'Seollal holiday'];
const CHUSEOK_BREAK: Name = ['추석 연휴', 'Chuseok holiday'];
const BUDDHA: Name = ['부처님오신날', "Buddha's Birthday"];

const OBSERVANCES: Readonly<Record<string, Name>> = {
  '04-05': ['식목일', 'Arbor Day'],
  '04-19': ['4·19혁명 기념일', 'April 19 Revolution Day'],
  '05-08': ['어버이날', "Parents' Day"],
  '05-15': ['스승의날', "Teachers' Day"],
  '05-18': ['5·18민주화운동 기념일', 'May 18 Democratization Day'],
  '06-10': ['6·10민주항쟁 기념일', 'June 10 Democracy Day'],
  '06-25': ['6·25전쟁일', 'Korean War Day'],
  '10-01': ['국군의날', 'Armed Forces Day'],
};
/** 음력 월/일 */
const LUNAR_OBSERVANCES: Readonly<Record<string, Name>> = {
  '1/15': ['정월대보름', 'Daeboreum'],
  '5/5': ['단오', 'Dano'],
  '7/7': ['칠석', 'Chilseok'],
};

// ---------- 음력 ----------
const lunarFormat = new Intl.DateTimeFormat('en-u-ca-dangi', {
  timeZone: 'UTC',
  month: 'numeric',
  day: 'numeric',
});

/** "8/15" 꼴의 음력 월/일. 윤달은 "6bis/8" 처럼 나와서 명절과 섞이지 않는다. */
export function lunarOf(day: string): string {
  const parts = lunarFormat.formatToParts(new Date(`${day}T00:00:00Z`));
  const get = (type: string): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${get('month')}/${get('day')}`;
}

// ---------- 24절기 ----------
/** 태양 황경 0도(춘분)부터 15도 간격 */
const TERMS: readonly Name[] = [
  ['춘분', 'Spring equinox'],
  ['청명', 'Cheongmyeong'],
  ['곡우', 'Gogu'],
  ['입하', 'Start of summer'],
  ['소만', 'Soman'],
  ['망종', 'Mangjong'],
  ['하지', 'Summer solstice'],
  ['소서', 'Soseo'],
  ['대서', 'Daeseo'],
  ['입추', 'Start of autumn'],
  ['처서', 'Cheoseo'],
  ['백로', 'Baengno'],
  ['추분', 'Autumn equinox'],
  ['한로', 'Hallo'],
  ['상강', 'Sanggang'],
  ['입동', 'Start of winter'],
  ['소설', 'Soseol'],
  ['대설', 'Daeseol'],
  ['동지', 'Winter solstice'],
  ['소한', 'Sohan'],
  ['대한', 'Daehan'],
  ['입춘', 'Start of spring'],
  ['우수', 'Usu'],
  ['경칩', 'Gyeongchip'],
];
const SUMMER_SOLSTICE = 6;
const AUTUMN_START = 9;
const WINTER_SOLSTICE = 18;

/** 한국 시각으로 그날 0시의 율리우스일 */
const julian = (day: string): number => toMin(day) / 1440 + 2440587.5 - 9 / 24;

/** 태양의 겉보기 황경(도). Meeus, Astronomical Algorithms 25장의 간이식 (오차 약 0.01도, 시간으로 15분). */
export function sunLongitude(jd: number): number {
  const rad = Math.PI / 180;
  // 지구 자전 기준 시각을 역학시로 맞춘다 (약 70초).
  const t = (jd + 70 / 86400 - 2451545) / 36525;
  const m = (357.52911 + 35999.05029 * t - 0.0001537 * t * t) * rad;
  const center =
    (1.914602 - 0.004817 * t - 0.000014 * t * t) * Math.sin(m) +
    (0.019993 - 0.000101 * t) * Math.sin(2 * m) +
    0.000289 * Math.sin(3 * m);
  const omega = (125.04 - 1934.136 * t) * rad;
  const lon =
    280.46646 +
    36000.76983 * t +
    0.0003032 * t * t +
    center -
    0.00569 -
    0.00478 * Math.sin(omega);
  return ((lon % 360) + 360) % 360;
}

/** 그날(한국 시각) 드는 절기의 번호. 없으면 null. */
function termOf(day: string): number | null {
  const from = Math.floor(sunLongitude(julian(day)) / 15);
  const to = Math.floor(sunLongitude(julian(day) + 1) / 15);
  return from === to ? null : to;
}

/** 일진의 천간이 경(庚)인 날. 복날은 이 날로 정한다. */
const isGyeong = (day: string): boolean =>
  (toMin(day) / 1440 + 2440588 + 9) % 10 === 6;

function nthGyeong(from: string, n: number): string {
  let d = from;
  for (let left = n; ; d = addDays(d, 1))
    if (isGyeong(d) && --left === 0) return d;
}

// ---------- 한 해치 ----------
function buildYear(year: number): Map<string, DayInfo> {
  const map = new Map<string, DayInfo>();
  const at = (day: string): DayInfo => {
    const info = map.get(day) ?? { holidays: [], observances: [] };
    map.set(day, info);
    return info;
  };
  const triggers: { day: string; name: Name; sub: Substitute }[] = [];
  const holiday = (day: string, name: Name, sub: Substitute): void => {
    at(day).holidays.push(name);
    if (sub !== 'none') triggers.push({ day, name, sub });
  };

  const terms = new Map<number, string>();
  for (let d = `${year}-01-01`; d.startsWith(`${year}`); d = addDays(d, 1)) {
    const lunar = lunarOf(d);
    if (lunar === '1/1') {
      holiday(addDays(d, -1), SEOLLAL_BREAK, 'sunday');
      holiday(d, SEOLLAL, 'sunday');
      holiday(addDays(d, 1), SEOLLAL_BREAK, 'sunday');
    } else if (lunar === '4/8') holiday(d, BUDDHA, 'weekend');
    else if (lunar === '8/15') {
      holiday(addDays(d, -1), CHUSEOK_BREAK, 'sunday');
      holiday(d, CHUSEOK, 'sunday');
      holiday(addDays(d, 1), CHUSEOK_BREAK, 'sunday');
    }
    const special = OBSERVANCES[d.slice(5)];
    if (special) at(d).observances.push(special);
    const feast = LUNAR_OBSERVANCES[lunar];
    if (feast) at(d).observances.push(feast);
    const term = termOf(d);
    const termName = term === null ? undefined : TERMS[term];
    if (term !== null && termName) {
      terms.set(term, d);
      at(d).observances.push(termName);
    }
  }
  for (const f of FIXED) {
    const day = `${year}-${f.date}`;
    if (year >= (f.since ?? 0)) holiday(day, f.name, f.sub);
    else at(day).observances.unshift(f.name);
  }
  for (const [day, name] of Object.entries(ONE_OFF))
    if (day.startsWith(`${year}`)) holiday(day, name, 'none');

  // 대체공휴일: 주말과 겹치거나 평일에 다른 공휴일과 겹치면, 그다음 첫 번째 평일.
  const isOff = (d: string): boolean =>
    weekdayOf(d) >= 5 || (map.get(d)?.holidays.length ?? 0) > 0;
  const overlapped = new Set<string>();
  const subs = triggers.filter(({ day, sub }) => {
    const w = weekdayOf(day);
    if (w === 6) return true;
    if (w === 5) return sub === 'weekend';
    // 두 공휴일이 한 평일에 겹치면 하루만 더 쉰다.
    if ((map.get(day)?.holidays.length ?? 0) < 2 || overlapped.has(day))
      return false;
    overlapped.add(day);
    return true;
  });
  for (const { day, name } of subs.sort((a, b) => a.day.localeCompare(b.day))) {
    let d = addDays(day, 1);
    while (isOff(d)) d = addDays(d, 1);
    const [ko, en] =
      name === SEOLLAL_BREAK
        ? SEOLLAL
        : name === CHUSEOK_BREAK
          ? CHUSEOK
          : name;
    at(d).holidays.push([`대체공휴일(${ko})`, `Substitute holiday (${en})`]);
  }

  const summer = terms.get(SUMMER_SOLSTICE);
  const autumn = terms.get(AUTUMN_START);
  if (summer && autumn) {
    at(nthGyeong(summer, 3)).observances.push(['초복', 'Chobok']);
    at(nthGyeong(summer, 4)).observances.push(['중복', 'Jungbok']);
    at(nthGyeong(autumn, 1)).observances.push(['말복', 'Malbok']);
  }
  // 한식은 지난 동지로부터 105일째
  for (let d = `${year - 1}-12-20`; d < `${year}-01-01`; d = addDays(d, 1))
    if (termOf(d) === WINTER_SOLSTICE)
      at(addDays(d, 105)).observances.push(['한식', 'Hansik']);
  return map;
}

const years = new Map<number, Map<string, DayInfo>>();

export function dayInfo(day: string): DayInfo | undefined {
  const year = Number(day.slice(0, 4));
  if (year < FIRST_YEAR || year > 2100) return undefined;
  let map = years.get(year);
  if (!map) {
    map = buildYear(year);
    years.set(year, map);
  }
  return map.get(day);
}

export interface DayLabel {
  holiday: boolean;
  /** 칸에 보일 이름 하나. 공휴일이 먼저다. */
  text: string;
  /** 겹친 이름까지 모두 */
  title: string;
}

export function dayLabel(
  day: string,
  lang: Lang,
  show: { holidays: boolean; observances: boolean },
): DayLabel | null {
  const info = dayInfo(day);
  if (!info) return null;
  const holidays = show.holidays ? info.holidays : [];
  const names = [
    ...holidays,
    ...(show.observances ? info.observances : []),
  ].map(([ko, en]) => (lang === 'ko' ? ko : en));
  const text = names[0];
  return text === undefined
    ? null
    : { holiday: holidays.length > 0, text, title: names.join(', ') };
}
