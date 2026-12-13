/** Expands DXF special sequences (%%c, %%d, \U+XXXX, control characters). */
export function decodeText(value: string): string {
  return value
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) =>
      String.fromCharCode(parseInt(h, 16)),
    )
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[uUoOkK]/g, '')
    .replace(/%%(\d{3})/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/%%%/g, '%')
    .replace(/\^ /g, '^')
    .replace(/\^[IJM]/g, ' ');
}

/** Removes MTEXT inline formatting and returns the visible lines. */
export function mtextLines(raw: string): string[] {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '{' || c === '}') continue;
    if (c !== '\\') {
      out += c;
      continue;
    }
    const code = raw[++i];
    if (code === 'P' || code === 'X') out += '\n';
    else if (code === '~') out += ' ';
    else if (code === '\\' || code === '{' || code === '}') out += code;
    else if (code === 'U' && raw[i + 1] === '+') out += '\\U';
    else if (code === 'S') {
      const end = raw.indexOf(';', i);
      if (end < 0) break;
      out += raw
        .slice(i + 1, end)
        .replace(/[#^]/, '/')
        .replace(/\/$/, '');
      i = end;
    } else if ('fFHWACcQTp'.includes(code)) {
      const end = raw.indexOf(';', i);
      if (end >= 0) i = end;
    }
    // \L \l \O \o \K \k (under/over-line, strike) have no argument.
  }
  return decodeText(out).split('\n');
}
