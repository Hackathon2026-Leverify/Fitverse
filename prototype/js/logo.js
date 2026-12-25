// The FITVERSE logo, traced from brand/fitverse-logo-original.webp in its own pixel coordinates
// and its own green, #97F52F.
const MARK_W = 'M1014 253.5H716Q676 253.5 652 294L539 495L681 330Q698 313 722 313H946Q957 313 967 303Z';
const MARK_G = 'M921 349.5H736Q698 349.5 674 388L590 533L676 492Q683 488 688 480L724 418Q730 407 742 407H854Q866 407 876 397Z';
const E = x => `M${x} 587h-104l-34 109h109l7-26h-79l6-17h61l14-25h-66l6-15h72z`;
// Each letter: [centre x, path, belongs to FIT]
const LETTERS = [
  [345, 'M425 587H335Q305 587 293 616L265 696H302L317 656H392L406 629H324Q330 613 346 613H417Z', 1],
  [441, 'M443 587H475L440 696H407Z', 1], [552, 'M491 587H606L599 613H559L532 696H500L526 613H483Z', 1],
  [694, 'M616 587H648L670 667L737 587H773L682 696H646Z'], [822, E(892)],
  [950, 'M911 587H988Q1030 587 1021 620Q1012 655 981 657L1005 696H970L948 657H920L908 696H878ZM934 613L928 632H976Q988 632 991 620Q993 613 983 613Z'],
  [1086, 'M1154 587H1078Q1046 587 1038 613Q1028 653 1060 653H1102Q1113 653 1110 662Q1108 670 1098 670H1026L1019 696H1098Q1126 696 1135 670Q1146 628 1112 628H1074Q1064 628 1067 620Q1069 613 1079 613H1146Z'], [1211, E(1281)],
];
export const markPaths = (a = '#fff', b = '#97F52F') => `<path d="${MARK_W}" fill="${a}"/><path d="${MARK_G}" fill="${b}"/>`;
export const wordPaths = (a = '#fff', b = '#97F52F') => LETTERS.map(l => `<path d="${l[1]}" fill="${l[2] ? a : b}" fill-rule="evenodd"/>`).join('');
export const wordmark = (a, b) => `<svg class="wm" viewBox="265 586 1017 111" aria-hidden="true">${wordPaths(a, b)}</svg>`;
export const mark = (a, b) => `<svg class="fmark" viewBox="539 252 476 282" aria-hidden="true">${markPaths(a, b)}</svg>`;
// The same letters set around a circle of radius r, for the weight plate.
export const arc = (r, k, a = '#fff', b = '#97F52F') => LETTERS.map(([c, d, f]) => `<g transform="rotate(${((c - 773) * k / r * 180 / Math.PI).toFixed(2)}) translate(0 ${-r}) scale(${k}) translate(${-c} -641)"><path d="${d}" fill="${f ? a : b}" fill-rule="evenodd"/></g>`).join('');
