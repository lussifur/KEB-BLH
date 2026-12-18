/**
 * Shows one page of the Bye-Laws from its plain text.
 *
 * Text format (the admin editor uses the same):
 *   - one line = one paragraph
 *   - two spaces at the start of a line = one step of indent
 *   - a line starting with a marker such as  1]  a]  ii]  b)  keeps the marker in the margin
 *   - **words** are bold
 *   - a line starting with "= " is centred
 *   - an empty line leaves a gap
 */
const MARKER = /^(\d{1,2}\]|(?:[a-z]|[ivx]{1,5})[\])])\s+(.*)$/i;

function parseLine(raw) {
  if (!raw.trim()) return { blank: true };
  if (raw.startsWith('= ')) return { centered: true, text: raw.slice(2) };
  const indent = Math.floor(raw.match(/^ */)[0].length / 2);
  const text = raw.trim();
  const m = MARKER.exec(text);
  return m ? { indent, marker: m[1], text: m[2] } : { indent, text };
}

function Inline({ text }) {
  // Odd pieces of the split are the **bold** parts.
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

export default function ByLawText({ body }) {
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n').map(parseLine);
  return (
    <div className="bylaw-text">
      {lines.map((line, i) => {
        if (line.blank) return <div key={i} className="bylaw-gap" />;
        if (line.centered) return <p key={i} className="bylaw-center"><Inline text={line.text} /></p>;
        const style = { paddingLeft: `${line.indent * 1.6}em` };
        if (line.marker) {
          return (
            <div key={i} className="bylaw-item" style={style}>
              <span className="bylaw-marker">{line.marker}</span>
              <p><Inline text={line.text} /></p>
            </div>
          );
        }
        return <p key={i} className="bylaw-para" style={style}><Inline text={line.text} /></p>;
      })}
    </div>
  );
}
