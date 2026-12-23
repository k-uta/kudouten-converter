# kudouten-converter

Published page: <https://k-uta.github.io/kudouten-converter/>

A tiny, dependency-free web tool for Japanese manuscript text, with two pages:

- **句読点変換・LaTeX整形** converts the Japanese comma (`、`) and period (`。`)
  to full-width comma (`，`) and period (`．`) or back, reformats LaTeX sources
  into one sentence per line with structural indentation or, the other way
  round, removes line breaks and tabs, and highlights every change it made.
- **文章比較** compares two texts and highlights what was deleted and added,
  down to the character.

## Features

- Instant conversion and comparison as you type
- Forward and reverse punctuation conversion
- Optional LaTeX reformatting into one sentence per line — Japanese and English
  — with structural indentation, enabled automatically when LaTeX source is
  pasted
- Optional removal of line breaks, tabs and indentation, with or without
  keeping the blank lines between paragraphs
- Find and replace in the input text, with regular expressions if needed
- Every change highlighted in the result: converted punctuation, inserted line
  breaks, added or removed indentation, replaced tabs, and joined lines
- One-click copy of the result as plain text
- Live character, line, manuscript-page, variant-selector, and byte counts
- Side-by-side or inline comparison of two texts, with options to ignore
  punctuation style or whitespace and to fold unchanged lines
- Switching pages keeps everything you typed on both pages
- Runs entirely in the browser — no text leaves your device
- No build step and no dependencies

## Conversion rules

| Input | Output |
| ----- | ------ |
| `、`  | `，`   |
| `。`  | `．`   |

Reverse conversion swaps the same pairs in the opposite direction.

## LaTeX formatting

Choose `LaTeX整形` under 整形 to rewrite a LaTeX source for readability and
line-by-line diffs. It is selected automatically when the pasted text looks like
LaTeX; choosing an option by hand keeps your choice for the rest of the session.
Plain text without LaTeX markup is simply broken into one sentence per line.

- One sentence per line: a line break is inserted after every `．`/`。`, and
  hard-wrapped lines of the same paragraph are joined back together first
- English sentences break after `.`, `!` or `?` when the next sentence starts
  with a capital letter, a command, math or a Japanese character — with or
  without a space after the period, so `…per control step.At $N=8192$…` is
  split as well. When a space follows, an opening quote or bracket also counts
  as a sentence start
- Abbreviations (`Fig.`, `No.`, `Nos.`, `Eq.`, `Sec.`, `e.g.`, `et al.`, …),
  initials and initialisms (`U. Kawakami`, `U.S.`), decimals (`12.9`), version
  numbers (`1.5.1`), file names (`fig.pdf`), domains (`example.org`) and email
  addresses are left alone, while a unit that ends a sentence (`for at least
  5 s.`) still breaks
- Joining restores the space that a line break represents in Latin text and
  drops it between Japanese characters, matching how LaTeX itself reads the
  source. A line ending in a command such as `\LaTeX` always gets a space, as
  Japanese characters right after it would be read as part of its name
- Blank lines are kept, because a paragraph break in the rendered PDF needs two
  line breaks; runs of blank lines collapse into one
- Quoted lines (`>`) and list items (`- `, `1. `) stay on their own line and
  keep their own indentation
- Trailing whitespace is dropped

LaTeX sources are indented on top of that:

- Bodies of `\begin{...}`/`\end{...}` are indented by four spaces per nesting
  level, `document` excepted
- `\section`, `\subsection`, `\subsubsection`, `\paragraph` and their
  siblings indent everything that follows them, one level per heading level
- Lines that must stay on their own line are only re-indented, never merged:
  comments, lines ending in `%` or `\\`, structural commands such as
  `\label{...}`, and standalone URLs. A hard-wrapped line that happens to hold
  only an inline command (`\texttt{...}`, `\cite{...}`, a custom macro) is
  joined back into the sentence it belongs to
- Math and table environments (`equation`, `align`, `tabular`, `tikzpicture`,
  …) and `\[ ... \]` blocks keep their line structure and are only re-indented
- `verbatim`, `lstlisting` and similar environments are copied through
  untouched

Running the formatter again on its own output changes nothing, so re-pasting a
formatted file is safe.

## Removing line breaks and tabs

Choose `改行・タブを除去` under 整形 for the opposite: the text is put back on one
line, for example to paste a formatted LaTeX paragraph or text copied from a PDF
into a form, an email or a translator.

- Lines are joined with the same spacing rule as in LaTeX formatting: a space
  between Latin words, nothing next to a Japanese character
- Tabs and spaces that indent a line or trail behind it are dropped. A tab in the
  middle of a line separates words, so it becomes a single half-width space;
  other spaces inside a line stay as they are
- A full-width space that indents the start of the text or of a kept paragraph
  stays; those at the start of joined lines are dropped
- `空行は残す` keeps the blank lines between paragraphs and removes only the other
  line breaks
- The line break that ends a LaTeX comment (`%`) is kept, because the text after
  it would become part of the comment, and lines holding only a comment stay on
  their own line. In text without any LaTeX command or math (`\cite`, `\[`,
  `$x$`), a `%` in the middle of a line is an ordinary percent sign
- `verbatim`, `lstlisting` and similar environments are copied through untouched

## Find and replace

The 検索 and 置換 fields above the panels work on the input box. Matches are
highlighted there as you type, and the result follows every replacement.

- 前へ / 次へ, or Shift+Enter / Enter in the 検索 field, move between matches and
  wrap around at the ends. The search starts from the cursor in the input box
- 置換 replaces the selected match and moves to the next one; すべて置換 replaces
  every match. An empty 置換 field deletes the matches
- Ctrl+Z (⌘Z) in the input box undoes a replacement
- Upper and lower case match each other unless 大文字・小文字を区別 is on
- 正規表現 uses JavaScript regular expressions in Unicode mode. `^` and `$` match
  at every line, `\n` matches a line break, and the replacement may use `$1`,
  `$<name>`, `$&`, `$$`, `\n`, `\t` and `\\`. Without it, both fields are taken
  literally
- The search sees the input as typed, before punctuation conversion and
  formatting: to find a comma that will be converted, search for `、`, not `，`

## Diff highlighting

The result pane colours what the tool changed, so a formatted file can be
reviewed before it is pasted back:

| Highlight | Meaning |
| --------- | ------- |
| Amber, underlined character | Punctuation converted (`、` → `，`) |
| Teal block | Line break or indentation inserted, or a tab replaced by a space |
| Teal `↵` | A line break was added at that point |
| Teal dotted bar | Indentation, trailing spaces or extra blank lines were removed there |
| Amber dotted bar | Two lines were joined there |

The status bar counts each kind. The `↵` and dotted markers are drawn with CSS
pseudo-elements, so copying the result — with the copy button or by selecting
the text — yields the plain formatted source without any marker characters.

## Character counts

The count panel describes the text in the input box. Hover over a count for a
short reminder of its rule.

| Count | Rule |
| ----- | ---- |
| 文字数 | Characters as you see them (grapheme clusters), including line breaks and spaces. An emoji sequence such as 👨‍👩‍👧 or a kanji with a variation selector counts as one |
| 改行除く | 文字数 without line breaks |
| 改行・空白除く | 文字数 without line breaks and whitespace (half-width and full-width spaces, tabs, no-break spaces) |
| 行数 | Lines separated by line breaks. A text ending in a line break has one more, empty, line, as in an editor |
| 原稿用紙 | Pages of 400-character manuscript paper (20 × 20). Every line break starts a new row, blank lines take a row, and `、。，．` or a closing bracket that would start a row hangs at the end of the previous one (ぶら下げ). Blank lines at the very end are not counted |
| 異体字 | Kanji followed by a variation selector (IVS or SVS). Emoji presentation selectors such as the one in ❤️ are not counted |
| UTF-8 / UTF-16 | Encoded size; UTF-16 has no byte order mark |
| Shift-JIS | Size in Shift_JIS (Windows-31J), including the NEC and IBM extensions and user-defined characters |
| EUC-JP | Size in EUC-JP; half-width katakana take 2 bytes and JIS X 0212 kanji 3 bytes |
| JIS | Size in ISO-2022-JP, including the 3-byte escape sequences that switch character sets. Half-width katakana are counted as full-width, as ISO-2022-JP cannot carry them |

The legacy encodings follow the browser's own encoders, with two deliberate
differences. Characters that the encoding cannot represent (most emoji, `𠮷`,
variation selectors) count as one byte each, as if replaced by `?`. Symbols
that Shift_JIS maps to different Unicode characters depending on the
conversion table — `〜` and `～`, `−` and `－`, `—` and `―`, `‖` and `∥`, and
`¢ £ ¬` and their full-width forms — count as the same 2-byte character
whichever form was typed, so text typed on a Mac is counted the same as text
typed on Windows.

## Text comparison

Open the 文章比較 tab (or `#compare` in the URL), paste the original text on the
left (変更前) and the revised text on the right (変更後). The result updates as
you type.

- Lines are matched first, so the text around an inserted or deleted line
  stays aligned; inside changed lines the comparison goes down to single
  characters for Japanese and to whole words for English
- Deleted text is red and added text is green. A `↵` marks a line break that was
  removed or added
- 左右に並べる shows the two texts side by side with line numbers; 1列にまとめる
  shows the revised text with deletions struck through in place
- 句読点の違いを無視 treats `、` and `，`, and `。` and `．`, as the same character,
  so a text can be compared with its punctuation-converted version
- 空白の違いを無視 ignores spaces and tabs (line breaks are still compared)
- 一致行を折りたたむ hides unchanged lines, keeping three lines of context around
  every change
- 前の差分 / 次の差分 jump between changes, and ⇄ 入れ替え swaps the two texts
- The status bar shows the number of changes, the deleted and added characters,
  and how much of the two texts matches (一致率)

Very large texts that differ almost everywhere are compared coarsely where
needed so the page stays responsive; the status bar says so when that happens.
Switching between the two tabs keeps the text, options and scroll position of
both pages.

## Usage

Open the published page, paste your text into the left panel, and the converted
text appears on the right with the changes highlighted. Use the copy button to
copy the result to the clipboard as plain text; the panel headers stay pinned to
the top of the viewport while scrolling, so the copy button is always reachable.
To compare two texts, switch to the 文章比較 tab.

## Local development

No build step is required. Open `index.html` directly in a browser, or serve
the folder with any static file server, for example:

```bash
python -m http.server 8000
```

Then visit <http://localhost:8000>.

When you change `styles.css` or a script, also change the `?v=` value on every
`<link>` and `<script>` tag in `index.html` (for example to the current date).
Browsers keep the files of the published page for up to ten minutes, and
without a new URL they would combine the new HTML with the old CSS or script.

## Project structure

```
index.html    Markup and page structure
styles.css    Styling
script.js     Punctuation conversion, LaTeX formatting, line break removal and
              character counts
find.js       Find and replace in the input box
compare.js    Text comparison (diff) page
tabs.js       Switching between the two pages
favicon.svg   Site icon
.nojekyll     Disables Jekyll on GitHub Pages
```

## License

Licensed under the Apache License 2.0. See [LICENSE](LICENSE).
