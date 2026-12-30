// The xterm 256-colour number of a group as a hex colour, the same mapping as the main page's (without its theme tint: the headset
// has one dark look).
const SYS = [
  '000000',
  '800000',
  '008000',
  '808000',
  '000080',
  '800080',
  '008080',
  'c0c0c0',
  '808080',
  'ff0000',
  '00ff00',
  'ffff00',
  '0000ff',
  'ff00ff',
  '00ffff',
  'ffffff',
];

const CUBE = [0, 95, 135, 175, 215, 255];

export function xterm(n) {
  n = Number(n);
  if (!isFinite(n)) return '#8b93a3';
  if (n < 16) return '#' + SYS[n];
  if (n < 232) {
    n -= 16;
    return (
      '#' +
      [CUBE[Math.floor(n / 36)], CUBE[Math.floor(n / 6) % 6], CUBE[n % 6]]
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('')
    );
  }
  const v = 8 + 10 * (n - 232);
  return '#' + [v, v, v].map((x) => x.toString(16).padStart(2, '0')).join('');
}
