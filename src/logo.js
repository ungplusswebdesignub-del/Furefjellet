// «Hjem i terrasser»: fjellside med tre terrasserte hus, rustrødt hus og kystfuru (tegnet etter public/images/furefjellet-logo-template.png)
const HILL = 'M275 905Q345 895 392 876V890H443V858L437 853L565 742V771H615V740L597 717Q660 662 745 655V905Z';
const HOUSE = 'M478 834V801L504 777L530 801V834Z';
const PINE = 'M682 560L697 597H691L706 630H699L714 666H650L665 630H658L673 597H667ZM679 664H685V672H679Z';

// color: original farger (lys bakgrunn); ellers currentColor med rustrødt hus som varm aksent
export const logoMark = (color = false, cls = 'logo-mark') => `<svg class="${cls}" viewBox="270 555 480 355" aria-hidden="true" focusable="false"><path d="${HILL}" fill="${color ? '#22302a' : 'currentColor'}"/><path d="${HOUSE}" fill="${color ? '#b5653f' : '#c97447'}"/><path d="${PINE}" fill="${color ? '#4e6e4b' : 'currentColor'}"/></svg>`;
export const LOGO_SUB = 'Dalstø · Mjåtveitstø';
