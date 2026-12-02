/**
 * The two kinds of text in a GraphQL document that need telling apart: a block string or a string,
 * which stay as they are, and a gap, which is any run of whitespace and `#` comments. The strings
 * come first so a `#` or a space inside one is never read as a comment or a gap. Inside a string
 * every alternative is decided by its first character (and one lookahead), so the engine never has
 * two ways to read the same text and the cost stays linear in the input. An unterminated string is
 * the one case that makes it unwind (once, to give up on that string), and it is no slower per
 * character.
 */
const TOKEN =
  /"""(?:\\"""|\\(?!""")|[^"\\]|"(?!""))*"""|"(?:[^"\\\n\r]|\\.)*"|(?:[ \t\r\n]|#[^\n\r]*)+/g;

/**
 * A GraphQL document as it goes on the wire: every gap, comments included, cut to one space. String
 * and block string values are kept byte for byte, so the server reads the same document. A document
 * is posted verbatim on every request and the home feed's alone is 11 kB of indentation and
 * rationale, which belongs in the source and not on a rider's upload.
 */
export function minifyDocument(source: string): string {
  return source.replace(TOKEN, (token) => (token[0] === '"' ? token : " ")).trim();
}

/**
 * Tag for a document literal, so it is minified once, when its module loads, and never per request.
 * Interpolations (a shared fragment, a constant) are joined in before the text is minified.
 */
export function gql(strings: TemplateStringsArray, ...values: unknown[]): string {
  return minifyDocument(strings.reduce((text, part, i) => text + String(values[i - 1]) + part));
}
