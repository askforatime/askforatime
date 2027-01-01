import { markup, raw } from '../surfaces/html.js';
import { BANNER } from './scenes.js';

/**
 * Draws a letter (letter.js) as an email. Mail clients are not browsers: Gmail drops web fonts
 * and SVG, Outlook on Windows lays out with Word. So the layout is tables with inline styles,
 * everything a reader needs is live text, and the picture only adds Tim. The <style> block holds
 * what a client may ignore: brand fonts, phone sizes and dark mode.
 */
const TIM = {
  page: '#DFF1FF',
  card: '#FFFFFF',
  ink: '#1F2340',
  soft: '#454A6B',
  line: '#1F2340',
  tile: '#FFF6DC',
  strip: '#FF6B5E',
  stripInk: '#1F2340',
  button: '#FFC83D',
  buttonInk: '#1F2340',
  radius: 22,
  border: 3,
  head: "'Baloo 2','Arial Rounded MT Bold','Trebuchet MS',Arial,sans-serif",
  body: "Nunito,'Segoe UI',Helvetica,Arial,sans-serif",
  weight: 800,
};
/** The look of THEME=plain: the unbranded pages' black, white and Georgia. */
const PLAIN = {
  page: '#F4F4F2',
  card: '#FFFFFF',
  ink: '#171717',
  soft: '#5C5C5C',
  line: '#D9D9D6',
  tile: '#FFFFFF',
  strip: '#171717',
  stripInk: '#FFFFFF',
  button: '#171717',
  buttonInk: '#FFFFFF',
  radius: 10,
  border: 1,
  head: "Georgia,'Times New Roman',serif",
  body: "system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif",
  weight: 400,
};

const styles = (look, origin) =>
  (look === TIM
    ? "@font-face{font-family:'Baloo 2';src:url(" +
      origin +
      "/fonts/baloo-2.woff2) format('woff2');font-weight:400 800}" +
      '@font-face{font-family:Nunito;src:url(' +
      origin +
      "/fonts/nunito.woff2) format('woff2');font-weight:200 1000}"
    : '') +
  ':root{color-scheme:light dark;supported-color-schemes:light dark}' +
  'body{margin:0;padding:0;-webkit-text-size-adjust:100%}img{border:0}' +
  '@media (max-width:480px){.pad{padding-left:20px!important;padding-right:20px!important}.outer{padding:12px 8px!important}.title{font-size:24px!important}.time{font-size:18px!important}.button a{display:block!important}.buttons{width:100%!important}}' +
  (look === TIM
    ? '@media (prefers-color-scheme:dark){.page{background:#12152B!important}.card{background:#1F2340!important;border-color:#8E97C4!important}.ink,.ink a{color:#F5F7FF!important}.soft,.soft a{color:#C3C9E6!important}.scene{border-color:#8E97C4!important}.tile{border-color:#8E97C4!important}.day{color:#1F2340!important}.item{border-color:#454A6B!important}.button{border-color:#F5F7FF!important}}'
    : '@media (prefers-color-scheme:dark){.page{background:#111!important}.card{background:#1C1C1C!important;border-color:#3A3A3A!important}.ink,.ink a{color:#F2F2F2!important}.soft,.soft a{color:#B5B5B5!important}.button{background:#F2F2F2!important}.button a{color:#171717!important}}');

/** The HTML version. `origin` serves the banner and the fonts. */
export function letterHtml(letter, { brand, origin }) {
  const look = brand.branded ? TIM : PLAIN,
    { when, action, manage, kind } = letter,
    gone = ['cancelled', 'refunded'].includes(kind);
  const text = (size, line, more = '') =>
    raw(
      'font-family:' + look.body + ';font-size:' + size + 'px;line-height:' + line + 'px;' + more,
    );
  const heading = (size, line, more = '') =>
    raw(
      'font-family:' +
        look.head +
        ';font-weight:' +
        look.weight +
        ';font-size:' +
        size +
        'px;line-height:' +
        line +
        'px;' +
        more,
    );
  const ink = 'color:' + look.ink + ';',
    soft = 'color:' + look.soft + ';',
    struck = gone ? 'text-decoration:line-through;' : '',
    line = look.border + 'px solid ' + look.line,
    inner = look.radius - look.border;
  const table = raw('role="presentation" cellpadding="0" cellspacing="0" border="0"');
  const banner =
    brand.branded &&
    markup`<tr><td class="scene" style="border-bottom:${line};font-size:0;line-height:0;background:#DFF1FF;border-radius:${inner}px ${inner}px 0 0"><picture><source media="(prefers-reduced-motion:reduce)" srcset="${origin}/mail/${kind}.png"><img src="${origin}/mail/${kind}.gif" width="${BANNER.width}" alt="${letter.heading}" style="display:block;width:100%;max-width:${BANNER.width}px;height:auto;border-radius:${inner}px ${inner}px 0 0;${heading(28, 40, ink + 'text-align:center')}"></picture></td></tr>`;
  const title = brand.branded
    ? markup`<p class="soft" style="margin:0;${text(12, 18, soft + 'font-weight:800;letter-spacing:1px;text-transform:uppercase')}">${letter.status}</p><h1 class="ink title" style="margin:2px 0 0;${heading(28, 34, ink)}">${letter.title}</h1>`
    : markup`<p class="soft" style="margin:0;${text(14, 20, soft)}">${letter.owner}</p><h1 class="ink title" style="margin:4px 0 0;${heading(30, 36, ink)}">${letter.heading}</h1><p class="ink" style="margin:8px 0 0;${text(16, 24, ink)}">${letter.title}</p>`;
  const timeSlot = () => {
    const tile = markup`<table ${table} width="76" class="tile" style="width:76px;border:${line};border-radius:14px;border-collapse:separate;background:${look.tile}"><tr><td align="center" bgcolor="${look.strip}" style="background:${look.strip};border-radius:${14 - look.border}px ${14 - look.border}px 0 0;padding:3px 0;${text(12, 16, 'font-weight:800;letter-spacing:1px;text-transform:uppercase;color:' + look.stripInk)}">${when.month}</td></tr><tr><td align="center" bgcolor="${look.tile}" class="day" style="border-radius:0 0 ${14 - look.border}px ${14 - look.border}px;background:${look.tile};padding:6px 0 2px;${heading(34, 38, ink)}">${when.day}</td></tr></table>`;
    return markup`<table ${table} width="100%"><tr><td width="76" valign="middle" style="width:76px">${tile}</td><td valign="middle" style="padding-left:16px"><p class="ink time" style="margin:0;${text(20, 26, ink + 'font-weight:800;' + struck)}">${when.time}</p><p class="ink" style="margin:2px 0 0;${text(16, 22, ink + struck)}">${when.date}</p><p class="soft" style="margin:2px 0 0;${text(14, 20, soft)}">${when.zone} · ${when.minutes}</p></td></tr></table>`;
  };
  const slot = when
    ? timeSlot()
    : markup`<table ${table} width="100%">${letter.items.map(
        (item) =>
          markup`<tr><td class="item" style="border-top:${raw('2px solid ' + look.page)};padding:14px 0"><p class="ink" style="margin:0;overflow-wrap:anywhere;${text(18, 24, ink + 'font-weight:800;')}">${item.name}</p><p class="soft" style="margin:2px 0 0;${text(14, 20, soft)}">${item.detail}</p><p class="ink" style="margin:6px 0 0;${text(16, 23, ink)}">${item.fix}</p></td></tr>`,
      )}</table>`;
  const button = markup`<table ${table} class="buttons"><tr><td class="button" align="center" bgcolor="${look.button}" style="background:${look.button};border:${look.border}px solid ${look === TIM ? look.line : look.button};${raw(look === TIM ? 'border-bottom-width:7px;' : '')}border-radius:14px"><a href="${action.href}" style="display:inline-block;padding:12px 28px;${text(17, 24, 'font-weight:800;text-decoration:none;color:' + look.buttonInk)}">${action.label}</a></td></tr></table>`;
  const change =
    manage &&
    markup` <a href="${manage.href}" style="font-weight:700;color:inherit;text-decoration:underline">${manage.label}</a>`;
  const note =
    (letter.note || manage) &&
    markup`<p class="soft" style="margin:22px 0 0;${text(15, 22, soft)}">${letter.note}${change}</p>`;
  const privacy =
    brand.privacyUrl &&
    markup`<a href="${brand.privacyUrl}" style="color:inherit;text-decoration:underline">Booking privacy</a>`;
  const join =
    brand.joinUrl &&
    markup`<a href="${brand.joinUrl}" style="color:inherit;text-decoration:underline">Get your own link</a>`;
  const footer = brand.branded
    ? markup`<span class="ink" style="${heading(16, 24, ink)}">ask for a time</span>${(join || privacy) && markup`<br>${join}${join && privacy && ' · '}${privacy}`}`
    : privacy;
  // Some clients fill the preview with whatever comes next, so blank space follows it.
  const preview = markup`<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;mso-hide:all">${letter.preview}${raw('&#847;&zwnj;&nbsp;'.repeat(60))}</div>`;
  return markup`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><title>${letter.subject}</title><style>${raw(styles(look, origin))}</style>${raw('<!--[if mso]><style>*{font-family:Arial,sans-serif!important}</style><![endif]-->')}</head><body class="page" style="margin:0;padding:0;background:${look.page}">${preview}<table ${table} width="100%" class="page" bgcolor="${look.page}" style="background:${look.page}"><tr><td align="center" class="outer" style="padding:28px 12px"><table ${table} width="560" class="card" bgcolor="${look.card}" style="width:100%;max-width:560px;background:${look.card};border:${line};border-radius:${look.radius}px;border-collapse:separate">${banner}<tr><td class="pad" style="padding:26px 30px 30px">${title}<p class="ink" style="margin:12px 0 20px;${text(17, 25, ink)}">${letter.lead}</p>${slot}<div style="height:24px;line-height:24px;font-size:0">&nbsp;</div>${button}${note}</td></tr></table>${footer && markup`<p class="soft" style="margin:18px 0 0;${text(13, 20, soft)}">${footer}</p>`}</td></tr></table></body></html>`
    .text;
}

/** The plain-text version, for clients and readers that prefer it. */
export function letterText(letter, { brand }) {
  const { when, action, manage } = letter;
  return [
    letter.heading,
    letter.lead,
    when
      ? [letter.title, when.date, when.time + ' (' + when.zone + ')', when.minutes].join('\n')
      : letter.items.map((i) => [i.name, i.detail, i.fix].join('\n')).join('\n\n'),
    action.label + ':\n' + action.href,
    [letter.note, manage && manage.label + ':\n' + manage.href].filter(Boolean).join('\n'),
    [
      '-- ',
      brand.branded ? 'ask for a time, for ' + letter.owner : letter.owner,
      brand.branded && brand.joinUrl && 'Get your own link: ' + brand.joinUrl,
      brand.privacyUrl && 'Privacy: ' + brand.privacyUrl,
    ]
      .filter(Boolean)
      .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}
