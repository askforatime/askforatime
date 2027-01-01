import { DAY, dayKey, wallOf } from '../core/schedule.js';
import { link, markup } from './html.js';

/**
 * The slot picker's own parts: a strip of days, the open times of the day picked, and the
 * guest's details once a time is picked. Days and times are radio buttons and CSS shows the
 * right ones, so it works before (and without) its script, which only adds words and scrolling.
 */

const PARTS = [
  { until: 6, name: 'Overnight' },
  { until: 12, name: 'Morning' },
  { until: 17, name: 'Afternoon' },
  { until: 24, name: 'Evening' },
];
const partOf = (time, zone) => {
  const hour = Math.floor((wallOf(time, zone) % DAY) / 3600000);
  return PARTS.find((part) => hour < part.until).name;
};
const formatter = (options) => new Intl.DateTimeFormat('en-US', options);
const at = (zone, options) => formatter({ timeZone: zone, ...options });
/** A day number (days since 1970) in words. */
const day = (key, options) => at('UTC', options).format(key * DAY);
const group = (items, keyOf) => {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
};
const times = (count) => count + (count === 1 ? ' time' : ' times');

/** "Jan 6 – 12", or "Dec 30 – Jan 5" when the days cross a month. */
export function dayRange(first, last) {
  const month = (key) => day(key, { month: 'short' }),
    number = (key) => day(key, { day: 'numeric' });
  if (first === last) return month(first) + ' ' + number(first);
  return (
    month(first) +
    ' ' +
    number(first) +
    ' – ' +
    (month(first) === month(last) ? '' : month(last) + ' ') +
    number(last)
  );
}

/**
 * The days the strip shows: the seven from `from`, the owner's first day of the week listed. A
 * guest far away can see its times fall a day either side, so the strip follows the times.
 */
export function stripDays(from, open) {
  let first = Math.min(from, ...open),
    last = Math.max(from + 6, ...open);
  while (last - first > 6 && !open.includes(last)) last--;
  while (last - first > 6 && !open.includes(first)) first++;
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** "Central Time (Chicago)": a zone as people say it, with its city to tell it from others. */
export function zoneName(zone) {
  if (zone === 'UTC') return 'UTC';
  const name = at(zone, { timeZoneName: 'longGeneric' })
    .formatToParts(0)
    .find((part) => part.type === 'timeZoneName').value;
  return name + ' (' + cityOf(zone) + ')';
}
const cityOf = (zone) => zone.split('/').slice(1).reverse().join(', ').replaceAll('_', ' ') || zone;

/** Every zone by region, the one in use picked. A zone the runtime doesn't list is added. */
function zoneOptions(zone) {
  const zones = [...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC', zone])].sort(),
    regions = group(zones, (z) => (z.includes('/') ? z.split('/')[0] : 'Other'));
  return [...regions].map(
    ([region, members]) =>
      markup`<optgroup label="${region}">${members.map((z) => markup`<option value="${z}"${z === zone && markup` selected`}>${cityOf(z)}</option>`)}</optgroup>`,
  );
}

/** The zone the times are in, and a way to change it that stays out of the way. */
export function zoneLine({ zone, week, managed }) {
  return markup`<details class="zone"><summary>Times are in <strong>${zoneName(zone)}</strong> <span class="change">Change</span></summary><form method="get">${managed && markup`<input type="hidden" name="reschedule" value="1">`}<label>Time zone <select name="zone">${zoneOptions(zone)}</select></label><input type="hidden" name="week" value="${week}"><button class="quiet">Use this time zone</button></form></details>`;
}

/** One time as a button. `data-when` is the whole choice in words, for the script. */
function timeButton(start, { minutes, zone, checked }) {
  const clock = at(zone, { hour: 'numeric', minute: '2-digit' }),
    date = at(zone, { weekday: 'long', month: 'long', day: 'numeric' }),
    range = at(zone, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }),
    short = at(zone, { weekday: 'short', month: 'short', day: 'numeric' });
  return markup`<label class="slot"><input type="radio" name="start" value="${start}" required${checked && markup` checked`} data-when="${date.format(start)}, ${range.formatRange(start, start + minutes * 60000)}" data-short="${short.format(start)} at ${clock.format(start)}"><span>${clock.format(start)}</span></label>`;
}

/** The open times of one day, under its date, split into parts of the day when there are several. */
function dayTimes(key, slots, index, options) {
  const parts = group(slots, (t) => partOf(t, options.zone));
  return markup`<fieldset class="day" id="day-${index}"><legend>${day(key, { weekday: 'long', month: 'long', day: 'numeric' })}</legend>${[...parts].map(([name, members]) => markup`${parts.size > 1 && markup`<p class="part">${name}</p>`}<div class="slots">${members.map((t) => timeButton(t, options))}</div>`)}</fieldset>`;
}

/** The week: its dates between the arrows, then its days. One with no open times can't be picked. */
export function weekStrip({ days, open, pageOf, week, lastWeek }) {
  const arrow = (to, label, sign) =>
    to >= 0 && to <= lastWeek
      ? markup`<a class="arrow" href="${pageOf(to)}" aria-label="${label}">${sign}</a>`
      : markup`<span class="arrow" aria-hidden="true">${sign}</span>`;
  const firstOpen = [...open.keys()][0];
  const cells = days.map((key) => {
    const count = open.get(key)?.length ?? 0,
      label =
        day(key, { weekday: 'long', month: 'long', day: 'numeric' }) +
        ', ' +
        (count ? times(count) : 'no open times');
    return markup`<label class="date"><input type="radio" name="day" value="${key}" aria-label="${label}"${key === firstOpen && markup` checked`}${!count && markup` disabled`}><span><small>${day(key, { weekday: 'short' })}</small>${day(key, { day: 'numeric' })}</span></label>`;
  });
  return markup`<div class="week"><div class="weekbar">${arrow(week - 1, 'Previous week', '‹')}<strong>${dayRange(days[0], days.at(-1))}</strong>${arrow(week + 1, 'Next week', '›')}</div><div class="dates" role="radiogroup" aria-label="Day">${cells}</div></div>`;
}

/**
 * The day panels, and the CSS that shows the picked day's times, and the details once one of the
 * times on show is picked. Without a strip (an invite) every day shows.
 */
export function dayPanels({ strip, open, minutes, zone }) {
  const only = !strip && [...open.values()].flat().length === 1,
    options = { minutes, zone, checked: only };
  // Which panel goes with which day, for this page's days alone.
  const shown = strip
    ? [...open.keys()].map(
        (key, i) =>
          `.picker:has([name=day][value="${key}"]:checked) #day-${i}{display:block}` +
          `.picker:has([name=day][value="${key}"]:checked):has(#day-${i} :checked) .details{display:block}`,
      )
    : ['.picker .day{display:block}.picker:has([name=start]:checked) .details{display:block}'];
  return {
    css: `@supports selector(:has(a)){.picker .day,.picker .details{display:none}${shown.join('')}}`,
    panels: [...open].map(([key, slots], i) => dayTimes(key, slots, i, options)),
  };
}

/**
 * The picker's form: `strip` (or none, for an invite, which shows all its days), the times, and
 * `details`, which stay hidden until a time on show is picked.
 */
export function pickerForm({ path, offer, action, strip, open, minutes, zone, details, button }) {
  const { css, panels } = dayPanels({ strip, open, minutes, zone });
  return {
    css,
    form: markup`<form method="post" action="${path}" class="picker"><input type="hidden" name="offer" value="${offer}"><input type="hidden" name="action" value="${action}">${strip}${panels}<div class="details"><p class="when" aria-live="polite"></p>${details}<button data-verb="${button.verb}">${button.label}</button>${button.note && markup`<p class="fine">${button.note}</p>`}</div></form><script src="/picker.js" defer></script>`,
  };
}

/** The open times by the guest's day. */
export const byDay = (slots, zone) => group(slots, (t) => dayKey(t, zone));

/** A way on when a week has nothing. */
export const nextWeek = (href) => markup`<p>${link(href, 'Look at the next week')}</p>`;

export const pickerStyle =
  '.zone{margin:.5rem 0 1rem}.zone summary{display:block;min-height:44px;box-sizing:border-box;padding:.55rem 0;font-weight:500;list-style:none}.zone summary::-webkit-details-marker{display:none}' +
  '.zone .change{font-weight:700;text-decoration:underline;text-underline-offset:3px}.zone form{margin:0 0 1rem}.zone form label{margin:0}.zone form button{margin-top:.6rem}' +
  '.picker{margin:0}.weekbar{display:flex;align-items:center;justify-content:space-between;text-align:center}' +
  '.arrow{display:grid;place-items:center;box-sizing:border-box;width:44px;height:44px;border:3px solid currentColor;border-radius:14px;font-size:1.5rem;line-height:1;text-decoration:none}span.arrow{opacity:.25}' +
  '.dates{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:.35rem;margin:.75rem 0 1.25rem}' +
  'label.date,label.slot{position:relative;display:block;margin:0;text-align:center;font-weight:800}' +
  '.date input,.slot input{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:pointer}' +
  '.date span,.slot span{display:grid;place-content:center;box-sizing:border-box;border:3px solid #1F2340;border-radius:14px;background:#fff;color:#1F2340}' +
  '.date span{min-height:62px;font-size:1.15rem;line-height:1.2}.date small{font-size:.75rem;font-weight:700}' +
  '.date input:disabled{cursor:default}.date input:disabled+span{border-color:transparent;background:none;color:#5C6180;font-weight:500}' +
  '.slots{display:grid;grid-template-columns:repeat(auto-fill,minmax(6.4rem,1fr));gap:.5rem}.slot span{min-height:48px}' +
  '@media (hover:hover){.date input:enabled:hover+span,.slot input:hover+span{background:#FFF6DC}}' +
  '.date input:checked+span,.slot input:checked+span{background:#FFC83D}' +
  '.slot input:checked+span{box-shadow:0 4px 0 #1F2340}' +
  '.date input:focus-visible+span,.slot input:focus-visible+span{outline:3px solid #FF6B5E;outline-offset:2px}' +
  ".day{min-width:0;margin:0 0 1rem;padding:0;border:0}.day legend{padding:0;font:800 1.25rem/1.3 'Baloo 2',system-ui,sans-serif}.day .slots{margin-top:.5rem}" +
  '.part{margin:.75rem 0 0;font-size:.9rem;font-weight:700;color:#454A6B}' +
  '.details{margin-top:1.5rem;padding-top:1.25rem;border-top:2px dashed #9AA3C7;scroll-margin:1rem}.details .when{margin:0}.details .when:empty{display:none}' +
  '@media (max-width:30rem){.slots{grid-template-columns:repeat(3,minmax(0,1fr))}.dates{gap:.25rem}.date span{border-radius:11px}}';

/**
 * Says the picked time in words above the details and on the button, and brings the details into
 * view after a tap. Arrow keys also pick a radio button, and must not move the page.
 */
export const PICKER_SCRIPT = `const form=document.querySelector('form.picker'),details=form?.querySelector('.details');
const say=()=>{
  const shown=[...form.querySelectorAll('[name=start]:checked')].find((input)=>input.offsetParent);
  if(!shown)return;
  form.querySelector('.when').textContent=shown.dataset.when;
  const button=details.querySelector('button');
  button.textContent=button.dataset.verb+' '+shown.dataset.short;
};
if(form){
  form.addEventListener('change',say);
  form.addEventListener('click',(event)=>{
    if(event.target.name!=='start'||!event.detail)return;
    say();
    const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
    details.scrollIntoView({block:'nearest',behavior:still?'auto':'smooth'});
  });
  addEventListener('pageshow',say);
}
`;
