// 文章比較：2つの文章を行単位で対応付け，変わった行のまとまりの中は文字（英語は単語）単位で比べる．
// script.js の countGraphemes・countLines・escapeHtml・formatNumber・normalizeLineBreaks を使う
(() => {
  const compareTextA = document.querySelector("#compareTextA");
  const compareTextB = document.querySelector("#compareTextB");
  const compareMetaA = document.querySelector("#compareMetaA");
  const compareMetaB = document.querySelector("#compareMetaB");
  const swapCompareButton = document.querySelector("#swapCompareButton");
  const clearCompareButtons = document.querySelectorAll("[data-clear-target]");
  const diffViewInputs = document.querySelectorAll("[name='diffView']");
  const ignorePunctuation = document.querySelector("#ignorePunctuation");
  const ignoreWhitespace = document.querySelector("#ignoreWhitespace");
  const foldUnchanged = document.querySelector("#foldUnchanged");
  const diffResult = document.querySelector("#diffResult");
  const diffPosition = document.querySelector("#diffPosition");
  const prevDiffButton = document.querySelector("#prevDiffButton");
  const nextDiffButton = document.querySelector("#nextDiffButton");
  const compareStatus = document.querySelector("#compareStatus");
  const compareLegend = document.querySelector("#compareLegend");
  const deletedCount = document.querySelector("#deletedCount");
  const insertedCount = document.querySelector("#insertedCount");
  const similarityStatus = document.querySelector("#similarityStatus");

  // 1回の比較で探索する手数の上限．超えた範囲は細かく比べず，まとめて変更として扱う
  const MAX_DIFF_WORK = 30000000;
  const FOLD_CONTEXT_LINES = 3;
  // 入力中は少し待ってから比較する．長い文章では待ち時間を延ばし，打鍵ごとの再計算を減らす
  const INPUT_DELAY_MS = 120;
  const LARGE_INPUT_CHARS = 20000;
  const LARGE_INPUT_DELAY_MS = 400;

  // 英数字の並びは1単語，それ以外は1文字（結合文字・異体字セレクタは直前の文字に含める）を単位にする
  const tokenPattern =
    /(?:[A-Za-z0-9_\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f]\p{M}*)+|[ \t\u3000]+|\n|\P{M}\p{M}*|\p{M}+/gu;
  const whitespaceTokenPattern = /^[ \t\u3000]+$/;
  const punctuationEquivalents = new Map([
    ["，", "、"],
    ["､", "、"],
    ["．", "。"],
    ["｡", "。"],
  ]);

  const normalizePunctuation = (text) =>
    text.replace(/[，､．｡]/g, (char) => punctuationEquivalents.get(char));

  // 比較を整数どうしで行えるよう，同じ値に同じ番号を振る
  const createInterner = () => {
    const ids = new Map();

    return (key) => {
      let id = ids.get(key);

      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
      }

      return id;
    };
  };

  const makeRun = (type, aStart, aEnd, bStart, bEnd) => ({
    type,
    aStart,
    aEnd,
    bStart,
    bEnd,
  });

  // ---- Myers の差分アルゴリズム（線形メモリ版：中央の snake で分割して再帰する） ----

  const pushRun = (runs, type, aStart, aEnd, bStart, bEnd) => {
    if (aStart === aEnd && bStart === bEnd) {
      return;
    }

    const last = runs[runs.length - 1];

    if (last && last.type === type && last.aEnd === aStart && last.bEnd === bStart) {
      last.aEnd = aEnd;
      last.bEnd = bEnd;
      return;
    }

    runs.push(makeRun(type, aStart, aEnd, bStart, bEnd));
  };

  // 先頭からと末尾からの探索を同時に進め，両者が重なった点（最短経路の中央）を返す．
  // 共通部分がまったくない，または探索の上限を超えた場合は null
  const findMiddleSnake = (a, aLo, aHi, b, bLo, bHi, budget) => {
    const n = aHi - aLo;
    const m = bHi - bLo;
    const maxD = Math.ceil((n + m) / 2);
    const offset = maxD;
    const size = 2 * maxD;
    const forward = new Int32Array(size + 2).fill(-1);
    const reverse = new Int32Array(size + 2).fill(-1);
    const delta = n - m;
    // delta が奇数なら前向き，偶数なら後ろ向きの探索で重なりを調べる
    const checkInForward = delta % 2 !== 0;
    let forwardStart = 0;
    let forwardEnd = 0;
    let reverseStart = 0;
    let reverseEnd = 0;
    let work = budget.work;
    const finish = (point) => {
      budget.work = work;
      return point;
    };

    forward[offset + 1] = 0;
    reverse[offset + 1] = 0;

    for (let d = 0; d < maxD; d += 1) {
      for (let k = -d + forwardStart; k <= d - forwardEnd; k += 2) {
        const index = offset + k;
        let x =
          k === -d || (k !== d && forward[index - 1] < forward[index + 1])
            ? forward[index + 1]
            : forward[index - 1] + 1;
        let y = x - k;
        const snakeStart = x;

        while (x < n && y < m && a[aLo + x] === b[bLo + y]) {
          x += 1;
          y += 1;
        }

        work += x - snakeStart + 1;
        forward[index] = x;

        if (x > n) {
          forwardEnd += 2;
        } else if (y > m) {
          forwardStart += 2;
        } else if (checkInForward) {
          const mirror = offset + delta - k;

          if (mirror >= 0 && mirror < size && reverse[mirror] !== -1 && x >= n - reverse[mirror]) {
            return finish({ x: aLo + x, y: bLo + y });
          }
        }
      }

      for (let k = -d + reverseStart; k <= d - reverseEnd; k += 2) {
        const index = offset + k;
        let x =
          k === -d || (k !== d && reverse[index - 1] < reverse[index + 1])
            ? reverse[index + 1]
            : reverse[index - 1] + 1;
        let y = x - k;
        const snakeStart = x;

        while (x < n && y < m && a[aHi - x - 1] === b[bHi - y - 1]) {
          x += 1;
          y += 1;
        }

        work += x - snakeStart + 1;
        reverse[index] = x;

        if (x > n) {
          reverseEnd += 2;
        } else if (y > m) {
          reverseStart += 2;
        } else if (!checkInForward) {
          const mirror = offset + delta - k;

          if (mirror >= 0 && mirror < size && forward[mirror] !== -1) {
            const forwardX = forward[mirror];

            if (forwardX >= n - x) {
              return finish({
                x: aLo + forwardX,
                y: bLo + forwardX - (mirror - offset),
              });
            }
          }
        }
      }

      if (work > budget.limit) {
        budget.exceeded = true;
        return finish(null);
      }
    }

    return finish(null);
  };

  // a[aLo, aHi) と b[bLo, bHi) の差分を runs に追加する
  const diffRange = (a, aLo, aHi, b, bLo, bHi, runs, budget) => {
    let start = 0;

    while (aLo + start < aHi && bLo + start < bHi && a[aLo + start] === b[bLo + start]) {
      start += 1;
    }

    pushRun(runs, "equal", aLo, aLo + start, bLo, bLo + start);

    const from = { a: aLo + start, b: bLo + start };
    let end = 0;

    while (aHi - end > from.a && bHi - end > from.b && a[aHi - end - 1] === b[bHi - end - 1]) {
      end += 1;
    }

    const to = { a: aHi - end, b: bHi - end };

    if (from.a === to.a || from.b === to.b) {
      pushRun(runs, "delete", from.a, to.a, from.b, from.b);
      pushRun(runs, "insert", to.a, to.a, from.b, to.b);
    } else {
      const middle =
        budget.work > budget.limit
          ? null
          : findMiddleSnake(a, from.a, to.a, b, from.b, to.b, budget);

      if (middle) {
        diffRange(a, from.a, middle.x, b, from.b, middle.y, runs, budget);
        diffRange(a, middle.x, to.a, b, middle.y, to.b, runs, budget);
      } else {
        budget.exceeded = budget.exceeded || budget.work > budget.limit;
        pushRun(runs, "delete", from.a, to.a, from.b, from.b);
        pushRun(runs, "insert", to.a, to.a, from.b, to.b);
      }
    }

    pushRun(runs, "equal", to.a, aHi, to.b, bHi);
  };

  // 2つの列（=== で比べられる値）の差分を，一致・削除・追加の範囲の列で返す．
  // approximate は探索の上限で細かく比べられなかった範囲があったこと
  const diffSequences = (a, b) => {
    const runs = [];
    const budget = { work: 0, limit: MAX_DIFF_WORK, exceeded: false };

    diffRange(a, 0, a.length, b, 0, b.length, runs, budget);

    return { runs, approximate: budget.exceeded };
  };

  // 隣り合う削除と追加を1つの「変更」にまとめる
  const toGroups = (runs) => {
    const groups = [];

    for (const run of runs) {
      if (run.aStart === run.aEnd && run.bStart === run.bEnd) {
        continue;
      }

      const type = run.type === "equal" ? "equal" : "change";
      const last = groups[groups.length - 1];

      if (last && last.type === type) {
        last.aEnd = run.aEnd;
        last.bEnd = run.bEnd;
        continue;
      }

      groups.push({ ...run, type });
    }

    return groups;
  };

  // 変更に挟まれた短い一致（「の」1文字など）は変更へ吸収し，読める単位の差分にする．
  // diff-match-patch の semantic cleanup の基準を，文字数と単位（英単語）数の両方で満たすときだけ使う．
  // 改行を含む一致は行の区切りとして残す
  const mergeShortEqualities = (groups, aSizes, bSizes) => {
    const merged = [];
    const changeChars = (group) =>
      Math.max(
        aSizes.length(group.aStart, group.aEnd),
        bSizes.length(group.bStart, group.bEnd),
      );
    const changeTokens = (group) =>
      Math.max(group.aEnd - group.aStart, group.bEnd - group.bStart);
    const isShorter = (equality, previous, current) => {
      const chars = aSizes.length(equality.aStart, equality.aEnd);
      const tokens = equality.aEnd - equality.aStart;

      return (
        chars <= Math.min(changeChars(previous), changeChars(current)) &&
        tokens <= Math.min(changeTokens(previous), changeTokens(current))
      );
    };

    for (const group of groups) {
      if (group.type === "equal") {
        merged.push({ ...group });
        continue;
      }

      let current = { ...group };

      while (merged.length >= 2) {
        const equality = merged[merged.length - 1];
        const previous = merged[merged.length - 2];

        if (equality.type !== "equal" || previous.type !== "change") {
          break;
        }

        if (
          aSizes.hasNewline(equality.aStart, equality.aEnd) ||
          !isShorter(equality, previous, current)
        ) {
          break;
        }

        merged.length -= 2;
        current = {
          type: "change",
          aStart: previous.aStart,
          aEnd: current.aEnd,
          bStart: previous.bStart,
          bEnd: current.bEnd,
        };
      }

      merged.push(current);
    }

    return merged;
  };

  // 比較対象の単位（indexes が指す単位）の長さと改行の有無を，範囲で引けるようにする
  const measureTokens = (tokens, indexes) => {
    const lengths = new Int32Array(indexes.length + 1);
    const newlines = new Int32Array(indexes.length + 1);

    indexes.forEach((tokenIndex, index) => {
      const token = tokens[tokenIndex];
      lengths[index + 1] = lengths[index] + token.length;
      newlines[index + 1] = newlines[index] + (token === "\n" ? 1 : 0);
    });

    return {
      length: (start, end) => lengths[end] - lengths[start],
      hasNewline: (start, end) => newlines[end] > newlines[start],
    };
  };

  const createPieceList = () => {
    const pieces = [];

    const push = (text, mark, hunk) => {
      if (!text) {
        return;
      }

      const last = pieces[pieces.length - 1];

      if (last && last.mark === mark && last.hunk === hunk) {
        last.text += text;
        return;
      }

      pieces.push({ text, mark, hunk });
    };

    return { pieces, push };
  };

  // 片側の文章を，そのまま・削除（追加）の断片に分ける．
  // 空白を無視する場合，変更の外側にある空白は印を付けずに残す
  const buildSidePieces = (tokens, indexes, groups, side, mark) => {
    const { pieces, push } = createPieceList();
    let position = 0;

    for (const group of groups) {
      const start = side === "a" ? group.aStart : group.bStart;
      const end = side === "a" ? group.aEnd : group.bEnd;

      if (end <= start) {
        continue;
      }

      const coreStart = indexes[start];
      const coreEnd = indexes[end - 1] + 1;
      const changed = group.type === "change";

      push(tokens.slice(position, coreStart).join(""), "", -1);
      push(
        tokens.slice(coreStart, coreEnd).join(""),
        changed ? mark : "",
        changed ? group.hunk : -1,
      );
      position = coreEnd;
    }

    push(tokens.slice(position).join(""), "", -1);

    return pieces;
  };

  // 1列表示用：変更後の文章に，削除された部分を差し込んだ断片の列
  const buildMergedPieces = (aTokens, aIndexes, bTokens, bIndexes, groups) => {
    const { pieces, push } = createPieceList();
    let bPosition = 0;

    for (const group of groups) {
      const hasA = group.aEnd > group.aStart;
      const hasB = group.bEnd > group.bStart;
      const bCoreStart = hasB ? bIndexes[group.bStart] : bPosition;
      const bCoreEnd = hasB ? bIndexes[group.bEnd - 1] + 1 : bPosition;

      push(bTokens.slice(bPosition, bCoreStart).join(""), "", -1);

      if (group.type === "equal") {
        push(bTokens.slice(bCoreStart, bCoreEnd).join(""), "", -1);
      } else {
        if (hasA) {
          push(
            aTokens
              .slice(aIndexes[group.aStart], aIndexes[group.aEnd - 1] + 1)
              .join(""),
            "del",
            group.hunk,
          );
        }

        push(bTokens.slice(bCoreStart, bCoreEnd).join(""), "ins", group.hunk);
      }

      bPosition = bCoreEnd;
    }

    push(bTokens.slice(bPosition).join(""), "", -1);

    return pieces;
  };

  // 変わった行のまとまりを，文字（英単語）単位で比べる
  const diffBlockTokens = (aText, bText, options, firstHunk) => {
    const aTokens = aText.match(tokenPattern) || [];
    const bTokens = bText.match(tokenPattern) || [];
    const significantIndexes = (tokens) =>
      tokens.reduce((indexes, token, index) => {
        if (!(options.ignoreWhitespace && whitespaceTokenPattern.test(token))) {
          indexes.push(index);
        }

        return indexes;
      }, []);
    const aIndexes = significantIndexes(aTokens);
    const bIndexes = significantIndexes(bTokens);
    const keyOf = options.ignorePunctuation
      ? normalizePunctuation
      : (token) => token;
    const toId = createInterner();
    const { runs, approximate } = diffSequences(
      Int32Array.from(aIndexes, (index) => toId(keyOf(aTokens[index]))),
      Int32Array.from(bIndexes, (index) => toId(keyOf(bTokens[index]))),
    );
    const groups = mergeShortEqualities(
      toGroups(runs),
      measureTokens(aTokens, aIndexes),
      measureTokens(bTokens, bIndexes),
    );
    let hunk = firstHunk;

    for (const group of groups) {
      if (group.type === "change") {
        group.hunk = hunk;
        hunk += 1;
      }
    }

    return {
      aPieces: buildSidePieces(aTokens, aIndexes, groups, "a", "del"),
      bPieces: buildSidePieces(bTokens, bIndexes, groups, "b", "ins"),
      merged: buildMergedPieces(aTokens, aIndexes, bTokens, bIndexes, groups),
      nextHunk: hunk,
      approximate,
    };
  };

  const makeLineKey = (options) => (line) => {
    let key = options.ignorePunctuation ? normalizePunctuation(line) : line;

    if (options.ignoreWhitespace) {
      key = key.replace(/[ \t\u3000]+/g, "");
    }

    return key;
  };

  // 文字数は文字数カウントと同じく見た目の1文字を1と数え，改行も1文字に含める
  const makeMeasure = (options) => (text) =>
    countGraphemes(
      options.ignoreWhitespace ? text.replace(/[ \t\u3000]+/g, "") : text,
    );

  const compareTexts = (aText, bText, options) => {
    const aLines = aText ? aText.split("\n") : [];
    const bLines = bText ? bText.split("\n") : [];
    const lineKey = makeLineKey(options);
    const toId = createInterner();
    const lineDiff = diffSequences(
      Int32Array.from(aLines, (line) => toId(lineKey(line))),
      Int32Array.from(bLines, (line) => toId(lineKey(line))),
    );
    const measure = makeMeasure(options);
    let approximate = lineDiff.approximate;
    let hunkCount = 0;
    let deleted = 0;
    let inserted = 0;

    const blocks = toGroups(lineDiff.runs).map((group) => {
      if (group.type === "equal") {
        return group;
      }

      const aBlock = aLines.slice(group.aStart, group.aEnd);
      const bBlock = bLines.slice(group.bStart, group.bEnd);

      if (!aBlock.length || !bBlock.length) {
        // 行ごと消えた（増えた）．行の区切りの改行も1つ一緒に消える（増える）
        const removed = Boolean(aBlock.length);
        const otherLines = removed ? bLines : aLines;
        const size =
          measure((removed ? aBlock : bBlock).join("\n")) +
          (otherLines.length ? 1 : 0);

        if (removed) {
          deleted += size;
        } else {
          inserted += size;
        }

        hunkCount += 1;
        return { ...group, whole: removed ? "del" : "ins", hunk: hunkCount - 1 };
      }

      const tokenDiff = diffBlockTokens(
        aBlock.join("\n"),
        bBlock.join("\n"),
        options,
        hunkCount,
      );

      for (const piece of tokenDiff.aPieces) {
        deleted += piece.mark ? measure(piece.text) : 0;
      }

      for (const piece of tokenDiff.bPieces) {
        inserted += piece.mark ? measure(piece.text) : 0;
      }

      hunkCount = tokenDiff.nextHunk;
      approximate = approximate || tokenDiff.approximate;

      return {
        ...group,
        aPieces: tokenDiff.aPieces,
        bPieces: tokenDiff.bPieces,
        merged: tokenDiff.merged,
      };
    });

    return {
      aLines,
      bLines,
      blocks,
      hunkCount,
      approximate,
      deleted,
      inserted,
      totalA: measure(aText),
      totalB: measure(bText),
      identical: aText === bText,
    };
  };

  // ---- 表示 ----

  const markedHtml = (tag, mark, hunk, html, extraClass = "") =>
    `<${tag} class="diff-${mark}${extraClass}" data-hunk="${hunk}">${html}</${tag}>`;

  const lineHtml = (number, html) =>
    `<div class="diff-line"><span class="diff-ln">${number}</span><span class="diff-tx">${html}</span></div>`;

  const foldHtml = (count) =>
    `<div class="diff-fold">${formatNumber(count)}行が一致</div>`;

  // 断片の列を行に分けて，行番号付きで描く
  const renderSideLines = (pieces, firstNumber) => {
    const lines = [];
    let current = "";

    for (const { text, mark, hunk } of pieces) {
      text.split("\n").forEach((part, index) => {
        if (index > 0) {
          if (mark) {
            current += markedHtml("span", mark, hunk, "", " diff-eol");
          }

          lines.push(current);
          current = "";
        }

        if (part) {
          current += mark
            ? markedHtml("span", mark, hunk, escapeHtml(part))
            : escapeHtml(part);
        }
      });
    }

    lines.push(current);

    return lines
      .map((html, index) => lineHtml(firstNumber + index, html))
      .join("");
  };

  // 1列表示では変更後の改行に合わせて折り返す．消えた改行は印だけを残す
  const renderInlinePieces = (pieces) =>
    pieces
      .map(({ text, mark, hunk }) => {
        if (!mark) {
          return escapeHtml(text);
        }

        const tag = mark === "del" ? "del" : "ins";
        const lineBreak =
          markedHtml(tag, mark, hunk, "", " diff-eol") +
          (mark === "ins" ? "\n" : "");

        return text
          .split("\n")
          .map((part) =>
            part ? markedHtml(tag, mark, hunk, escapeHtml(part)) : "",
          )
          .join(lineBreak);
      })
      .join("");

  // 一致した行の並びのうち，表示する行（index）と折りたたむ行数（folded）を返す
  const layoutEqualLines = (count, isFirst, isLast, fold) => {
    const head = isFirst ? 0 : FOLD_CONTEXT_LINES;
    const tail = isLast ? 0 : FOLD_CONTEXT_LINES;
    const entries = [];

    if (!fold || count - head - tail < 2) {
      for (let index = 0; index < count; index += 1) {
        entries.push({ index });
      }

      return entries;
    }

    for (let index = 0; index < head; index += 1) {
      entries.push({ index });
    }

    entries.push({ folded: count - head - tail });

    for (let index = count - tail; index < count; index += 1) {
      entries.push({ index });
    }

    return entries;
  };

  // 行ごと消えた（増えた）まとまり：片側は斜線の空欄にする
  const renderWholeBlock = (block, aLines, bLines) => {
    const removed = block.whole === "del";
    const start = removed ? block.aStart : block.bStart;
    const end = removed ? block.aEnd : block.bEnd;
    const lines = removed ? aLines : bLines;
    const plain = [{ text: lines.slice(start, end).join("\n"), mark: "", hunk: -1 }];
    const filled = `<div class="diff-cell ${removed ? "is-del diff-cell-a" : "is-ins"}" data-hunk="${block.hunk}">${renderSideLines(plain, start + 1)}</div>`;

    return removed
      ? `${filled}<div class="diff-cell is-blank"></div>`
      : `<div class="diff-cell is-blank diff-cell-a"></div>${filled}`;
  };

  // 断片の列を，両側に共通する（変更されていない）改行の位置で区切る．
  // 一致部分の改行は左右で同じ数だけ同じ順に現れるので，i 番目の区切りどうしが対応する
  const splitAtCommonBreaks = (pieces) => {
    const segments = [[]];

    for (const piece of pieces) {
      if (piece.mark) {
        segments[segments.length - 1].push(piece);
        continue;
      }

      piece.text.split("\n").forEach((part, index) => {
        if (index > 0) {
          segments.push([]);
        }

        if (part) {
          segments[segments.length - 1].push({ ...piece, text: part });
        }
      });
    }

    return segments;
  };

  const countSegmentLines = (segment) =>
    segment.reduce(
      (lines, piece) => lines + piece.text.split("\n").length - 1,
      1,
    );

  // 変わった行のまとまり：共通の改行ごとに左右を同じ高さの行へそろえる
  const renderChangeBlock = (block) => {
    const aSegments = splitAtCommonBreaks(block.aPieces);
    const bSegments = splitAtCommonBreaks(block.bPieces);
    let aNumber = block.aStart + 1;
    let bNumber = block.bStart + 1;
    let html = "";

    for (let index = 0; index < Math.max(aSegments.length, bSegments.length); index += 1) {
      const aSegment = aSegments[index] || [];
      const bSegment = bSegments[index] || [];
      const aChanged = aSegment.some((piece) => piece.mark);
      const bChanged = bSegment.some((piece) => piece.mark);

      html += `<div class="diff-cell diff-cell-a${aChanged ? " is-del" : ""}">${renderSideLines(aSegment, aNumber)}</div><div class="diff-cell${bChanged ? " is-ins" : ""}">${renderSideLines(bSegment, bNumber)}</div>`;
      aNumber += countSegmentLines(aSegment);
      bNumber += countSegmentLines(bSegment);
    }

    return html;
  };

  const renderSplit = ({ aLines, bLines, blocks }, fold) => {
    let html =
      '<div class="diff-split"><div class="diff-col-head diff-cell-a">変更前</div><div class="diff-col-head">変更後</div>';

    blocks.forEach((block, blockIndex) => {
      if (block.type !== "equal") {
        html += block.whole
          ? renderWholeBlock(block, aLines, bLines)
          : renderChangeBlock(block);
        return;
      }

      for (const entry of layoutEqualLines(
        block.aEnd - block.aStart,
        blockIndex === 0,
        blockIndex === blocks.length - 1,
        fold,
      )) {
        if (entry.folded) {
          html += foldHtml(entry.folded);
          continue;
        }

        const a = block.aStart + entry.index;
        const b = block.bStart + entry.index;
        html += `<div class="diff-cell diff-cell-a">${lineHtml(a + 1, escapeHtml(aLines[a]))}</div><div class="diff-cell">${lineHtml(b + 1, escapeHtml(bLines[b]))}</div>`;
      }
    });

    return `${html}</div>`;
  };

  const renderUnified = ({ aLines, bLines, blocks }, fold) => {
    let html = '<div class="diff-unified">';
    let lines = [];

    const flush = () => {
      if (lines.length) {
        html += `<div class="diff-u-text">${lines.join("\n")}</div>`;
        lines = [];
      }
    };

    blocks.forEach((block, blockIndex) => {
      if (block.type === "equal") {
        for (const entry of layoutEqualLines(
          block.aEnd - block.aStart,
          blockIndex === 0,
          blockIndex === blocks.length - 1,
          fold,
        )) {
          if (entry.folded) {
            flush();
            html += foldHtml(entry.folded);
            continue;
          }

          lines.push(escapeHtml(bLines[block.bStart + entry.index]));
        }

        return;
      }

      if (block.whole) {
        const removed = block.whole === "del";
        const tag = removed ? "del" : "ins";
        const source = removed
          ? aLines.slice(block.aStart, block.aEnd)
          : bLines.slice(block.bStart, block.bEnd);
        const lineBreak = markedHtml(tag, block.whole, block.hunk, "", " diff-eol");
        // 印は空の行ではなく，消えた（増えた）改行に1つずつ付ける．行どうしの間の改行に加え，
        // 反対側に行があれば，まとまりの後ろ（文書の末尾では前）の改行も1つ消えて（増えて）いる
        const hasOuterBreak = (removed ? bLines : aLines).length > 0;
        const atEnd = blockIndex === blocks.length - 1;
        let leadingBreak = "";

        if (hasOuterBreak && atEnd) {
          if (lines.length) {
            lines[lines.length - 1] += lineBreak;
          } else {
            leadingBreak = lineBreak;
          }
        }

        source.forEach((line, index) => {
          const breakAfter =
            index < source.length - 1 || (hasOuterBreak && !atEnd);

          lines.push(
            (index === 0 ? leadingBreak : "") +
              (line ? markedHtml(tag, block.whole, block.hunk, escapeHtml(line)) : "") +
              (breakAfter ? lineBreak : ""),
          );
        });

        return;
      }

      lines.push(renderInlinePieces(block.merged));
    });

    flush();

    return `${html}</div>`;
  };

  // ---- 画面の更新 ----

  let comparison = null;
  let currentHunk = -1;
  let pendingUpdate = 0;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const readOptions = () => ({
    ignorePunctuation: ignorePunctuation.checked,
    ignoreWhitespace: ignoreWhitespace.checked,
  });

  const getView = () => {
    const checked = document.querySelector("[name='diffView']:checked");

    return checked ? checked.value : "split";
  };

  // 差分があっても 99.95% を 100.0% と丸めないよう切り捨てる
  const formatPercent = (ratio) =>
    `${(Math.floor(Math.min(Math.max(ratio, 0), 1) * 1000) / 10).toFixed(1)}%`;

  const updateNavigation = () => {
    const count = comparison ? comparison.hunkCount : 0;

    prevDiffButton.disabled = !count;
    nextDiffButton.disabled = !count;

    if (!comparison) {
      diffPosition.textContent = "–";
    } else if (!count) {
      diffPosition.textContent = "差分なし";
    } else {
      diffPosition.textContent = `${
        currentHunk >= 0 ? formatNumber(currentHunk + 1) : "–"
      } / ${formatNumber(count)}`;
    }
  };

  const updateCompareStatus = () => {
    compareStatus.dataset.state = "";

    if (!comparison) {
      compareStatus.textContent = "変更前と変更後の文章を入力してください";
      compareLegend.hidden = true;
      similarityStatus.textContent = "一致率 –";
      return;
    }

    const { hunkCount, deleted, inserted, totalA, totalB, approximate } =
      comparison;

    if (!hunkCount) {
      compareStatus.textContent = comparison.identical
        ? "2つの文章は同じです"
        : "無視した違いを除いて同じです";
      compareStatus.dataset.state = "done";
    } else {
      compareStatus.textContent = `差分 ${formatNumber(hunkCount)}箇所${
        approximate ? "（違いが多い部分はまとめて表示）" : ""
      }`;
      compareStatus.dataset.state = approximate ? "warn" : "";
    }

    compareLegend.hidden = !hunkCount;
    deletedCount.textContent = formatNumber(deleted);
    insertedCount.textContent = formatNumber(inserted);

    const total = totalA + totalB;
    const similarity = total
      ? (totalA - deleted + (totalB - inserted)) / total
      : Number(!hunkCount);

    similarityStatus.textContent = `一致率 ${formatPercent(similarity)}`;
  };

  const renderComparison = () => {
    currentHunk = -1;

    if (!comparison) {
      diffResult.innerHTML = "";
    } else {
      diffResult.innerHTML =
        getView() === "unified"
          ? renderUnified(comparison, foldUnchanged.checked)
          : renderSplit(comparison, foldUnchanged.checked);
    }

    updateNavigation();
  };

  const updateMeta = (element, text) => {
    element.textContent = `${formatNumber(countGraphemes(text))}文字・${formatNumber(
      countLines(text),
    )}行`;
  };

  const updateComparison = () => {
    window.clearTimeout(pendingUpdate);

    const aText = normalizeLineBreaks(compareTextA.value);
    const bText = normalizeLineBreaks(compareTextB.value);

    updateMeta(compareMetaA, aText);
    updateMeta(compareMetaB, bText);
    comparison = aText || bText ? compareTexts(aText, bText, readOptions()) : null;
    renderComparison();
    updateCompareStatus();
  };

  const scheduleComparison = () => {
    window.clearTimeout(pendingUpdate);
    pendingUpdate = window.setTimeout(
      updateComparison,
      compareTextA.value.length + compareTextB.value.length > LARGE_INPUT_CHARS
        ? LARGE_INPUT_DELAY_MS
        : INPUT_DELAY_MS,
    );
  };

  const showHunk = (index) => {
    diffResult
      .querySelectorAll(".diff-current")
      .forEach((element) => element.classList.remove("diff-current"));

    const targets = diffResult.querySelectorAll(`[data-hunk="${index}"]`);

    if (!targets.length) {
      return;
    }

    targets.forEach((element) => element.classList.add("diff-current"));
    targets[0].scrollIntoView({
      block: "center",
      behavior: reducedMotion.matches ? "auto" : "smooth",
    });
    currentHunk = index;
    updateNavigation();
  };

  compareTextA.addEventListener("input", scheduleComparison);
  compareTextB.addEventListener("input", scheduleComparison);
  ignorePunctuation.addEventListener("change", updateComparison);
  ignoreWhitespace.addEventListener("change", updateComparison);
  foldUnchanged.addEventListener("change", renderComparison);
  diffViewInputs.forEach((input) =>
    input.addEventListener("change", renderComparison),
  );

  swapCompareButton.addEventListener("click", () => {
    [compareTextA.value, compareTextB.value] = [
      compareTextB.value,
      compareTextA.value,
    ];
    updateComparison();
  });

  clearCompareButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.getElementById(button.dataset.clearTarget);
      target.value = "";
      updateComparison();
      target.focus();
    });
  });

  prevDiffButton.addEventListener("click", () => {
    const count = comparison ? comparison.hunkCount : 0;

    if (count) {
      showHunk(currentHunk <= 0 ? count - 1 : currentHunk - 1);
    }
  });

  nextDiffButton.addEventListener("click", () => {
    const count = comparison ? comparison.hunkCount : 0;

    if (count) {
      showHunk(currentHunk + 1 >= count ? 0 : currentHunk + 1);
    }
  });

  updateComparison();
})();
