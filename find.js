// 検索・置換：入力欄の文章から語を探し，その場で置き換える．結果欄は入力欄の変更に合わせて更新される．
// script.js の clearButton・escapeHtml・escapeRegExp・formatNumber・sourceText を使う
(() => {
  const findText = document.querySelector("#findText");
  const replaceText = document.querySelector("#replaceText");
  const findCase = document.querySelector("#findCase");
  const findRegex = document.querySelector("#findRegex");
  const findStatus = document.querySelector("#findStatus");
  const prevMatchButton = document.querySelector("#prevMatchButton");
  const nextMatchButton = document.querySelector("#nextMatchButton");
  const replaceButton = document.querySelector("#replaceButton");
  const replaceAllButton = document.querySelector("#replaceAllButton");
  const findBackdrop = document.querySelector("#findBackdrop");
  const findHighlights = document.querySelector("#findHighlights");

  // execCommand は長い文章だと数秒かかるため，これより長い範囲は直接書き換え，元の文章を undoStack に残す
  const MAX_COMMAND_CHARS = 2000;
  const undoStack = [];

  let matches = [];
  // 選んでいる一致の番号．-1 なら未選択で，次の検索は anchor の位置から始める
  let current = -1;
  let anchor = 0;
  let lastCaret = sourceText.selectionStart;

  const matchEnd = (match) => match.index + match[0].length;

  const setStatus = (text, state = "") => {
    findStatus.textContent = text;
    findStatus.dataset.state = state;
  };

  const showMatchCount = () => {
    if (!findText.value) {
      setStatus("");
    } else if (!matches.length) {
      setStatus("見つかりません", "warn");
    } else if (current < 0) {
      setStatus(`${formatNumber(matches.length)}件`);
    } else {
      setStatus(`${formatNumber(current + 1)} / ${formatNumber(matches.length)}件`);
    }
  };

  // textarea の中は塗れないので，同じ組み方の文章を背面に重ねて一致箇所だけを塗る
  const syncBackdrop = () => {
    findBackdrop.style.left = `${sourceText.offsetLeft}px`;
    findBackdrop.style.top = `${sourceText.offsetTop}px`;
    // スクロールバーの分だけ折り返し位置が変わるため，それを除いた幅にそろえる
    findBackdrop.style.width = `${sourceText.clientWidth}px`;
    findBackdrop.style.height = `${sourceText.clientHeight}px`;
    findHighlights.style.transform = `translate(${-sourceText.scrollLeft}px, ${-sourceText.scrollTop}px)`;
  };

  const renderHighlights = () => {
    const text = sourceText.value;
    let html = "";
    let position = 0;

    for (const match of matches) {
      html += `${escapeHtml(text.slice(position, match.index))}<mark class="find-match">${escapeHtml(match[0])}</mark>`;
      position = matchEnd(match);
    }

    findHighlights.innerHTML = matches.length
      ? html + escapeHtml(text.slice(position))
      : "";
    syncBackdrop();
  };

  const markCurrent = () => {
    const previous = findHighlights.querySelector(".is-current");

    if (previous) {
      previous.classList.remove("is-current");
    }

    if (current >= 0) {
      findHighlights.children[current].classList.add("is-current");
    }
  };

  // 選んでいる一致が見えるところまで入力欄をスクロールする
  const revealCurrent = (scrollsPage) => {
    if (current < 0) {
      return;
    }

    const mark = findHighlights.children[current];
    const margin = 32;
    const top = mark.offsetTop;
    const bottom = top + mark.offsetHeight;
    const left = mark.offsetLeft;

    if (
      top < sourceText.scrollTop ||
      bottom > sourceText.scrollTop + sourceText.clientHeight
    ) {
      sourceText.scrollTop = top - sourceText.clientHeight / 3;
    }

    if (
      left < sourceText.scrollLeft ||
      left + margin > sourceText.scrollLeft + sourceText.clientWidth
    ) {
      sourceText.scrollLeft = left - margin;
    }

    syncBackdrop();

    // 入力欄を縦に広げているときは，ページの側も動かさないと見えないことがある
    if (scrollsPage) {
      mark.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };

  const selectMatch = (index, scrollsPage = false) => {
    current = index;

    if (current >= 0) {
      anchor = matches[current].index;
    }

    markCurrent();
    showMatchCount();
    revealCurrent(scrollsPage);
  };

  // position 以降で最初の一致．なければ先頭へ戻る
  const findMatchFrom = (position) => {
    if (!matches.length) {
      return -1;
    }

    return Math.max(
      matches.findIndex((match) => match.index >= position),
      0,
    );
  };

  const refreshMatches = () => {
    matches = [];
    current = -1;

    let failed = false;

    if (findText.value) {
      try {
        const pattern = new RegExp(
          findRegex.checked ? findText.value : escapeRegExp(findText.value),
          findCase.checked ? "gmu" : "gimu",
        );
        matches = [...sourceText.value.matchAll(pattern)];
      } catch {
        failed = true;
      }
    }

    findText.setAttribute("aria-invalid", String(failed));

    for (const button of [
      prevMatchButton,
      nextMatchButton,
      replaceButton,
      replaceAllButton,
    ]) {
      button.disabled = !matches.length;
    }

    renderHighlights();
    showMatchCount();

    if (failed) {
      setStatus("正規表現に誤りがあります", "warn");
    }
  };

  const search = () => {
    refreshMatches();

    if (matches.length) {
      selectMatch(findMatchFrom(anchor));
    }
  };

  const goToNext = () => {
    if (matches.length) {
      selectMatch(
        current < 0 ? findMatchFrom(anchor) : (current + 1) % matches.length,
        true,
      );
    }
  };

  const goToPrevious = () => {
    if (!matches.length) {
      return;
    }

    const next =
      current < 0
        ? matches.filter((match) => match.index < anchor).length
        : current;
    selectMatch((next - 1 + matches.length) % matches.length, true);
  };

  // 正規表現のときだけ $1・$&・$<名前>・$$ と \n・\t・\\ を展開する．存在しない番号は書かれたまま残す
  const expandReplacement = (match) => {
    if (!findRegex.checked) {
      return replaceText.value;
    }

    return replaceText.value.replace(
      /\\([nt\\])|\$(?:([$&])|(\d{1,2})|<([^>]*)>)/g,
      (token, escaped, symbol, digits, name) => {
        if (escaped) {
          return { n: "\n", t: "\t", "\\": "\\" }[escaped];
        }

        if (symbol) {
          return symbol === "$" ? "$" : match[0];
        }

        if (digits) {
          // $12 は，12番目のグループがなければ $1 と「2」とみなす
          for (let length = digits.length; length > 0; length -= 1) {
            const group = Number(digits.slice(0, length));

            if (group > 0 && group < match.length) {
              return (match[group] ?? "") + digits.slice(length);
            }
          }

          return token;
        }

        return match.groups && name in match.groups
          ? match.groups[name] ?? ""
          : token;
      },
    );
  };

  // value への代入では Ctrl+Z で戻せなくなるため，手で入力したのと同じ扱いになる execCommand で書き換える．
  // Chromium は1行ごとに input を発火するので，書き換えが終わるまで止めておき，最後に1回だけ知らせる
  const holdInputEvent = (event) => event.stopPropagation();

  const replaceRange = (start, end, replacement) => {
    const before = sourceText.value;

    if (before.slice(start, end) === replacement) {
      return;
    }

    // value への代入は Ctrl+Z で戻せる履歴を壊すため，一度直接書き換えた後は短い範囲でも同じ方法を使う
    const direct =
      undoStack.length > 0 ||
      Math.max(end - start, replacement.length) > MAX_COMMAND_CHARS;
    const expected = before.slice(0, start) + replacement + before.slice(end);
    const focused = document.activeElement;
    const { scrollTop, scrollLeft } = sourceText;
    const pageLeft = window.scrollX;
    const pageTop = window.scrollY;

    sourceText.focus({ preventScroll: true });
    sourceText.setSelectionRange(start, end);

    document.addEventListener("input", holdInputEvent, true);

    if (direct) {
      undoStack.push({ before, after: expected, start });
      sourceText.value = expected;
      sourceText.setSelectionRange(
        start + replacement.length,
        start + replacement.length,
      );
    } else if (replacement) {
      document.execCommand("insertText", false, replacement);
    } else {
      document.execCommand("delete");
    }

    document.removeEventListener("input", holdInputEvent, true);

    if (sourceText.value !== expected) {
      sourceText.value = expected;
    }

    sourceText.dispatchEvent(new Event("input", { bubbles: true }));

    lastCaret = sourceText.selectionStart;

    if (focused && focused !== sourceText) {
      focused.focus({ preventScroll: true });
    }

    sourceText.scrollTop = scrollTop;
    sourceText.scrollLeft = scrollLeft;
    window.scrollTo(pageLeft, pageTop);
  };

  // 直接書き換えた置換を元に戻す．その後に入力した分は，先にブラウザの履歴で戻してもらう
  const undoDirectReplacement = (event) => {
    const last = undoStack[undoStack.length - 1];

    if (!last || sourceText.value !== last.after) {
      return;
    }

    event.preventDefault();
    undoStack.pop();
    sourceText.value = last.before;
    sourceText.setSelectionRange(last.start, last.start);
    sourceText.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const replaceCurrent = () => {
    // どれを置き換えるかが見えていないときは，まず次の一致を選ぶ
    if (current < 0) {
      goToNext();
      return;
    }

    const match = matches[current];
    const replacement = expandReplacement(match);
    const end = match.index + replacement.length;

    replaceRange(match.index, matchEnd(match), replacement);
    refreshMatches();
    // 行末（$）のような幅のない一致は同じ場所で繰り返し見つかるので，1文字先から探す
    anchor = end + (match[0] ? 0 : 1);

    if (matches.length) {
      selectMatch(findMatchFrom(anchor), true);
    }
  };

  const replaceAll = () => {
    if (!matches.length) {
      return;
    }

    const count = matches.length;
    const text = sourceText.value;
    const start = matches[0].index;
    const end = matchEnd(matches[count - 1]);
    let position = start;
    let replaced = "";

    for (const match of matches) {
      replaced += text.slice(position, match.index) + expandReplacement(match);
      position = matchEnd(match);
    }

    replaceRange(start, end, replaced);
    refreshMatches();
    anchor = 0;
    setStatus(`${formatNumber(count)}件を置換しました`, "done");
  };

  const runOnEnter = (input, action) => {
    input.addEventListener("keydown", (event) => {
      // かな漢字変換を確定する Enter では動かさない（Safari は isComposing が false になるため keyCode も見る）
      if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) {
        return;
      }

      event.preventDefault();
      action(event);
    });
  };

  findText.addEventListener("input", search);
  findCase.addEventListener("change", search);
  findRegex.addEventListener("change", search);
  nextMatchButton.addEventListener("click", goToNext);
  prevMatchButton.addEventListener("click", goToPrevious);
  replaceButton.addEventListener("click", replaceCurrent);
  replaceAllButton.addEventListener("click", replaceAll);
  runOnEnter(findText, (event) =>
    event.shiftKey ? goToPrevious() : goToNext(),
  );
  runOnEnter(replaceText, replaceCurrent);

  sourceText.addEventListener("input", refreshMatches);
  sourceText.addEventListener("keydown", (event) => {
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "z"
    ) {
      undoDirectReplacement(event);
    }
  });
  sourceText.addEventListener("scroll", syncBackdrop);
  // 入力欄でカーソルを動かしたら，次の検索はその位置から始める
  sourceText.addEventListener("blur", () => {
    if (sourceText.selectionStart === lastCaret) {
      return;
    }

    lastCaret = sourceText.selectionStart;
    anchor = lastCaret;
    current = -1;
    markCurrent();
    showMatchCount();
  });
  clearButton.addEventListener("click", () => {
    undoStack.length = 0;
    refreshMatches();
  });

  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(syncBackdrop).observe(sourceText);
  } else {
    window.addEventListener("resize", syncBackdrop);
  }

  refreshMatches();
})();
