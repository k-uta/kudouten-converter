const sourceText = document.querySelector("#sourceText");
const convertedText = document.querySelector("#convertedText");
const copyButton = document.querySelector("#copyButton");
const clearButton = document.querySelector("#clearButton");
const directionInputs = document.querySelectorAll("[name='conversionDirection']");
const formatInputs = document.querySelectorAll("[name='formatMode']");
const latexFormat = document.querySelector("#latexFormat");
const keepBlankLines = document.querySelector("#keepBlankLines");
const charCount = document.querySelector("#charCount");
const noLineBreakCount = document.querySelector("#noLineBreakCount");
const noWhitespaceCount = document.querySelector("#noWhitespaceCount");
const lineCount = document.querySelector("#lineCount");
const manuscriptCount = document.querySelector("#manuscriptCount");
const variantCount = document.querySelector("#variantCount");
const utf8Bytes = document.querySelector("#utf8Bytes");
const utf16Bytes = document.querySelector("#utf16Bytes");
const shiftJisBytes = document.querySelector("#shiftJisBytes");
const eucJpBytes = document.querySelector("#eucJpBytes");
const jisBytes = document.querySelector("#jisBytes");
const replacementCount = document.querySelector("#replacementCount");
const copyStatus = document.querySelector("#copyStatus");
const diffLegend = document.querySelector("#diffLegend");
const punctLegend = document.querySelector("#punctLegend");
const spaceLegend = document.querySelector("#spaceLegend");
const spaceLegendLabel = document.querySelector("#spaceLegendLabel");
const joinLegend = document.querySelector("#joinLegend");
const punctDiffCount = document.querySelector("#punctDiffCount");
const spaceDiffCount = document.querySelector("#spaceDiffCount");
const joinDiffCount = document.querySelector("#joinDiffCount");

const conversions = {
  forward: {
    label: "変換",
    rules: [
      ["、", "，"],
      ["。", "．"],
    ],
    pattern: /[、。]/g,
  },
  reverse: {
    label: "逆変換",
    rules: [
      ["，", "、"],
      ["．", "。"],
    ],
    pattern: /[，．]/g,
  },
};

// spaceLabel は，空白だけが変わった箇所の凡例に出す名前
const formatModes = {
  none: {
    label: "",
    spaceLabel: "改行・字下げ",
    format: (text) => text,
  },
  latex: {
    label: " / LaTeX整形",
    spaceLabel: "改行・字下げ",
    format: (text) => formatLatexSource(text),
  },
  unwrap: {
    label: " / 改行・タブを除去",
    spaceLabel: "タブ・空白",
    format: (text) => removeLineBreaks(text, keepBlankLines.checked),
  },
};

const textEncoder = new TextEncoder();
const graphemeSegmenter =
  typeof Intl !== "undefined" && Intl.Segmenter
    ? new Intl.Segmenter("ja", { granularity: "grapheme" })
    : null;
let legacyByteMaps = null;
let triedLegacyByteMaps = false;
// ユーザーが整形の種類を自分で選んだら貼り付け時の自動判定は行わない
let formatChosenByUser = false;
let statusNotice = "";
// 出力はpreへ描画するため，コピー用のプレーンテキストを別に保持する
let convertedValue = "";

const formatNumber = (number) => number.toLocaleString("ja-JP");

const countMatches = (text, pattern) => (text.match(pattern) || []).length;
const isAsciiOnly = (text) => /^[\x00-\x7f]*$/.test(text);
const japaneseSentenceEnders = "。．";
const asciiSentenceEnders = ".!?";
// 終止符に続けて文末に含めてよい閉じ記号
const japaneseSentenceClosers = "」』）】〕〉》])";
const asciiSentenceClosers = "」』）】〕〉》])\"'”’}";
// 英文で文頭になり得る文字（小文字・数字で始まるなら文の途中とみなす）
const asciiSentenceStarters = "\\$`([{\"'“‘";
// ピリオドの後に空白がない場合は，誤検出を避けるためコマンドと数式だけを文頭とみなす
const asciiTightSentenceStarters = "\\$";
// 大文字のイニシャルや頭字語（K. Sawada / U.S. など）はピリオドで終わっても文末ではない
const asciiInitialismPattern = /^(?:[A-Z]\.)*[A-Z]$/;
// ピリオドで終わるが文末ではない略語（小文字化して比較する）
const asciiAbbreviations = new Set([
  "al",
  "alg",
  "app",
  "approx",
  "cf",
  "ch",
  "chap",
  "def",
  "dept",
  "dr",
  "e.g",
  "eq",
  "eqs",
  "est",
  "etc",
  "fig",
  "figs",
  "i.e",
  "inc",
  "jr",
  "lem",
  "ltd",
  "max",
  "min",
  "mr",
  "mrs",
  "ms",
  "no",
  "nos",
  "p",
  "ph.d",
  "pp",
  "prof",
  "prop",
  "ref",
  "refs",
  "resp",
  "sec",
  "secs",
  "sr",
  "st",
  "tab",
  "tabs",
  "thm",
  "univ",
  "vol",
  "vs",
  "w.r.t",
]);
const cjkCharacterPattern =
  /[\u3000-\u303f\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;

const getDirection = () => {
  const checkedDirection = document.querySelector(
    "[name='conversionDirection']:checked",
  );

  return checkedDirection ? checkedDirection.value : "forward";
};

const getFormatMode = () => {
  const checkedFormat = document.querySelector("[name='formatMode']:checked");

  return checkedFormat ? checkedFormat.value : "none";
};

const convertKutenTouten = (text, direction) =>
  conversions[direction].rules.reduce(
    (converted, [from, to]) => converted.split(from).join(to),
    text,
  );

// \LaTeX のような命令や「\ 」で終わる行．続く和文字も命令の名前として読まれるため，空白を挟まずにはつなげられない
const trailingCommandPattern = /(?:^|[^\\])(?:\\\\)*\\[a-zA-Z@]*$/;

// 行末の改行はLaTeXでは空白になるが，和文文字に挟まれた改行は消える．連結もその規則に合わせる
const shouldInsertJoinSpace = (previous, next) =>
  trailingCommandPattern.test(previous) ||
  (!cjkCharacterPattern.test(previous.slice(-1)) &&
    !cjkCharacterPattern.test(next[0]));

const joinWrappedLines = (previous, next) => {
  const trimmedPrevious = previous.replace(/[ \t]+$/, "");
  const trimmedNext = next.replace(/^[ \t]+/, "");

  if (!trimmedPrevious) {
    return trimmedNext;
  }

  if (!trimmedNext) {
    return trimmedPrevious;
  }

  return `${trimmedPrevious}${
    shouldInsertJoinSpace(trimmedPrevious, trimmedNext) ? " " : ""
  }${trimmedNext}`;
};

// ピリオド直前の語（イニシャルや略語の判定に使う）
const readWordBeforePeriod = (text, index) => {
  let start = index;

  while (start > 0 && /[A-Za-z.]/.test(text[start - 1])) {
    start -= 1;
  }

  return text.slice(start, index);
};

// 小数点・ファイル名・略語・イニシャルを文末と誤判定しないための判定
const endsAsciiSentence = (text, index) => {
  if (text[index] !== ".") {
    return true;
  }

  const word = readWordBeforePeriod(text, index);

  return (
    !asciiInitialismPattern.test(word) &&
    !asciiAbbreviations.has(word.toLowerCase())
  );
};

// 文頭らしさの判定．空白なしで続く場合は大文字・コマンド・数式・和文字だけを認める
const startsAsciiSentence = (char, spaced) => {
  if (char === undefined) {
    return false;
  }

  const starters = spaced ? asciiSentenceStarters : asciiTightSentenceStarters;

  return (
    /[A-Z]/.test(char) ||
    cjkCharacterPattern.test(char) ||
    starters.includes(char)
  );
};

// 和文は句点の直後で必ず改行し，英文はピリオドの後に文頭らしい文字が続く場合だけ改行する
const addSentenceLineBreaks = (text) => {
  let result = "";
  let index = 0;

  while (index < text.length) {
    const char = text[index];
    const ascii = asciiSentenceEnders.includes(char);

    if (!ascii && !japaneseSentenceEnders.includes(char)) {
      result += char;
      index += 1;
      continue;
    }

    const closers = ascii ? asciiSentenceClosers : japaneseSentenceClosers;
    let sentenceEnd = index + 1;

    while (sentenceEnd < text.length && closers.includes(text[sentenceEnd])) {
      sentenceEnd += 1;
    }

    let nextStart = sentenceEnd;

    while (
      nextStart < text.length &&
      (text[nextStart] === " " || text[nextStart] === "\t")
    ) {
      nextStart += 1;
    }

    const nextChar = text[nextStart];
    const breaksLine = ascii
      ? startsAsciiSentence(nextChar, nextStart > sentenceEnd) &&
        endsAsciiSentence(text, index)
      : nextChar !== undefined && nextChar !== "\n";

    result += text.slice(index, sentenceEnd);

    if (breaksLine) {
      result += "\n";
      index = nextStart;
      continue;
    }

    index = sentenceEnd;
  }

  return result;
};

const INDENT_UNIT = "    ";
const latexSectionRanks = new Map([
  ["part", 0],
  ["chapter", 1],
  ["section", 2],
  ["subsection", 3],
  ["subsubsection", 4],
  ["paragraph", 5],
  ["subparagraph", 6],
]);
// インデントを深くしない環境
const latexTransparentEnvironments = new Set(["document"]);
// 中身を一切書き換えない環境
const latexVerbatimEnvironments = new Set([
  "verbatim",
  "Verbatim",
  "lstlisting",
  "minted",
  "alltt",
  "comment",
  "semiverbatim",
  "filecontents",
]);
// 行の並びは保ったままインデントだけ整える環境
const latexLiteralEnvironments = new Set([
  "equation",
  "eqnarray",
  "align",
  "alignat",
  "flalign",
  "gather",
  "multline",
  "split",
  "aligned",
  "alignedat",
  "gathered",
  "cases",
  "dcases",
  "array",
  "matrix",
  "pmatrix",
  "bmatrix",
  "Bmatrix",
  "vmatrix",
  "Vmatrix",
  "smallmatrix",
  "displaymath",
  "math",
  "tabular",
  "tabularx",
  "tabu",
  "longtable",
  "supertabular",
  "tikzpicture",
  "pgfpicture",
]);
const latexEnvironmentPattern = /\\(begin|end)\s*\{\s*([^}]*?)\s*\}/g;
const latexSectionPattern =
  /^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*(?=[[{])/;
const latexItemPattern = /^\\item\b/;
const latexHardBreakPattern = /\\\\\*?(?:\s*\[[^\]]*\])?\s*$/;
const latexStandaloneUrlPattern = /^(?:https?|ftp):\/\/\S+$/;
// 引用行と箇条書き行はLaTeX以外の下書きでも独立した行として扱う
const plainStandalonePattern = /^(?:>|[-*+][ \t]+|\d+[.)][ \t]+)/;
const latexDisplayMathOpenPattern = /^(?:\\\[|\$\$)$/;
const latexDisplayMathClosePattern = /^(?:\\\]|\$\$)$/;
const latexCommandTokenPattern = /^\\(?:[a-zA-Z@]+\*?|[^a-zA-Z@\s])/;
const latexDocumentEndPattern = /\\end\s*\{\s*document\s*\}/;
const latexSignaturePattern =
  /\\(?:documentclass|usepackage|begin\s*\{|end\s*\{|(?:sub)*section\*?\s*\{|paragraph\s*\{|item\b|cite\s*\{|ref\s*\{|label\s*\{|caption\s*\{|(?:re)?newcommand|maketitle|textbf\s*\{|textit\s*\{|frac\s*\{|mathrm\s*\{)/g;

const latexEnvironmentBaseName = (name) => name.replace(/\*+$/, "");

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const looksLikeLatex = (text) =>
  (text.match(latexSignaturePattern) || []).length >= 2;

// コメントを始める % の位置（なければ -1）．\% は文字としてのパーセントなので数えない
const findLatexComment = (line) => {
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === "\\") {
      index += 1;
      continue;
    }

    if (char === "%") {
      return index;
    }
  }

  return -1;
};

// 行末のコメントは改行を飲み込むため，その行は他の行と連結できない
const hasLatexComment = (line) => findLatexComment(line) >= 0;

const findBalancedGroupEnd = (line, start, open, close) => {
  let depth = 0;

  for (let index = start; index < line.length; index += 1) {
    const char = line[index];

    if (char === "\\") {
      index += 1;
      continue;
    }

    if (char === open) {
      depth += 1;
      continue;
    }

    if (char === close) {
      depth -= 1;

      if (depth === 0) {
        return index + 1;
      }
    }
  }

  return -1;
};

// コマンドと引数だけで構成された行かどうか（本文が続く行は false）
const isLatexCommandOnlyLine = (line) => {
  let index = 0;
  let sawCommand = false;

  while (index < line.length) {
    const char = line[index];

    if (char === " " || char === "\t") {
      index += 1;
      continue;
    }

    if (char === "{" || char === "}") {
      index += 1;
      sawCommand = true;
      continue;
    }

    const command = latexCommandTokenPattern.exec(line.slice(index));

    if (!command) {
      return false;
    }

    index += command[0].length;
    sawCommand = true;

    while (index < line.length) {
      const argument = /^[ \t]*([[{])/.exec(line.slice(index));

      if (!argument) {
        break;
      }

      const groupStart = index + argument[0].length - 1;
      const groupEnd =
        argument[1] === "["
          ? findBalancedGroupEnd(line, groupStart, "[", "]")
          : findBalancedGroupEnd(line, groupStart, "{", "}");

      if (groupEnd < 0) {
        return false;
      }

      index = groupEnd;
    }
  }

  return sawCommand;
};

// 単独行に置かれても本文の一部ではなく，文書構造を表すコマンド
const latexStructuralCommands = new Set([
  "DeclareMathOperator",
  "FloatBarrier",
  "LARGE",
  "Huge",
  "Large",
  "addtocounter",
  "addtolength",
  "appendix",
  "author",
  "begin",
  "bibliography",
  "bibliographystyle",
  "bigskip",
  "caption",
  "captionsetup",
  "centering",
  "chapter",
  "clearpage",
  "cleardoublepage",
  "date",
  "def",
  "documentclass",
  "end",
  "flushend",
  "footnotesize",
  "hdashline",
  "hfill",
  "hline",
  "hspace",
  "huge",
  "hypersetup",
  "include",
  "includegraphics",
  "input",
  "item",
  "keywords",
  "label",
  "large",
  "let",
  "listoffigures",
  "listoftables",
  "maketitle",
  "medskip",
  "newcommand",
  "newenvironment",
  "newpage",
  "newtheorem",
  "noindent",
  "normalsize",
  "onecolumn",
  "paragraph",
  "part",
  "printbibliography",
  "providecommand",
  "raggedbottom",
  "raggedleft",
  "raggedright",
  "renewcommand",
  "renewenvironment",
  "scriptsize",
  "section",
  "setcounter",
  "setlength",
  "small",
  "smallskip",
  "subparagraph",
  "subsection",
  "subsubsection",
  "tableofcontents",
  "thanks",
  "tiny",
  "title",
  "toprule",
  "midrule",
  "bottomrule",
  "cmidrule",
  "twocolumn",
  "urlstyle",
  "usepackage",
  "usetikzlibrary",
  "vfill",
  "vspace",
]);

const readLeadingCommand = (line) => {
  const match = /^[{}\s]*\\([a-zA-Z@]+)/.exec(line);

  return match ? match[1] : "";
};

// 折り返しでコマンドだけの行になっても，文の途中なら本文として連結する
const continuesSentence = (paragraph) => {
  const tail = paragraph.replace(
    /[\s"'”’)\]}」』）】〕〉》]+$/,
    "",
  );

  return Boolean(tail) && !".．。!?！？".includes(tail.slice(-1));
};

const countLatexIndentLevels = (stack) =>
  stack.filter((environment) => environment.indents).length;

const findLatexEnvironment = (stack, names) =>
  stack.find((environment) =>
    names.has(latexEnvironmentBaseName(environment.name)),
  );

const closesLatexEnvironment = (line, name) =>
  new RegExp(`\\\\end\\s*\\{\\s*${escapeRegExp(name)}\\s*\\}`).test(line);

// 行内の \begin / \end を順に反映し，その行を書き出すべきインデント段数を返す
const applyLatexEnvironments = (line, stack) => {
  let minLevel = countLatexIndentLevels(stack);

  latexEnvironmentPattern.lastIndex = 0;

  let match = latexEnvironmentPattern.exec(line);

  while (match) {
    const [, kind, rawName] = match;
    const name = rawName.trim();

    if (kind === "begin") {
      stack.push({ name, indents: !latexTransparentEnvironments.has(name) });
    } else if (stack.length) {
      stack.pop();
    }

    minLevel = Math.min(minLevel, countLatexIndentLevels(stack));
    match = latexEnvironmentPattern.exec(line);
  }

  return minLevel;
};

const formatLatexSource = (text) => {
  const lines = text.replace(/\r\n|\r/g, "\n").split("\n");
  const trailingNewline = /\n[ \t]*$/.test(text) ? "\n" : "";
  const formatted = [];
  const environmentStack = [];
  const sectionStack = [];
  let paragraph = "";
  let paragraphLevel = 0;
  let verbatimEnvironment = null;
  let displayMath = null;

  const currentLevel = () =>
    countLatexIndentLevels(environmentStack) + sectionStack.length;

  const pushLine = (level, content) => {
    formatted.push(
      content ? INDENT_UNIT.repeat(Math.max(level, 0)) + content : "",
    );
  };

  const pushBlankLine = () => {
    if (formatted.length && formatted[formatted.length - 1] !== "") {
      formatted.push("");
    }
  };

  const flushParagraph = () => {
    if (!paragraph) {
      return;
    }

    for (const sentence of addSentenceLineBreaks(paragraph).split("\n")) {
      pushLine(paragraphLevel, sentence.trim());
    }

    paragraph = "";
  };

  for (const line of lines) {
    if (verbatimEnvironment) {
      if (!closesLatexEnvironment(line, verbatimEnvironment)) {
        formatted.push(line);
        continue;
      }

      verbatimEnvironment = null;
    }

    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      pushBlankLine();
      continue;
    }

    if (displayMath) {
      const closesDisplayMath = latexDisplayMathClosePattern.test(trimmed);
      pushLine(currentLevel() + (closesDisplayMath ? 0 : 1), trimmed);

      if (closesDisplayMath) {
        displayMath = null;
      }

      continue;
    }

    if (latexDisplayMathOpenPattern.test(trimmed)) {
      flushParagraph();
      pushLine(currentLevel(), trimmed);
      displayMath = trimmed;
      continue;
    }

    const wasLiteral = Boolean(
      findLatexEnvironment(environmentStack, latexLiteralEnvironments),
    );

    if (latexDocumentEndPattern.test(trimmed)) {
      sectionStack.length = 0;
    }

    const levelBefore = countLatexIndentLevels(environmentStack);
    const minLevel = applyLatexEnvironments(trimmed, environmentStack);
    const levelAfter = countLatexIndentLevels(environmentStack);
    const lineLevel = minLevel + sectionStack.length;
    const verbatimEntry = findLatexEnvironment(
      environmentStack,
      latexVerbatimEnvironments,
    );

    if (verbatimEntry) {
      verbatimEnvironment = verbatimEntry.name;
    }

    if (wasLiteral) {
      flushParagraph();
      pushLine(lineLevel, trimmed);
      continue;
    }

    const sectionMatch = latexSectionPattern.exec(trimmed);

    if (sectionMatch) {
      const rank = latexSectionRanks.get(sectionMatch[1]);
      flushParagraph();

      while (
        sectionStack.length &&
        sectionStack[sectionStack.length - 1] >= rank
      ) {
        sectionStack.pop();
      }

      pushLine(minLevel + sectionStack.length, trimmed);
      sectionStack.push(rank);
      continue;
    }

    if (
      levelBefore !== levelAfter ||
      minLevel !== levelBefore ||
      hasLatexComment(trimmed) ||
      latexHardBreakPattern.test(trimmed) ||
      latexStandaloneUrlPattern.test(trimmed) ||
      (isLatexCommandOnlyLine(trimmed) &&
        (latexStructuralCommands.has(readLeadingCommand(trimmed)) ||
          !continuesSentence(paragraph)))
    ) {
      flushParagraph();
      pushLine(lineLevel, trimmed);
      continue;
    }

    if (plainStandalonePattern.test(trimmed)) {
      flushParagraph();
      // 入れ子の箇条書きを崩さないよう，環境の外では元の字下げを残す
      formatted.push(
        lineLevel
          ? INDENT_UNIT.repeat(lineLevel) + trimmed
          : line.replace(/[ \t]+$/, ""),
      );
      continue;
    }

    if (latexItemPattern.test(trimmed)) {
      flushParagraph();
      paragraph = trimmed;
      paragraphLevel = lineLevel;
      continue;
    }

    if (!paragraph) {
      paragraphLevel = lineLevel;
    }

    paragraph = paragraph ? joinWrappedLines(paragraph, trimmed) : trimmed;
  }

  flushParagraph();

  while (formatted.length && formatted[formatted.length - 1] === "") {
    formatted.pop();
  }

  return formatted.length ? `${formatted.join("\n")}${trailingNewline}` : "";
};

// 改行として扱う文字．PowerPoint の行内改行（垂直タブ）や PDF の改ページも含める
const lineBreakPattern = /\r\n|[\r\n\v\f\u2028\u2029]/g;
// LaTeX の命令（\[ や \, のような記号も含む）か $x$ や $$ の数式がある文章でだけ，文の途中の % をコメントの始まりとみなす
// （「50%の」などと区別する）．「\1,000」のように数字の前で円記号になる \ と，「$100 から $200」のような金額は手がかりにしない
const latexSyntaxPattern = /\\(?!\d)|\$\$|\$(?!\s)[^$]*[^$\s]\$(?!\d)/;

// 行の途中のタブは語の区切りなので，消さずに半角スペース1つへ置き換える
const replaceInlineTabs = (line) =>
  line.replace(/[ \t]+/g, (space) => (space.includes("\t") ? " " : space));

// その行で始まり，行末でも閉じていない verbatim 系環境の名前（なければ空文字）
const findOpenedVerbatimEnvironment = (line) => {
  const commentStart = findLatexComment(line);
  const opened = [];

  applyLatexEnvironments(
    commentStart < 0 ? line : line.slice(0, commentStart),
    opened,
  );

  const environment = findLatexEnvironment(opened, latexVerbatimEnvironments);

  return environment ? environment.name : "";
};

// LaTeX整形とは逆に，改行・字下げ・タブをなくして文章を1行につなげる．
// 空白以外の文字には触れないので，差分は整形と同じ仕組みで表示できる
const removeLineBreaks = (text, keepsBlankLines) => {
  const isLatex = latexSyntaxPattern.test(text);
  const result = [];
  let joined = "";
  let previous = "";
  let verbatimEnvironment = "";

  const flushJoined = () => {
    if (joined) {
      result.push(joined);
    }

    joined = "";
    previous = "";
  };

  for (const line of text.split(lineBreakPattern)) {
    if (verbatimEnvironment) {
      const closes = closesLatexEnvironment(line, verbatimEnvironment);
      result.push(closes ? line.trim() : line);

      if (closes) {
        verbatimEnvironment = "";
      }

      continue;
    }

    const content = replaceInlineTabs(line.trim());

    if (!content) {
      if (keepsBlankLines && (joined || result.length)) {
        flushJoined();
        result.push("");
      }

      continue;
    }

    verbatimEnvironment = findOpenedVerbatimEnvironment(content);

    // LaTeX の命令も数式もない文章では，「50」と「%」の間で折り返した行をコメントと取り違えない
    const isCommentLine =
      content[0] === "%" && (isLatex || !/\d$/.test(previous));

    if (verbatimEnvironment || isCommentLine) {
      flushJoined();
      result.push(content);
      continue;
    }

    if (previous) {
      joined += (shouldInsertJoinSpace(previous, content) ? " " : "") + content;
    } else {
      // 段落の頭の全角スペースはタブではなく本文の字下げなので残す
      joined = replaceInlineTabs(line.trimEnd().replace(/^[ \t]+/, ""));
    }

    previous = content;

    // コメントの後ろへつなげると次の文まで消えてしまうため，コメントを終える改行だけは残す
    if (isLatex && hasLatexComment(content)) {
      flushJoined();
    }
  }

  flushJoined();

  while (result.length && result[result.length - 1] === "") {
    result.pop();
  }

  return result.join("\n");
};

const htmlEscapes = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };

const escapeHtml = (text) => text.replace(/[&<>]/g, (char) => htmlEscapes[char]);

const normalizeLineBreaks = (text) => text.replace(/\r\n|\r/g, "\n");

// 整形が trim() で取り除く空白（全角スペースや NBSP も含む）と範囲をそろえる
const isDiffWhitespace = (char) => /\s/.test(char);

const countLineBreaks = (text) => countMatches(text, lineBreakPattern);

// 句読点変換は1文字を1文字へ置き換え，整形は空白しか動かさない．
// よって空白以外の文字は入力と出力で1対1に対応し，両者を走査するだけで差分が確定する
const buildDiffSegments = (source, output) => {
  const segments = [];
  let sourceIndex = 0;
  let outputIndex = 0;

  const push = (kind, text, addsBreak = false) => {
    const last = segments[segments.length - 1];

    if (last && last.kind === kind && kind !== "join") {
      last.text += text;
      last.addsBreak = last.addsBreak || addsBreak;
      return;
    }

    segments.push({ kind, text, addsBreak });
  };

  while (outputIndex < output.length) {
    const loopStart = outputIndex;
    const sourceSpaceStart = sourceIndex;
    const outputSpaceStart = outputIndex;

    while (sourceIndex < source.length && isDiffWhitespace(source[sourceIndex])) {
      sourceIndex += 1;
    }

    while (outputIndex < output.length && isDiffWhitespace(output[outputIndex])) {
      outputIndex += 1;
    }

    const sourceSpace = source.slice(sourceSpaceStart, sourceIndex);
    const outputSpace = output.slice(outputSpaceStart, outputIndex);

    if (sourceSpace === outputSpace) {
      push("same", outputSpace);
    } else {
      const sourceBreaks = countLineBreaks(sourceSpace);
      const outputBreaks = countLineBreaks(outputSpace);

      if (outputSpaceStart && sourceBreaks && !outputBreaks) {
        // 改行が消えた位置＝行が連結された位置．英単語の間なら半角スペースが残る
        push("join", outputSpace);
      } else if (outputBreaks > sourceBreaks || /[^\n]/.test(outputSpace)) {
        push("space", outputSpace, outputBreaks > sourceBreaks);
      } else if (sourceSpace.endsWith("\n")) {
        // 空白が消えて改行だけが残った箇所には塗る文字がないので，消えた位置（ここでは行末）に印だけを置く
        push("space", "");
        push("same", outputSpace);
      } else {
        // 行頭の字下げが消えた箇所
        push("same", outputSpace);
        push("space", "");
      }
    }

    while (
      outputIndex < output.length &&
      sourceIndex < source.length &&
      !isDiffWhitespace(output[outputIndex]) &&
      !isDiffWhitespace(source[sourceIndex])
    ) {
      const matches = source[sourceIndex] === output[outputIndex];
      const runStart = outputIndex;

      while (
        outputIndex < output.length &&
        sourceIndex < source.length &&
        !isDiffWhitespace(output[outputIndex]) &&
        !isDiffWhitespace(source[sourceIndex]) &&
        (source[sourceIndex] === output[outputIndex]) === matches
      ) {
        sourceIndex += 1;
        outputIndex += 1;
      }

      push(matches ? "same" : "punct", output.slice(runStart, outputIndex));
    }

    if (outputIndex === loopStart) {
      // 対応が取れなくなった場合は残りを装飾せずに出す
      push("same", output.slice(outputIndex));
      break;
    }
  }

  return segments;
};

const renderDiff = (segments) => {
  const counts = { punct: 0, space: 0, join: 0 };
  let html = "";

  for (const segment of segments) {
    if (segment.kind === "same") {
      html += escapeHtml(segment.text);
      continue;
    }

    if (segment.kind === "join") {
      counts.join += 1;
      html += `<span class="diff-join"></span>${escapeHtml(segment.text)}`;
      continue;
    }

    if (segment.kind === "punct") {
      counts.punct += segment.text.length;
      html += `<span class="diff-punct">${escapeHtml(segment.text)}</span>`;
      continue;
    }

    counts.space += 1;
    html += `<span class="diff-space${
      segment.addsBreak ? " diff-break" : ""
    }">${escapeHtml(segment.text)}</span>`;
  }

  return { html, counts };
};

const updateDiffLegend = (counts) => {
  punctDiffCount.textContent = formatNumber(counts.punct);
  spaceDiffCount.textContent = formatNumber(counts.space);
  joinDiffCount.textContent = formatNumber(counts.join);
  punctLegend.hidden = !counts.punct;
  spaceLegend.hidden = !counts.space;
  joinLegend.hidden = !counts.join;
  diffLegend.hidden = !(counts.punct || counts.space || counts.join);
};

// Intl.Segmenter がない環境では，結合文字（濁点・異体字セレクタなど）を直前の文字にまとめて近似する
const fallbackGraphemePattern = /\r\n|\P{M}\p{M}*|\p{M}+/gu;

// 見た目の1文字（書記素クラスタ）ごとに callback を呼ぶ
const forEachGrapheme = (text, callback) => {
  if (!text) {
    return;
  }

  if (graphemeSegmenter) {
    for (const { segment } of graphemeSegmenter.segment(text)) {
      callback(segment);
    }

    return;
  }

  for (const segment of text.match(fallbackGraphemePattern) || []) {
    callback(segment);
  }
};

const countGraphemes = (text) => {
  let count = 0;

  forEachGrapheme(text, () => {
    count += 1;
  });

  return count;
};

const countLines = (text) => {
  if (!text) {
    return 0;
  }

  return text.split(/\r\n|\r|\n/).length;
};

const MANUSCRIPT_COLUMNS = 20;
const MANUSCRIPT_ROWS = 20;
// 原稿用紙では，行頭に来る句読点・閉じかっこを前の行の最後のマスへ入れる（ぶら下げ）
const manuscriptHangingCharacters = new Set([
  ..."、。，．､｡」』）〕］｝〉》】〙〗｣",
]);
const lineBreakGraphemePattern = /^(?:\r\n|\r|\n)$/;
const whitespaceGraphemePattern = /^\s+$/;
// 異体字＝異体字セレクタ（SVS・IVS）付きの漢字．絵文字の表示切替（U+FE0F など）は含めない
const ideographicVariantPattern =
  /^\p{Ideographic}.*[\u{fe00}-\u{fe0f}\u{e0100}-\u{e01ef}]/u;

// 文字数・原稿用紙換算・異体字を1回の走査で数える
const analyzeCharacters = (text) => {
  const stats = {
    chars: 0,
    noLineBreakChars: 0,
    noWhitespaceChars: 0,
    variants: 0,
    manuscriptPages: 0,
  };
  let manuscriptRows = 0;
  // 末尾の空行は枚数に含めないため，本文の行が続くまで空行の分を保留する
  let pendingBlankRows = 0;
  let lineRows = 1;
  let column = 0;
  let lineHasText = false;

  const finishLine = () => {
    if (lineHasText) {
      manuscriptRows += pendingBlankRows + lineRows;
      pendingBlankRows = 0;
    } else {
      pendingBlankRows += 1;
    }

    lineRows = 1;
    column = 0;
    lineHasText = false;
  };

  forEachGrapheme(text, (grapheme) => {
    stats.chars += 1;

    if (lineBreakGraphemePattern.test(grapheme)) {
      finishLine();
      return;
    }

    stats.noLineBreakChars += 1;

    if (!whitespaceGraphemePattern.test(grapheme)) {
      stats.noWhitespaceChars += 1;
    }

    if (ideographicVariantPattern.test(grapheme)) {
      stats.variants += 1;
    }

    if (column === MANUSCRIPT_COLUMNS) {
      if (manuscriptHangingCharacters.has(grapheme)) {
        return;
      }

      lineRows += 1;
      column = 0;
    }

    column += 1;
    lineHasText = true;
  });

  finishLine();
  stats.manuscriptPages = Math.ceil(manuscriptRows / MANUSCRIPT_ROWS);

  return stats;
};

const isHalfWidthKatakana = (codePoint) =>
  codePoint >= 0xff61 && codePoint <= 0xff9f;

const isLegacyDoubleByte = (codePoint) =>
  (codePoint >= 0x3000 && codePoint <= 0x30ff) ||
  (codePoint >= 0x3400 && codePoint <= 0x9fff) ||
  (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
  (codePoint >= 0xff01 && codePoint <= 0xff60) ||
  (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
  (codePoint >= 0x0391 && codePoint <= 0x03c9) ||
  (codePoint >= 0x0401 && codePoint <= 0x0451) ||
  (codePoint >= 0x2010 && codePoint <= 0x203e) ||
  (codePoint >= 0x2103 && codePoint <= 0x223d) ||
  (codePoint >= 0x2460 && codePoint <= 0x266f);

const decodeBytes = (decoder, bytes) => {
  try {
    return decoder.decode(new Uint8Array(bytes));
  } catch {
    return "";
  }
};

const addDecodedCharacter = (map, decoder, bytes, byteLength = bytes.length) => {
  const decoded = decodeBytes(decoder, bytes);

  if (
    decoded &&
    !decoded.includes("\ufffd") &&
    [...decoded].length === 1 &&
    (!map.has(decoded) || map.get(decoded) > byteLength)
  ) {
    map.set(decoded, byteLength);
  }
};

const buildShiftJisMap = () => {
  const decoder = new TextDecoder("shift-jis", { fatal: true });
  const map = new Map();

  for (let byte = 0xa1; byte <= 0xdf; byte += 1) {
    addDecodedCharacter(map, decoder, [byte]);
  }

  const leadBytes = [
    ...Array.from({ length: 0x9f - 0x81 + 1 }, (_, index) => 0x81 + index),
    ...Array.from({ length: 0xfc - 0xe0 + 1 }, (_, index) => 0xe0 + index),
  ];
  const trailBytes = [
    ...Array.from({ length: 0x7e - 0x40 + 1 }, (_, index) => 0x40 + index),
    ...Array.from({ length: 0xfc - 0x80 + 1 }, (_, index) => 0x80 + index),
  ];

  for (const leadByte of leadBytes) {
    for (const trailByte of trailBytes) {
      addDecodedCharacter(map, decoder, [leadByte, trailByte]);
    }
  }

  return map;
};

const buildEucJpMap = () => {
  const decoder = new TextDecoder("euc-jp", { fatal: true });
  const map = new Map();

  for (let byte = 0xa1; byte <= 0xdf; byte += 1) {
    addDecodedCharacter(map, decoder, [0x8e, byte]);
  }

  for (let firstByte = 0xa1; firstByte <= 0xfe; firstByte += 1) {
    for (let secondByte = 0xa1; secondByte <= 0xfe; secondByte += 1) {
      addDecodedCharacter(map, decoder, [firstByte, secondByte]);
      addDecodedCharacter(map, decoder, [0x8f, firstByte, secondByte]);
    }
  }

  return map;
};

const buildJisDoubleByteMap = () => {
  const decoder = new TextDecoder("iso-2022-jp", { fatal: true });
  const map = new Map();

  for (let firstByte = 0x21; firstByte <= 0x7e; firstByte += 1) {
    for (let secondByte = 0x21; secondByte <= 0x7e; secondByte += 1) {
      addDecodedCharacter(
        map,
        decoder,
        [0x1b, 0x24, 0x42, firstByte, secondByte, 0x1b, 0x28, 0x42],
        2,
      );
    }
  }

  return map;
};

const getLegacyByteMaps = () => {
  if (triedLegacyByteMaps) {
    return legacyByteMaps;
  }

  triedLegacyByteMaps = true;

  if (typeof TextDecoder === "undefined") {
    return legacyByteMaps;
  }

  try {
    legacyByteMaps = {
      shiftJis: buildShiftJisMap(),
      eucJp: buildEucJpMap(),
      jisDoubleByte: buildJisDoubleByteMap(),
    };
  } catch {
    legacyByteMaps = null;
  }

  return legacyByteMaps;
};

// JIS X 0208 の記号のうち，JIS の対応表（Mac の入力など）と Windows-31J の対応表（ブラウザの
// Shift_JIS・EUC-JP など）とで Unicode が異なるもの．どちらで入力されても同じ2バイト文字として数える．
// U+2212 はブラウザの符号化器自身も U+FF0D として扱う
const legacyEquivalentCharacters = new Map([
  ["\u2212", "\uff0d"], // − → －
  ["\u301c", "\uff5e"], // 〜 → ～
  ["\u2016", "\u2225"], // ‖ → ∥
  ["\u2014", "\u2015"], // — → ―
  ["\u00a2", "\uffe0"], // ¢ → ￠
  ["\u00a3", "\uffe1"], // £ → ￡
  ["\u00ac", "\uffe2"], // ¬ → ￢
]);

const toLegacyCharacter = (char) => legacyEquivalentCharacters.get(char) || char;

// 変換表を作れない環境向けの近似
const isFallbackDoubleByte = (char) =>
  isLegacyDoubleByte(toLegacyCharacter(char).codePointAt(0));

// 表せない文字（絵文字や異体字セレクタなど）は1バイト（?）として数える
const getShiftJisByteLength = (text) => {
  if (isAsciiOnly(text)) {
    return text.length;
  }

  const maps = getLegacyByteMaps();
  let bytes = 0;

  for (const char of text) {
    const codePoint = char.codePointAt(0);

    if (codePoint <= 0x7f || isHalfWidthKatakana(codePoint)) {
      bytes += 1;
    } else if (maps) {
      bytes += maps.shiftJis.get(toLegacyCharacter(char)) || 1;
    } else {
      bytes += isFallbackDoubleByte(char) ? 2 : 1;
    }
  }

  return bytes;
};

// 半角カタカナは 0x8E を前置した2バイト，JIS X 0212 の文字は 0x8F を前置した3バイト
const getEucJpByteLength = (text) => {
  if (isAsciiOnly(text)) {
    return text.length;
  }

  const maps = getLegacyByteMaps();
  let bytes = 0;

  for (const char of text) {
    const codePoint = char.codePointAt(0);

    if (codePoint <= 0x7f) {
      bytes += 1;
    } else if (isHalfWidthKatakana(codePoint)) {
      bytes += 2;
    } else if (maps) {
      bytes += maps.eucJp.get(toLegacyCharacter(char)) || 1;
    } else {
      bytes += isFallbackDoubleByte(char) ? 2 : 1;
    }
  }

  return bytes;
};

// ISO-2022-JP は3バイトのエスケープシーケンスで文字集合を切り替える．ブラウザの符号化器と同じく，
// ¥ と ‾ は JIS ローマ字（ESC ( J）で，半角カタカナは全角に置き換えて JIS X 0208（ESC $ B）で表す
const getJisByteLength = (text) => {
  if (isAsciiOnly(text)) {
    return text.length;
  }

  const maps = getLegacyByteMaps();
  const isJis0208Character = (char) =>
    maps
      ? maps.jisDoubleByte.has(toLegacyCharacter(char))
      : isFallbackDoubleByte(char);
  let bytes = 0;
  let mode = "ascii";

  const switchMode = (nextMode) => {
    if (mode !== nextMode) {
      bytes += 3;
      mode = nextMode;
    }
  };

  for (const char of text) {
    const codePoint = char.codePointAt(0);

    if (codePoint <= 0x7f) {
      // JIS ローマ字のままでも \ と ~ 以外の ASCII は同じバイトで表せる
      if (mode !== "roman" || codePoint === 0x5c || codePoint === 0x7e) {
        switchMode("ascii");
      }

      bytes += 1;
    } else if (codePoint === 0xa5 || codePoint === 0x203e) {
      switchMode("roman");
      bytes += 1;
    } else if (isHalfWidthKatakana(codePoint) || isJis0208Character(char)) {
      switchMode("jis0208");
      bytes += 2;
    } else {
      // 表せない文字は1バイト（?）．JIS X 0208 の途中なら先に ASCII へ戻す
      if (mode === "jis0208") {
        switchMode("ascii");
      }

      bytes += 1;
    }
  }

  switchMode("ascii");
  return bytes;
};

const getTextStats = (text) => ({
  ...analyzeCharacters(text),
  lines: countLines(text),
  utf8: textEncoder.encode(text).length,
  utf16: text.length * 2,
  shiftJis: getShiftJisByteLength(text),
  eucJp: getEucJpByteLength(text),
  jis: getJisByteLength(text),
});

const updateCountPanel = (source) => {
  const stats = getTextStats(source);

  charCount.textContent = formatNumber(stats.chars);
  noLineBreakCount.textContent = formatNumber(stats.noLineBreakChars);
  noWhitespaceCount.textContent = formatNumber(stats.noWhitespaceChars);
  lineCount.textContent = formatNumber(stats.lines);
  manuscriptCount.textContent = formatNumber(stats.manuscriptPages);
  variantCount.textContent = formatNumber(stats.variants);
  utf8Bytes.textContent = formatNumber(stats.utf8);
  utf16Bytes.textContent = formatNumber(stats.utf16);
  shiftJisBytes.textContent = formatNumber(stats.shiftJis);
  eucJpBytes.textContent = formatNumber(stats.eucJp);
  jisBytes.textContent = formatNumber(stats.jis);
};

const updateText = () => {
  const source = sourceText.value;
  const direction = getDirection();
  const mode = getFormatMode();
  const { label: formatLabel, spaceLabel, format } = formatModes[mode];
  const converted = format(convertKutenTouten(source, direction));
  const replacements = countMatches(source, conversions[direction].pattern);
  const { html, counts } = renderDiff(
    buildDiffSegments(normalizeLineBreaks(source), normalizeLineBreaks(converted)),
  );

  convertedValue = converted;
  convertedText.innerHTML = html;
  // 空行を残すかどうかは「改行・タブを除去」のときだけ選べる
  keepBlankLines.disabled = mode !== "unwrap";
  spaceLegendLabel.textContent = spaceLabel;
  updateDiffLegend(counts);
  updateCountPanel(source);
  replacementCount.textContent = `${conversions[direction].label} ${formatNumber(
    replacements,
  )}件${formatLabel}`;
  copyStatus.textContent = statusNotice || "コピー待機中";
  copyStatus.dataset.state = statusNotice ? "done" : "";
  statusNotice = "";
};

const writePlainText = async (text) => {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return;
  }

  const fallback = document.createElement("textarea");
  fallback.value = text;
  fallback.readOnly = true;
  fallback.style.position = "fixed";
  fallback.style.top = "0";
  fallback.style.opacity = "0";
  document.body.append(fallback);
  fallback.select();
  const copied = document.execCommand("copy");
  fallback.remove();

  if (!copied) {
    throw new Error("Copy command failed.");
  }
};

const inputPanel = document.querySelector(".input-panel");

if (typeof ResizeObserver !== "undefined" && inputPanel) {
  const resizeObserver = new ResizeObserver(() => {
    // ドラッグリサイズはインラインの width を設定するので、それを合図に幅を固定する
    if (sourceText.style.width) {
      inputPanel.classList.add("user-sized");
    }
  });
  resizeObserver.observe(sourceText);
}

sourceText.addEventListener("input", updateText);
directionInputs.forEach((input) => input.addEventListener("change", updateText));

formatInputs.forEach((input) =>
  input.addEventListener("change", () => {
    formatChosenByUser = true;
    updateText();
  }),
);
keepBlankLines.addEventListener("change", updateText);

// LaTeXらしい文章が貼られたら整形を自動で有効にする（手動操作後は尊重する）
sourceText.addEventListener("paste", (event) => {
  if (latexFormat.checked || formatChosenByUser) {
    return;
  }

  const pasted = event.clipboardData
    ? event.clipboardData.getData("text/plain")
    : "";

  if (!pasted || !looksLikeLatex(pasted)) {
    return;
  }

  latexFormat.checked = true;
  statusNotice = "LaTeXを検出したためLaTeX整形を有効にしました";
});

clearButton.addEventListener("click", () => {
  sourceText.value = "";
  updateText();
  sourceText.focus();
});

copyButton.addEventListener("click", async () => {
  if (!convertedValue) {
    copyStatus.textContent = "コピーする文字がありません";
    copyStatus.dataset.state = "warn";
    return;
  }

  try {
    await writePlainText(convertedValue);
    copyStatus.textContent = "プレーンテキストでコピーしました";
    copyStatus.dataset.state = "done";
  } catch {
    copyStatus.textContent = "コピーできませんでした";
    copyStatus.dataset.state = "warn";
  }
});

updateText();
